from pathlib import Path
import json
import tempfile
import time
import unittest
from unittest.mock import patch

from manager import Manager
from official import build, snapshot
from test_official import archive


def bundle(rev):
    return archive(rev*40, [('skills/demo','demo',rev), ('skills/other','other','same')])


class SkillUpdatesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name).resolve()
        self.project = self.home/'example'
        self.project.mkdir()
        m = self.m = Manager(self.home, self.project)
        self.addCleanup(m.db.close)
        self.service = m.skill_updates
        with patch('github_archive.download', return_value=bundle('a')), tempfile.TemporaryDirectory() as t:
            m.official.seeds['supabase'] = snapshot(build('supabase', Path(t)))
            self.official('enable')
        self.sid = 'official-supabase/demo'
        for scope in ('both', 'projectCursor'):
            m.apply(scope, 'install', [self.sid], m.revision)
        self.links = [self.home/'.agents/skills/demo', self.project/'.cursor/skills/demo']
        m.project = None

    def official(self, action):
        self.m.official.handle(action, dict(key='supabase', commit=self.m.official.current('supabase')['commit']))

    def call(self, method='status', **req):
        return self.service.handle(method, req)

    def check(self, rev, method='check', expected=1):
        with patch('skill_updates.head', return_value=rev*40) as head, patch('github_archive.download', return_value=bundle(rev)):
            result = self.run_scan(method)
            self.assertEqual(head.call_count, expected)
        return result

    def run_scan(self, method='check'):
        self.call(method)
        for _ in range(250):
            if not self.service.running:
                return self.call()
            time.sleep(.01)
        self.fail('scan timeout')

    def change(self, report, rollback=None, limit=None):
        choices = [dict(key=r['key'], hash=(r['history'][rollback] if rollback is not None else r['target'])['hash'])
                   for r in report['rows'][:limit]]
        return self.call('apply', action='update' if rollback is None else 'rollback',
                         revision=report['revision'], choices=choices)

    def test_schedule_and_history(self):
        self.call('settings', auto=False)
        self.check('b', 'auto', 0)
        self.call('settings', auto=True)
        first = self.check('b', 'auto')
        self.check('c', 'auto', 0)
        self.assertEqual(self.m.official.current('supabase')['commit'], 'a'*40)
        self.assertEqual(self.change(first)['count'], 2)
        self.assertEqual(self.m.official.current('supabase')['commit'], 'b'*40)
        with self.assertRaises(ValueError):
            self.change(first)
        self.change(self.check('c'))
        self.assertEqual(len(self.call()['rows'][0]['history']), 2)
        self.official('lock')
        self.check('d', 'auto', 0)
        self.change(self.call(), 1)
        for link in self.links:
            self.assertTrue((link/'SKILL.md').read_text().endswith('a'))
        self.change(self.call(), 0)
        self.assertTrue((self.links[0]/'SKILL.md').read_text().endswith('c'))

    def test_selected_only_and_previous_migration(self):
        self.change(self.check('b'), limit=1)
        self.assertEqual(sum(bool(x['target']) for x in self.call()['rows']), 1)
        with self.m.db:
            self.m.db.execute('DELETE FROM skill_history')
        reopened = Manager(self.home)
        self.addCleanup(reopened.db.close)
        rows = reopened.skill_updates.handle('status', {})['rows']
        self.assertEqual(sum(len(x['history']) for x in rows), 1)

    def test_compensation(self):
        report = self.check('b')
        replace = self.m.replace
        def fail(path, before, after):
            if path == self.links[0]:
                raise OSError('simulated failure')
            replace(path, before, after)
        with patch.object(self.m, 'replace', side_effect=fail) as mock, self.assertRaises(OSError):
            self.change(report)
        self.assertEqual(mock.call_count, 3)
        self.assertEqual(self.call(), report)
        for link in self.links:
            self.assertTrue((link/'SKILL.md').read_text().endswith('a'))

    def test_mutated_version_and_swapped_entry(self):
        report = self.check('b')
        (self.links[0]/'SKILL.md').write_text('user work')
        with self.assertRaises(ValueError):
            self.change(report)
        self.links[1].unlink()
        self.links[1].mkdir()
        with self.assertRaises(ValueError):
            self.change(report)
        self.assertTrue(self.links[1].is_dir())
        self.assertEqual((self.links[0]/'SKILL.md').read_text(), 'user work')

    def test_project_redirection_and_history_integrity(self):
        self.change(self.check('b'))
        report = self.call()
        history = report['rows'][0]['history'][0]
        (self.m.root/'objects'/history['hash']/'skills/demo/SKILL.md').write_text('changed')
        with self.assertRaises(ValueError):
            self.change(report, 0)
        self.project.rename(self.home/'moved')
        self.project.symlink_to(self.home/'moved')
        self.assertEqual(sum(bool(x['blocked']) for x in self.call()['rows']), 1)

    def test_failed_source_and_lock(self):
        self.m.apply('both','install',['cursor-team-kit/fix-ci'],self.m.revision)
        with patch('skill_updates.head', side_effect=[ValueError('token-private'), 'b'*40]), \
                patch('github_archive.download', return_value=bundle('b')):
            report = self.run_scan()
        self.assertNotIn('token-private', json.dumps(report))
        self.assertEqual([s['state'] for s in report['sources']], ['error','ok'])
        self.official('lock')
        with self.assertRaises(ValueError):
            self.change(report, limit=1)
        self.assertFalse(any(x['target'] for x in self.call()['rows']))

    def test_private_repo_reuses_bound_credential_and_selection(self):
        m = self.m
        self.official('disable')
        with patch.object(m.vault, 'fetch', return_value=dict(kind='github', secret='private-test')), \
             patch('github_archive.download',return_value=bundle('a')):
            preview = m.repositories.preview(dict(url='demo/repository', branch='stable', folder='skills', auth='bound'))
            m.repositories.change('import', dict(ticket=preview['ticket'],ids=[preview['items'][0]['index']]))
        plugin = next(iter(m.repos))
        sid = next(k for k in m.byid if k.startswith(plugin+'/'))
        m.apply('claude','install',[sid],m.revision)
        with patch.object(m.vault,'fetch',return_value=dict(kind='github',secret='private-test')) as cred, \
             patch('skill_updates.head',return_value='b'*40) as head, patch('github_archive.download',return_value=bundle('b')):
            report = self.run_scan()
            cred.assert_called_once_with('bound')
            self.assertEqual(head.call_args.args[0]['branch'],'stable')
            self.assertEqual(head.call_args.args[1],'private-test')
        self.assertNotIn('private-test',json.dumps(report))
        self.assertEqual(next(s['state'] for s in report['sources'] if s['key']==plugin),'ok')
        report['rows'] = [r for r in report['rows'] if r['id']==sid]
        self.change(report)
        self.assertEqual(m.repos[plugin]['commit'],'b'*40)
        self.assertEqual(len([k for k in m.byid if k.startswith(plugin+'/')]),1)

    def test_invalid_target_and_no_redundant_download(self):
        report = self.check('b')
        with patch('skill_updates.head',return_value='b'*40), patch('github_archive.download') as get:
            report = self.run_scan()
            get.assert_not_called()
        report['rows'][0]['target']['hash'] = '0'*64
        with self.assertRaises(ValueError):
            self.change(report)
        self.assertFalse(any(r['history'] for r in self.call()['rows']))
