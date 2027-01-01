import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from backup import unpack
from manager import Manager, GLOBAL, PROJECT
from official import build, snapshot
from test_official import archive


class BackupTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        self.old = root/'old'/'alpha'
        self.new = root/'new'/'beta'
        for path in (self.old,self.new):
            path.mkdir(parents=True)
        self.a = Manager(self.old.parent,self.old)
        self.b = Manager(self.new.parent,self.new)
        for m in (self.a,self.b):
            self.addCleanup(m.db.close)
        self.sid='cursor-team-kit/fix-ci'

    def install(self, scope='both'):
        self.a.apply(scope,'install',[self.sid],self.a.revision)

    def export(self,history=True,services=True):
        return self.a.backups.handle('export',dict(history=history,services=services))

    def restore(self,p):
        return self.b.backups.handle('apply',dict(ticket=p['ticket'],revision=p['revision'],confirm=True))

    def test_all_scopes_and_remap(self):
        choices=['cursor-team-kit/fix-ci','cursor-team-kit/deslop','cursor-team-kit/verify-this',
                 'cursor-team-kit/control-ui']
        for i,scope in enumerate([*GLOBAL,*PROJECT]):
            sid=choices[i%4]
            self.a.apply(scope,'install',[sid],self.a.revision)
        with self.a.db:
            self.a.set_pref('stars',[self.sid])
            self.a.set_pref('skills.auto',False)
            self.a.set_pref('update.auto',False)
        data=self.export()
        p=self.b.backups.preview(data)
        self.assertEqual(p['installs'],5)
        self.assertNotIn(str(self.old),json.dumps(p))
        self.assertFalse((self.new/'.agents').exists())
        p=self.b.backups.handle('map',dict(ticket=p['ticket'],project='p1'),self.new)
        self.assertEqual(p['installs'],8)
        self.assertEqual(self.restore(p)['count'],8)
        for i,scope in enumerate([*GLOBAL,*PROJECT]):
            link=self.b.target(scope)[0]/choices[i%4].split('/')[1]
            self.assertTrue(link.is_symlink() and link.resolve().is_relative_to(self.b.root))
            self.assertTrue((link/'SKILL.md').is_file())
        self.assertEqual(self.b.pref('stars'),[self.sid])
        self.assertFalse(self.b.pref('skills.auto'))
        self.assertFalse(self.b.pref('update.auto'))
        with self.assertRaises(ValueError):
            self.restore(p)

    def test_manual_conflict_and_stale_plan(self):
        self.install()
        data=self.export()
        p=self.b.backups.preview(data)
        folder=self.b.home/'.agents/skills/fix-ci'
        folder.mkdir(parents=True)
        (folder/'SKILL.md').write_text('manual')
        with self.assertRaises(ValueError):
            self.restore(p)
        p=self.b.backups.preview(data)
        self.assertEqual(p['installs'],0)
        self.assertEqual(self.restore(p)['skipped'],1)
        self.assertEqual((folder/'SKILL.md').read_text(),'manual')

    def test_missing_link_and_deleted_cache(self):
        self.install()
        data=self.export()
        self.restore(self.b.backups.preview(data))
        link=self.b.home/'.agents/skills/fix-ci'
        link.unlink()
        self.assertEqual(self.restore(self.b.backups.preview(data))['count'],1)
        self.assertTrue(link.is_symlink())
        version=link.resolve().parent.parent
        version.rename(self.b.home/'removed')
        self.assertFalse(link.exists())
        self.assertEqual(self.restore(self.b.backups.preview(data))['count'],1)
        self.assertTrue((link/'SKILL.md').is_file())
        (link/'SKILL.md').write_text('user changes')
        self.assertEqual(self.restore(self.b.backups.preview(data))['count'],0)
        self.assertEqual((link/'SKILL.md').read_text(),'user changes')

    def test_settings_opt_out_and_cancel(self):
        self.install()
        with self.a.db:
            self.a.set_pref('stars',[self.sid])
        p=self.b.backups.preview(self.export())
        self.b.backups.handle('close',p)
        with self.assertRaises(ValueError):
            self.restore(p)
        p=self.b.backups.preview(self.export())
        p=self.b.backups.handle('plan',dict(ticket=p['ticket'],settings=False))
        self.restore(p)
        self.assertIsNone(self.b.pref('stars'))

    def test_two_phase_rollback(self):
        self.install()
        self.install('claude')
        with self.a.db:
            self.a.set_pref('stars',[self.sid])
        p=self.b.backups.preview(self.export())
        replace=self.b.replace
        def fail(path,before,after):
            if '.claude' in path.parts:
                raise OSError('injected')
            replace(path,before,after)
        with patch.object(self.b,'replace',side_effect=fail),self.assertRaises(OSError):
            self.restore(p)
        self.assertFalse((self.b.home/'.agents/skills/fix-ci').is_symlink())
        self.assertIsNone(self.b.pref('stars'))
        self.assertEqual(self.b.backups.inventory()['skills'],0)

    def test_project_symlink(self):
        self.install('project')
        p=self.b.backups.preview(self.export())
        p=self.b.backups.handle('map',dict(ticket=p['ticket'],project='p1'),self.new)
        (self.new/'.agents').symlink_to(self.old)
        with self.assertRaises(ValueError):
            self.restore(p)
        self.assertFalse((self.old/'skills').exists())

    def test_corrupt_payload_and_unexpected_member(self):
        self.install()
        data=self.export()
        for mode in ('digest','path','link','format','identity'):
            out=io.BytesIO()
            with zipfile.ZipFile(io.BytesIO(data)) as z,zipfile.ZipFile(out,'w') as dest:
                for e in z.infolist():
                    body=z.read(e)
                    if mode=='digest' and e.filename.endswith('/SKILL.md'):
                        body+=b'change'
                    if e.filename=='manifest.json':
                        doc=json.loads(body)
                        if mode=='format':
                            doc['format']='future'
                        if mode=='identity':
                            doc['rows'][0]['row']['name']='../escaped'
                        body=json.dumps(doc).encode()
                    if mode=='link' and e.filename.endswith('/SKILL.md'):
                        e.external_attr=0o120777<<16
                    dest.writestr(e,body)
                if mode=='path':
                    dest.writestr('../escape','bad')
            with self.assertRaises(ValueError,msg=mode):
                self.b.backups.preview(out.getvalue())
        self.assertEqual(self.b.backups.inventory()['skills'],0)

    def test_mcp_paused_rebind_no_secrets(self):
        key='mcp:'+str(self.a.home/'.claude.json')
        with self.a.db:
            self.a.set_pref('credentials',{'hidden-id':{'secret':'never-transfer'}})
            self.a.set_pref(key,{'docs':dict(active=True,auth='hidden-id',direct=dict(url='https://example.com/mcp'),
                         spec=dict(command='/private/old/bridge',args=['hidden-id']))})
        req=dict(host='cursor',project=str(self.old),name='demo',action='add',transport='stdio',command='node',args=['abc.js'])
        self.a.mcp.handle('apply',self.a.mcp.handle('preview',req))
        data=self.export()
        doc,_=unpack(data)
        for value in ('hidden-id','never-transfer','/private/old/bridge'):
            self.assertNotIn(value,json.dumps(doc))
        self.assertFalse(unpack(self.export(services=False))[0]['services'])
        p=self.b.backups.preview(data)
        p=self.b.backups.handle('map',dict(ticket=p['ticket'],project='p1'),self.new)
        self.assertEqual(self.restore(p)['services'],2)
        self.assertFalse((self.b.home/'.claude.json').exists())
        self.assertFalse((self.new/'.cursor/mcp.json').exists())
        record=self.b.mcp.listing('claude',None)['items'][0]
        self.assertEqual(record['status'],'paused')
        self.assertTrue(record['needsAuth'])
        with self.assertRaises(ValueError):
            self.b.mcp.plan(dict(host='claude',name='docs',action='resume'))
        self.assertEqual(self.b.mcp.listing('cursor',str(self.new))['items'][0]['args'],['abc.js'])

    def test_private_repo_offline_and_pending(self):
        m=self.a
        content=archive('e'*40,[('skills/tool','tool','private contents')])
        with patch.object(m.vault,'fetch',return_value=dict(kind='github',secret='secret')),patch('github_archive.download',return_value=content):
            preview=m.repositories.preview(dict(url='example/skills',branch='stable',folder='skills',auth='credential-id'))
            m.repositories.change('import',dict(ticket=preview['ticket'],ids=[preview['items'][0]['index']]))
        key=next(iter(m.repos))
        m.apply('both','install',[key+'/tool'],m.revision)
        data=self.export()
        self.assertNotIn('credential-id',json.dumps(unpack(data)[0]))
        self.restore(self.b.backups.preview(data))
        self.assertIn('private contents',(self.b.home/'.agents/skills/tool/SKILL.md').read_text())
        self.assertTrue(self.b.repos[key]['pending'])
        self.assertFalse(self.b.skill_updates.sources()[key]['enabled'])
        self.assertTrue(next(x for x in self.b.catalog('both')['items'] if x['name']=='tool')['retired'])

    def test_history_restore_and_opt_in_replacement(self):
        m=self.a
        old=archive('a'*40,[('skills/test','test','first')])
        newer=archive('b'*40,[('skills/test','test','second')])
        def official(op,**params):
            return m.official.handle(op,dict(key='supabase',commit=m.official.current('supabase')['commit'],**params))
        with patch('github_archive.download',return_value=old),tempfile.TemporaryDirectory() as t:
            m.official.seeds['supabase']=snapshot(build('supabase',Path(t)))
            official('enable')
        sid='official-supabase/test'
        m.apply('both','install',[sid],m.revision)
        initial=self.export()
        with patch('github_archive.download',return_value=newer):
            official('apply',ticket=official('check')['ticket'])
        m.apply('both','update',[sid],m.revision)
        self.assertFalse(unpack(self.export(history=False))[0]['rows'][0]['history'])
        p=self.b.backups.preview(self.export())
        self.assertEqual(self.restore(p)['history'],1)
        self.assertEqual(len(self.b.skill_updates.report()[0]['rows'][0]['history']),1)
        p=self.b.backups.preview(initial)
        self.assertEqual(p['installs'],0)
        p=self.b.backups.handle('plan',dict(ticket=p['ticket'],replace=True))
        self.assertEqual(self.restore(p)['count'],1)
        self.assertIn('first',(self.b.home/'.agents/skills/test/SKILL.md').read_text())
        self.b.apply('both','rollback',[sid],self.b.revision)
        self.assertIn('second',(self.b.home/'.agents/skills/test/SKILL.md').read_text())
