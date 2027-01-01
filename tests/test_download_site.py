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
            self.assertIn({'source':'/web','destination':'/web.html'}, config['rewrites'])
            for name in ('public','data','licenses'):
                (root/name).mkdir()
            files = ['site/index.html', 'site/style.css', 'public/mark.svg',
                     'preview.png', 'preview-check.png', 'preview-official.png',
                     'site/web.html','site/compiled/market.css','site/compiled/market.js',
                     'site/files.json','data/mcp.json','data/skills.zip']
            inputs = ['data/catalog.json','data/official-index.json','data/official-zh.json']
            inputs += ['licenses/'+n+'.txt' for n in ('react','react-dom','scheduler','lucide-react','lobehub','fflate','auth-js','tslib')]
            for name in inputs + [n for n in files if not n.startswith('site/')]:
                shutil.copyfile(ROOT/name, root/name)
            for cwd in (root/'macos', root):
                with self.subTest(cwd=cwd):
                    subprocess.run(['sh','-c',config['buildCommand']], cwd=cwd, check=True, timeout=30)
                    out = cwd/config['outputDirectory']
                    self.assertEqual({f.name for f in out.iterdir()}, {Path(f).name for f in files} | {'skills.json','notices.txt'})
                    catalog=json.loads((out/'skills.json').read_text())
                    self.assertEqual(len(catalog['vendors']),9)
                    self.assertEqual(len({r['id'] for r in catalog['skills']}),683)
                    self.assertEqual(len(json.loads((out/'mcp.json').read_text())),580)
                    self.assertIn('fflate',(out/'notices.txt').read_text())
                    self.assertIn('href="/web"',(out/'index.html').read_text())
                    for name in files:
                        self.assertEqual((out/Path(name).name).read_bytes(), (root/name).read_bytes())
