"""Build the portable source archive from a fixed manifest without local state."""
from pathlib import Path
import json
import zipfile

root = Path(__file__).resolve().parents[1]
version = json.loads((root/'package.json').read_text())['version']
out = root/f'skillX-{version}-source.zip'
files = [
    'web', 'supabase', 'site', 'vercel.json', 'public', 'adapter', 'data', 'tests', 'licenses', 'labels.tsv',
    'manager.py', 'list_sync.py', 'backup.py', 'preview-backup.png', 'preview-web.png', 'skill_updates.py', 'preview-skills.png', 'updates.py', 'clients.py', 'diagnostics.py', 'LICENSE', 'preview-check.png', 'preview-updates.png', 'macos', 'desktop.py', 'vault.py', 'github_archive.py',
    'transport.py', 'mcp.py', 'repositories.py', 'official.py', 'server.py',
    'catalog.py', 'package.json', 'package-lock.json', 'tsconfig.json',
    '启动 skillX.command', 'README.md', '.gitignore', 'preview.png',
    'preview-dark.png', 'preview-probe.png', 'preview-mcp.png', 'preview-github.png',
    'preview-official.png', 'preview-variants.png'
]
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for part in files:
        item = root/part
        if not item.exists():
            raise FileNotFoundError(item)
        for f in sorted(item.rglob('*') if item.is_dir() else (item,)):
            if f.is_file() and not f.is_symlink() and '__pycache__' not in f.parts and '.temp' not in f.parts and not f.name.startswith('.env') and not f.name.startswith(('._','.DS_Store')):
                z.write(f, 'skillX/'+f.relative_to(root).as_posix())
with zipfile.ZipFile(out) as z:
    assert not z.testzip()
    print(out.name, len(z.namelist()), out.stat().st_size)
