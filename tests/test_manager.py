import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile
from manager import Manager

ONE='cursor-team-kit/fix-ci'
TWO='teaching/create-learning-path'


class LocalInstallation(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.home=Path(folder.name)
        self.project=self.home/'project'
        self.project.mkdir()
        self.m=Manager(self.home,self.project)
        self.addCleanup(self.m.db.close)
        self.commit=self.m.data['commit']

    def apply(self,action,ids=(ONE,),scope='both'):
        return self.m.apply(scope,action,list(ids),self.commit)

    def test_all_sources(self):
        rows=list(self.m.byid.values())
        self.assertEqual(len(rows),124)
        self.assertEqual(len({s['plugin'] for s in rows}),28)
        for batch in (rows,rows[::-1]):
            ids={s['name']:s['id'] for s in batch}
            self.assertEqual(self.apply('install',ids.values())['count'],122)
            for name in ids:
                entry=self.home/'.agents/skills'/name/'SKILL.md'
                self.assertIn('name: '+name+'\n',entry.read_text())
                self.assertLess(len(entry.read_bytes()),24000)
            self.apply('remove',ids.values())

    def test_duplicate_and_occupied(self):
        with self.assertRaises(ValueError):
            self.apply('install',[ONE,'cursor-team-kit/pr-review-canvas','pr-review-canvas/pr-review-canvas'])
        self.assertFalse((self.home/'.agents/skills/fix-ci').exists())
        other=self.home/'.codex/skills/fix-ci'
        other.mkdir(parents=True)
        with self.assertRaises(ValueError):
            self.apply('install')
        self.assertTrue(other.is_dir())

    def test_batch_recovery(self):
        original=self.m.replace
        def fail_second(path,old,new):
            if path.name=='create-learning-path':
                raise OSError('simulated')
            original(path,old,new)
        with patch.object(self.m,'replace',side_effect=fail_second),self.assertRaises(OSError):
            self.apply('install',[ONE,TWO])
        self.assertFalse((self.home/'.agents/skills/fix-ci').is_symlink())
        self.assertFalse(self.m.records('both'))

    def test_project_and_foreign_data(self):
        self.apply('install',scope='project')
        target=self.project/'.agents/skills/fix-ci'
        self.assertTrue(target.is_symlink())
        target.unlink()
        target.write_text('user')
        with self.assertRaises(ValueError):
            self.apply('remove',scope='project')
        self.assertEqual(target.read_text(),'user')
        self.assertFalse(self.m.records('both'))

    def test_separate_platforms(self):
        for scope,base in [('codex','.codex/skills'),('agy','.gemini/config/skills')]:
            self.apply('install',scope=scope)
            self.assertTrue((self.home/base/'fix-ci'/'SKILL.md').is_file())
        self.apply('remove',scope='codex')
        self.assertTrue((self.home/'.gemini/config/skills/fix-ci').is_symlink())

    def test_update_and_rollback(self):
        self.apply('install',[TWO])
        location=self.home/'.agents/skills/create-learning-path'
        first=location.resolve()
        row=self.m.byid[TWO]
        next_version=self.home/'next'
        next_version.mkdir()
        checksum=hashlib.sha256()
        with zipfile.ZipFile(self.m.src/'skills.zip') as z, zipfile.ZipFile(next_version/'skills.zip','w') as out:
            for e in z.infolist():
                if not e.filename.startswith('teaching/'):
                    continue
                b=z.read(e)
                if e.filename.endswith('SKILL.md'):
                    b+=b'\nRevision two'
                checksum.update(e.filename.encode()+b'\0'+hashlib.sha256(b).digest()+bytes([bool(e.external_attr>>16&0o111)]))
                out.writestr(e,b)
        self.m.src=next_version
        self.m.byid[TWO]={**row,'version':'2.0','hash':checksum.hexdigest()}
        self.apply('update',[TWO])
        self.assertNotEqual(location.resolve(),first)
        self.assertIn('Revision two',(location/'SKILL.md').read_text())
        self.apply('rollback',[TWO])
        self.assertEqual(location.resolve(),first)

    def test_export(self):
        with zipfile.ZipFile(io.BytesIO(self.m.download([ONE,TWO]))) as z:
            self.assertIn('cursor-team-kit/LICENSE',z.namelist())
            self.assertEqual(json.loads(z.read('skillx.json'))['skills'],[ONE,TWO])
            self.assertNotIn('cursor-team-kit/skills/deslop/SKILL.md',z.namelist())

    def test_invalid_sources(self):
        for sid in ['../../x','none','pstack/not-real']:
            with self.assertRaises(ValueError):
                self.apply('install',[sid])
        with self.assertRaises(ValueError):
            self.m.apply('both','install',[ONE],'old')
        (self.project/'.agents').symlink_to(self.home)
        with self.assertRaises(ValueError):
            self.apply('install',scope='project')


if __name__=='__main__':
    unittest.main()
