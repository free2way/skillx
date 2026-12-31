"""Manual network test. From skillX/ run python3 -B tests/verify_sources.py."""
from pathlib import Path
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from manager import Manager
from diagnostics import inspect_package
from official import VENDORS


def verify():
    with tempfile.TemporaryDirectory() as td:
        m = Manager(Path(td))
        try:
            for key in VENDORS:
                source = m.official.current(key)
                m.official.handle('enable', {'key': key, 'commit': source['commit']})
                ids = [s for s, r in m.byid.items() if r.get('vendor') == key]
                assert len(ids) == len(source['items'])
                m.apply('claude', 'install', ids, m.revision)
                m.apply('claude', 'remove', ids, m.revision)
                print(key, len(ids), source['commit'][:8], flush=True)
            for row in m.byid.values():
                inspect_package(m,row)
            print('Dependency checks OK')
            print(len(m.byid), 'entries,', len({r['name'] for r in m.byid.values()}), 'unique names')
        finally:
            m.db.close()


if __name__ == '__main__':
    verify()
