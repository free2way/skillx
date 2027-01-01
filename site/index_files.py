"""Maintainer tool: pin public download paths and hashes, never publish upstream archives."""
import hashlib
import io
import json
from pathlib import Path
import sys
import tempfile
import time
import zipfile
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
import github_archive
from official import VENDORS, INDEX, build, snapshot, category


def vendor_files(key, seed):
    label, repo, _, _ = VENDORS[key]
    commit = seed['commit']
    for attempt in range(3):
        try:
            data = github_archive.download(dict(repo=repo, branch=commit), None)
            break
        except Exception:
            if attempt == 2:
                raise
            time.sleep(3)
    with tempfile.TemporaryDirectory() as td, patch('github_archive.download',return_value=data):
        folder = Path(td)
        bundle = build(key,folder,commit)
        if snapshot(bundle) != seed:
            raise ValueError('Snapshot mismatch: '+key)
        with zipfile.ZipFile(io.BytesIO(data)) as original:
            root = original.namelist()[0].split('/')[0]+'/'
            names = set(original.namelist())
            license = next((f for f in ('LICENSE','LICENSE.md','LICENSE.txt') if root+f in names),None)
            files = {}
            entries = {r['name']:r for r in bundle['items']}
            with zipfile.ZipFile(folder/'skills.zip') as selected:
                for f in selected.infolist():
                    path = f.filename.split('/',1)[1]
                    if path == 'LICENSE':
                        source = license
                    else:
                        _, name, rel = path.split('/',2)
                        source = entries[name]['path'][:-8]+rel
                    content = selected.read(f)
                    if content != original.read(root+source):
                        raise ValueError(source)
                    files[path]=[len(content),hashlib.sha256(content).hexdigest(),int(bool(f.external_attr>>16&0o111))]
            return dict(name=label,repo=repo,commit=commit,license=license,files=files,
                        categories={name:category(name) for name in entries})


if __name__=='__main__':
    seeds = json.loads(INDEX.read_text())
    dest = ROOT/'site'/'files.json'
    output = json.loads(dest.read_text()) if dest.exists() else {}
    for key,seed in seeds.items():
        if key in output and output[key]['commit']==seed['commit'] and '--force' not in sys.argv:
            continue
        output[key]=vendor_files(key,seed)
        print(key,len(output[key]['files']),flush=True)
        dest.write_text(json.dumps(output,ensure_ascii=False,separators=(',',':')))

    cursor = ROOT/'data'/'skills.zip'
    with zipfile.ZipFile(cursor) as z:
        output['cursor']=dict(name='Cursor',repo='cursor/plugins',
            commit=json.loads((ROOT/'data'/'catalog.json').read_text())['commit'],
            sha256=hashlib.sha256(cursor.read_bytes()).hexdigest(),
            executable=[e.filename for e in z.infolist() if e.external_attr>>16&0o111])
    dest.write_text(json.dumps(output,ensure_ascii=False,separators=(',',':')))
