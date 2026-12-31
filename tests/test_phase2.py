from pathlib import Path
from unittest.mock import patch
import io
import json
import subprocess
import tempfile
import tomllib
import unittest
import zipfile

from manager import Manager
from mcp import FILES, endpoint, LIBRARY
from repositories import parse_repo, read_tree


class PhaseTwo(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home=Path(folder.name)
        self.project=self.home/'project'
        self.project.mkdir()
        self.m=Manager(self.home,self.project)
        self.addCleanup(self.m.db.close)
        self.api=self.m.mcp.handle

    def write(self,req):
        plan=self.api('preview',req)
        self.api('apply',plan)
        return plan

    def test_scopes(self):
        for key,rel in [('claude','.claude'),('cursor','.cursor'),('projectCursor','.cursor'),('projectClaude','.claude')]:
            dest=(self.project if key.startswith('project') else self.home)/rel/'skills/fix-ci'
            args=(['cursor-team-kit/fix-ci'],self.m.revision)
            self.m.apply(key,'install',*args)
            self.assertTrue((dest/'SKILL.md').is_file())
            self.assertIn('name: fix-ci',(dest/'SKILL.md').read_text())
            self.m.apply(key,'remove',*args)
            self.assertFalse(dest.is_symlink())

    def test_config_lifecycle(self):
        for host in FILES:
            for local in [False,True]:
                req=dict(host=host,project=str(self.project.resolve()) if local else '',name='demo',action='add',transport='http',url='https://example.org/mcp')
                path=self.m.mcp.file(host,req['project'])
                path.parent.mkdir(exist_ok=True,parents=True)
                raw='# hello\n[other]\nkey=true\n[mcp_servers.mine]\ncommand="keep"\n' if host=='codex' else '{"locale":"zh","mcpServers":{"mine":{"command":"keep","env":{"secret":"private-key"}}}}'
                path.write_text(raw)
                plan=self.api('preview',req)
                self.assertEqual(path.read_text(),raw)
                self.api('apply',plan)
                with self.assertRaises(ValueError):
                    self.api('apply',plan)
                listing=self.api('list',req)
                self.assertNotIn('private-key',str(listing))
                self.assertEqual(len(listing['items']),2)
                def servers():
                    if host=='codex':
                        return tomllib.loads(path.read_text())['mcp_servers']
                    return json.loads(path.read_text())['mcpServers']
                self.assertEqual(servers()['demo']['serverUrl' if host=='agy' else 'url'],req['url'])
                if host=='claude':
                    self.assertEqual(servers()['demo']['type'],'http')
                self.write(dict(req,action='pause'))
                self.assertNotIn('demo',servers())
                self.write(dict(req,action='resume'))
                self.write(dict(req,action='edit',transport='stdio',command='node',args=['example.js','hello "world"']))
                self.assertEqual(servers()['demo']['args'],['example.js','hello "world"'])
                self.write(dict(req,action='delete'))
                self.assertEqual(list(servers()),['mine'])
                self.assertIn('# hello' if host=='codex' else 'private-key',path.read_text())
                self.assertEqual(path.stat().st_mode&0o777,0o600)
                with self.assertRaises(ValueError):
                    self.write(dict(req,action='delete',name='mine'))

    def test_config_protection(self):
        req=dict(host='claude',name='sample',action='add',transport='http',url='https://example.org/mcp')
        path=self.home/'.claude.json'
        plan=self.api('preview',req)
        path.write_text('{"locale":"custom"}')
        with self.assertRaises(ValueError):
            self.api('apply',plan)
        self.assertEqual(json.loads(path.read_text()),{'locale':'custom'})
        path.write_text('bad json')
        with self.assertRaises(ValueError):
            self.write(req)
        self.assertEqual(path.read_text(),'bad json')
        path.unlink()
        path.symlink_to(self.home/'other')
        with self.assertRaises(ValueError):
            self.write(req)

    def test_endpoints(self):
        for item in json.loads(LIBRARY.read_text()):
            self.assertEqual(endpoint(item['url']),item['url'])
        for url in ['file:///tmp/x','https://a:b@host.com','http://host.com','https://a.com/?token=x','https://a.com/\ncommand']:
            with self.assertRaises(ValueError):
                endpoint(url)
        self.assertEqual(endpoint('http://localhost:7890/mcp'),'http://localhost:7890/mcp')

    def test_repository_url(self):
        self.assertEqual(parse_repo('https://github.com/test/name/tree/main/skills/a'),dict(repo='test/name',branch='main',folder='skills/a'))
        for url in ['http://localhost/u/a','https://evil.org/owner/name','-x/x','a/..','https://token@github.com/org/repo']:
            with self.assertRaises(ValueError):
                parse_repo(url)

    def test_repository_lifecycle(self):
        src=self.home/'source'
        src.mkdir()
        def git(*args):
            subprocess.run(['git','-c','core.hooksPath=/dev/null','-c','commit.gpgsign=false','-c','user.name=Tests','-c','user.email=test@example.com',*args],cwd=src,check=True,stdout=subprocess.DEVNULL)
        git('init','-q')
        for name in ('alpha','beta'):
            path=src/'nested'/name
            path.mkdir(parents=True)
            (path/'SKILL.md').write_text('---\nname: '+name+'\ndescription: >-\n  public skill\n---\nContent')
            (path/'command.py').write_text('raise ValueError()')
            (path/'external').symlink_to('/etc/hosts')
        git('add','nested')
        git('commit','-qm','fixture')
        with patch('repositories.checkout',side_effect=lambda info,dest:read_tree(src,info,dest)):
            preview=self.m.repositories.preview({'url':'owner/repo','folder':'nested'})
        self.assertEqual(len(preview['items']),2)
        self.assertEqual(len(self.m.byid),124)
        plugin=self.m.repositories.change('import',dict(ticket=preview['ticket'],ids=[preview['items'][0]['index']]))['plugin']
        self.m.load()
        sid=plugin+'/alpha'
        self.assertEqual(len(self.m.byid),125)
        self.m.apply('claude','install',[sid],self.m.revision)
        path=self.home/'.claude/skills/alpha'
        self.assertTrue((path/'command.py').is_file())
        self.assertFalse((path/'external').exists())
        package=zipfile.ZipFile(io.BytesIO(self.m.download([sid,'cursor-team-kit/fix-ci'])))
        self.assertIn(plugin+'/skills/alpha/SKILL.md',package.namelist())
        self.assertIn('cursor-team-kit/skills/fix-ci/SKILL.md',package.namelist())
        first=self.m.revision
        (src/'nested/alpha/SKILL.md').write_text((path/'SKILL.md').read_text()+' v2')
        git('commit','-qam','second')
        with patch('repositories.checkout',side_effect=lambda info,dest:read_tree(src,info,dest)):
            preview=self.m.repositories.preview({'url':'owner/repo','folder':'nested'})
        self.assertEqual(plugin,self.m.repositories.change('import',dict(ticket=preview['ticket'],ids=[0]))['plugin'])
        with self.assertRaises(ValueError):
            self.m.apply('claude','update',[sid],first)
        self.m.apply('claude','update',[sid],self.m.revision)
        self.assertTrue((path/'SKILL.md').read_text().endswith(' v2'))
        self.m.apply('claude','rollback',[sid],self.m.revision)
        self.assertFalse((path/'SKILL.md').read_text().endswith(' v2'))
        self.m.repositories.change('remove',dict(plugin=plugin))
        self.assertTrue(path.is_symlink())
        self.m.apply('claude','remove',[sid],self.m.revision)
        self.assertFalse(path.is_symlink())

    def test_manual_invocation(self):
        with zipfile.ZipFile(self.m.src/'skills.zip') as z:
            data=z.read('pstack/skills/poteto-mode/SKILL.md').decode()
            self.assertIn('disable-model-invocation: true',data.split('---')[1])
            self.assertIn(b'allow_implicit_invocation: false',z.read('pstack/skills/poteto-mode/agents/openai.yaml'))

    def test_backup_and_external_edits(self):
        req=dict(host='cursor',name='sample',action='add',transport='http',url='https://example.org/mcp')
        path=self.home/'.cursor/mcp.json'
        path.parent.mkdir()
        raw=b'{"mcpServers": {}, "other": "sample"}'
        path.write_bytes(raw)
        self.write(req)
        backup,=list((self.m.root/'backups').glob('*.bak'))
        self.assertEqual(backup.read_bytes(),raw)
        self.assertEqual(backup.stat().st_mode & 0o777,0o600)
        modified=path.read_text().replace('example.org','example.com')
        path.write_text(modified)
        self.assertEqual(self.api('list',req)['items'][0]['status'],'changed')
        for action in ('edit','pause','delete'):
            with self.assertRaises(ValueError):
                self.write(dict(req,action=action))
        self.assertEqual(path.read_text(),modified)
