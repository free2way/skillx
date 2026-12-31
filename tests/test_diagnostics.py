import io
import json
from pathlib import Path
from types import SimpleNamespace
import tempfile
import unittest
from unittest.mock import patch

from clients import exchange, probe
from diagnostics import install_tool
from manager import Manager

ONE = 'cursor-team-kit/fix-ci'
MANY = 'dyl-stack/build-figma'


class Checks(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home = Path(folder.name).resolve()
        self.project = self.home/'workspace'
        self.project.mkdir()
        self.m = Manager(self.home, self.project)
        self.addCleanup(self.m.db.close)
        self.service = self.m.diagnostics
        fake = patch('diagnostics.probe', return_value=('found','fixture'))
        self.probe = fake.start()
        self.addCleanup(fake.stop)

    def check(self, sid=ONE, project=''):
        req = dict(id=sid, project=project, revision=self.m.revision)
        return self.service.handle('/api/check',req)

    def card(self, host='claude', **kwargs):
        return next(c for c in self.check(**kwargs)['platforms'] if c['host']==host)

    def fix(self, card):
        return self.service.handle('/api/repair',dict(ticket=card['ticket'], ids=[MANY], scope='cursor'))

    def test_all_platforms_and_tool(self):
        report = self.check()
        self.assertEqual([c['scope'] for c in report['platforms']],['codex','agy','cursor','claude'])
        self.assertEqual(self.probe.call_count,4)
        self.assertIn(b'name: fix-ci',self.probe.call_args.args[-1])
        self.assertIn('gh',[d['name'] for d in report['deps']])
        self.assertFalse((self.home/'.claude').exists())
        self.probe.return_value = ('absent','')
        self.assertNotIn('ticket',self.card())

    def test_repair_ticket_one_use_no_client_control(self):
        card = self.card()
        self.assertEqual(self.fix(card)['count'],1)
        self.assertFalse((self.home/'.cursor').exists())
        self.assertEqual(self.card()['state'],'ok')
        self.assertNotIn('ticket',self.card())
        with self.assertRaises(ValueError):
            self.fix(card)
        self.assertEqual(self.m.catalog('claude')['events'][0]['action'],'repair')

    def test_relink_lost_entry_preserves_history(self):
        self.m.apply('both','install',[ONE],self.m.revision)
        path = self.home/'.agents/skills/fix-ci'
        old = path.readlink()
        path.unlink()
        with self.m.db:
            self.m.db.execute("UPDATE installed SET previous=info")
        card = self.card('codex')
        self.assertEqual((card['scope'],card['state']),('both','broken'))
        self.fix(card)
        self.assertEqual(path.readlink(),old)
        self.assertTrue(self.m.records('both')['fix-ci']['previous'])
        self.assertEqual(self.card('agy')['state'],'ok')

    def test_changed_files_and_occupied_paths_protected(self):
        card = self.card()
        dest = self.home/'.claude/skills/fix-ci'
        dest.mkdir(parents=True)
        with self.assertRaises(ValueError):
            self.fix(card)
        self.assertEqual(self.card()['state'],'blocked')
        self.m.apply('codex','install',[ONE],self.m.revision)
        target = self.home/'.codex/skills/fix-ci'
        (target/'SKILL.md').write_text('user content')
        self.assertNotIn('ticket',self.card('codex'))
        target.unlink()
        self.assertNotIn('ticket',self.card('codex'))
        self.assertEqual((self.m.link_target(self.m.byid[ONE])/'SKILL.md').read_text(),'user content')

    def test_redirect_and_stale_project(self):
        (self.project/'.claude').symlink_to(self.home)
        card = self.card(project=str(self.project))
        self.assertEqual(card['state'],'blocked')
        self.assertNotIn('ticket',card)
        card = self.card('cursor',project=str(self.project))
        self.m.project = self.home/'new'
        with self.assertRaises(ValueError):
            self.fix(card)

    def test_stale_rev_expired_and_changed_entrance(self):
        card = self.card()
        with patch('diagnostics.time.monotonic',return_value=10**12), self.assertRaises(ValueError):
            self.fix(card)
        card = self.card()
        self.m.revision += 'x'
        with self.assertRaises(ValueError):
            self.fix(card)
        card = self.card()
        self.m.apply('claude','install',[ONE],self.m.revision)
        with self.assertRaises(ValueError):
            self.fix(card)

    def test_batch_associated_skills_and_rollback(self):
        card = self.card(sid=MANY)
        self.assertEqual(len(card['fixes']),3)
        replace = self.m.replace
        def fail_second(path, before, after):
            if after and path.name=='verify-this':
                raise OSError('test')
            replace(path,before,after)
        with patch.object(self.m,'replace',side_effect=fail_second),self.assertRaises(OSError):
            self.fix(card)
        self.assertFalse(self.m.records('claude'))
        self.assertFalse(list((self.home/'.claude/skills').iterdir()))
        self.assertEqual(self.fix(self.card(sid=MANY))['count'],3)

    def test_mcp_name_only(self):
        path = self.home/'.cursor/mcp.json'
        path.parent.mkdir()
        path.write_text(json.dumps(dict(mcpServers={'google-docs':dict(command='private',env={'key':'PRIVATE_VALUE'})})))
        report = self.check('google-docs/google-docs')
        self.assertNotIn('PRIVATE_VALUE',json.dumps(report))
        self.assertIn('同名配置存在',report['platforms'][2]['mcp'])
        self.assertIn('未找到',report['platforms'][0]['mcp'])

    @patch('diagnostics.install_tool')
    @patch('diagnostics.executable',return_value='')
    @patch('diagnostics.os.access',return_value=True)
    def test_fixed_package(self, _, __, install):
        gh = next(d for d in self.check()['deps'] if d['name']=='gh')
        self.service.handle('/api/repair',dict(ticket=gh['ticket'],package='untrusted'))
        install.assert_called_once_with('/opt/homebrew/bin/brew','gh',self.home)

    @patch('diagnostics.subprocess.run')
    def test_brew_failure(self, run):
        run.return_value.returncode=1
        with self.assertRaises(ValueError):
            install_tool('/brew','gh',self.home)
        self.assertEqual(run.call_args.args[0],['/brew','install','--formula','gh'])
        self.assertNotIn('shell',run.call_args.kwargs)
        self.assertNotIn('GITHUB_TOKEN',run.call_args.kwargs['env'])


class Protocols(unittest.TestCase):
    def exchange(self, host, msg):
        proc = SimpleNamespace(stdin=io.BytesIO())
        with patch('clients.messages',return_value=iter(msg)):
            return exchange(proc,host,Path('/test'),Path('/skill/SKILL.md'),'fix-ci')[0]

    def test_no_substring_or_disabled(self):
        def result(path, enabled):
            item=dict(name='fix-ci',path=path,enabled=enabled)
            return self.exchange('codex',[dict(id=2,result=dict(data=[dict(cwd='/test',skills=[item])]))])
        self.assertEqual(result('/other',True),'absent')
        self.assertEqual(result('/skill/SKILL.md',False),'absent')
        self.assertEqual(result('/skill/SKILL.md',True),'found')
        msg=dict(type='control_response',response=dict(request_id='s',response=dict(commands=[dict(name='fix-ci-test')])))
        self.assertEqual(self.exchange('claude',[msg]),'absent')

    def test_acp_clients(self):
        msg=dict(method='session/update',params=dict(update=dict(sessionUpdate='available_commands_update',availableCommands=[dict(name='/fix-ci')])))
        for host in ('cursor','agy'):
            self.assertEqual(self.exchange(host,[dict(id=1,result={}),msg]),'found')
            self.assertEqual(self.exchange(host,[dict(error=dict(message='Authentication required'))]),'auth')
            self.assertEqual(self.exchange(host,[]),'unknown')

    @patch('clients.executable',return_value='/bin/false')
    @patch('clients.subprocess.Popen')
    def test_hooks_are_not_loaded(self, popen, _):
        state,_ = probe(Path('/tmp'),'claude','claude','demo',b'---\nname: demo\nhooks:\n  test: xyz\n---\n')
        self.assertEqual(state,'unknown')
        popen.assert_not_called()
