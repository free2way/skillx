"""Exercise the actual Vercel command using both observed project roots."""
from pathlib import Path
import json
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]


@unittest.skipUnless(shutil.which('node') and shutil.which('sh'), 'requires Node.js and sh')
class DownloadSite(unittest.TestCase):
    def test_build_from_repo_and_macos(self):
        config = json.loads((ROOT/'vercel.json').read_text())
        self.assertIsNone(config['framework'])
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'macos').mkdir()
            shutil.copytree(ROOT/'site', root/'site')
            (root/'public').mkdir()
            files = ['site/index.html', 'site/style.css', 'public/mark.svg',
                     'preview.png', 'preview-check.png', 'preview-official.png']
            for name in files[2:]:
                shutil.copyfile(ROOT/name, root/name)
            for cwd in (root/'macos', root):
                with self.subTest(cwd=cwd):
                    subprocess.run(['sh','-c',config['buildCommand']], cwd=cwd, check=True, timeout=30)
                    out = cwd/config['outputDirectory']
                    self.assertEqual({f.name for f in out.iterdir()}, {Path(f).name for f in files})
                    for name in files:
                        self.assertEqual((out/Path(name).name).read_bytes(), (root/name).read_bytes())
