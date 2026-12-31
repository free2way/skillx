from pathlib import Path
from unittest.mock import patch
from collections import Counter
import io
import json
import tempfile
import unittest
import zipfile

from manager import Manager
from official import VENDORS, LABELS, build, snapshot
from repositories import requirements,parse_repo
from github_archive import checkout_zip


def archive(commit,paths):
    stream=io.BytesIO()
    with zipfile.ZipFile(stream,'w') as z:
        z.comment=commit.encode()
        for path,name,content in paths:
            z.writestr('test-'+commit[:8]+'/'+path+'/SKILL.md',
                       '---\nname: '+name+'\ndescription: sample text\n---\n'+content)
            z.writestr('test-'+commit[:8]+'/'+path+'/scripts/helper.py','raise SystemExit(9)')
    return stream.getvalue()


class OfficialTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name)
        self.m=Manager(self.home)
        self.addCleanup(self.m.db.close)
        self.s=self.m.official

    def call(self,action,key='supabase',**fields):
        return self.s.handle(action,dict(key=key,commit=self.s.current(key)['commit'],**fields))

    def fixture(self):
        data=archive('a'*40,[('skills/supabase','supabase','one'),('skills/other','other','two')])
        with tempfile.TemporaryDirectory() as td,patch('github_archive.download',return_value=data):
            self.s.seeds['supabase']=snapshot(build('supabase',Path(td)))
            self.call('enable')
        return data

    def test_offline_index(self):
        catalog=self.s.listing()
        self.assertEqual(len(catalog),9)
        self.assertEqual([s['key'] for s in catalog if s['enabled']],['cursor'])
        self.assertEqual([v['count'] for v in catalog],[124,39,19,6,9,25,2,245,214])
        counts=Counter()
        for k in VENDORS:
            rows=self.call('browse',k)
            self.assertTrue(all(k+'/'+r['name'] in LABELS for r in rows))
            self.assertTrue(all(any('一'<=c<='鿿' for c in r['desc']) for r in rows))
            counts.update(r['name'] for r in rows)
            self.assertEqual(len({r['name'] for r in rows}),len(rows))
        counts.update(r['name'] for r in self.call('browse','cursor'))
        self.assertEqual((sum(counts.values()),len(counts)),(683,677))

    def test_locked_and_disabled(self):
        self.fixture()
        sid='official-supabase/supabase'
        self.m.apply('claude','install',[sid],self.m.revision)
        dest=self.home/'.claude/skills/supabase'
        self.assertTrue((dest/'SKILL.md').exists())
        self.assertFalse((dest.resolve().parent/'other').exists())
        self.call('lock')
        with self.assertRaises(ValueError):
            self.call('check')
        self.call('disable')
        self.assertNotIn(sid,self.m.byid)
        self.assertTrue(next(x for x in self.m.catalog('claude')['items'] if x['id']==sid)['retired'])
        self.assertTrue(dest.is_symlink())
        with patch('github_archive.download',side_effect=AssertionError):
            self.call('enable')
        self.assertIn(sid,self.m.byid)
        self.call('disable')
        self.m.apply('claude','remove',[sid],self.m.revision)
        self.assertFalse(dest.is_symlink())

    def test_update_two_step_and_rollback(self):
        self.fixture()
        ids=['official-supabase/'+n for n in ('supabase','other')]
        self.m.apply('cursor','install',ids,self.m.revision)
        original=self.m.revision
        v2=archive('b'*40,[('skills/supabase','supabase','revision 2'),('skills/other','other','two'),('skills/plus','extra','additional')])
        with patch('github_archive.download',return_value=v2):
            change=self.call('check')
        self.assertEqual(change['changed'],['supabase'])
        self.assertEqual(change['added'],['extra'])
        self.assertEqual(self.m.revision,original)
        self.call('apply',ticket=change['ticket'])
        with self.assertRaises(ValueError):
            self.call('apply',ticket=change['ticket'])
        self.assertEqual([x['id'] for x in self.m.catalog('cursor')['items'] if x.get('update')],[ids[0]])
        link=self.home/'.cursor/skills/supabase/SKILL.md'
        self.assertTrue(link.read_text().endswith('one'))
        self.m.apply('cursor','update',ids[:1],self.m.revision)
        self.assertTrue(link.read_text().endswith('revision 2'))
        self.m.apply('cursor','rollback',ids[:1],self.m.revision)
        self.assertTrue(link.read_text().endswith('one'))
        with zipfile.ZipFile(io.BytesIO(self.m.download([ids[0],'cursor-team-kit/fix-ci']))) as z:
            self.assertEqual(json.loads(z.read('skillx.json'))['repositories']['official-supabase']['commit'],'b'*40)
            self.assertNotIn('official-supabase/skills/other/SKILL.md',z.namelist())

    def test_identity_and_checksum(self):
        with self.assertRaises(ValueError):
            self.s.handle('enable',dict(key='https://example.com/skills'))
        for sha in ('d'*40,self.s.current('openai')['commit']):
            with patch('github_archive.download',return_value=archive(sha,[('skills/.curated/pdf','pdf','tampered')])):
                with self.assertRaises(ValueError):
                    self.call('enable','openai')
        self.assertEqual(len(self.m.byid),124)

    def test_microsoft_paths_only(self):
        data=archive('c'*40,[('.github/skills/example','example','copy'),('.github/plugins/abc/skills/example','example','main'),('.github/workflows/no','no','ignored')])
        with patch('github_archive.download',return_value=data),tempfile.TemporaryDirectory() as td:
            with self.assertRaises(ValueError):
                checkout_zip(parse_repo('owner/repo'),Path(td),None)
            result=build('microsoft',Path(td))
            self.assertEqual(result['duplicates'],1)
            self.assertEqual(len(result['items']),1)
            item=result['items'][0]
            self.assertTrue(item['path'].startswith('.github/plugins/'))
            self.assertEqual(item['aliases'],['.github/skills/example/SKILL.md'])
            self.assertIn('脚本',item['components'])

    def test_cursor_settings_and_signals(self):
        self.call('lock','cursor')
        with self.assertRaises(ValueError):
            self.m.sync()
        self.call('disable','cursor')
        self.assertFalse(self.m.byid)
        self.call('enable','cursor')
        self.assertEqual(len(self.m.byid),124)
        self.assertIn('MCP',requirements('MCP client',False))
        self.assertIn('Claude 工具',requirements('CLAUDE_PLUGIN_ROOT',False))
        self.assertIn('Codex 工具',requirements('$CODEX_HOME',False))
