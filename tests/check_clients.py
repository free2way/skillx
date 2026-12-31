"""Optional real local CLI discovery in disposable profiles. No model prompts."""
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from clients import CLIENTS, executable
from manager import Manager

def verify():
    with tempfile.TemporaryDirectory() as td:
        home = Path(td).resolve()
        project = home/'project'
        project.mkdir()
        bin_dir = home/'.local/bin'
        bin_dir.mkdir(parents=True)
        for _, binary, _ in CLIENTS.values():
            path = executable(Path.home(), binary)
            if path:
                (bin_dir/binary).symlink_to(path)
        m = Manager(home, project)
        try:
            for base in ('',str(project)):
                args = dict(id='cursor-team-kit/fix-ci',project=base,revision=m.revision)
                result = m.diagnostics.check(args)
                for c in result['platforms']:
                    print('project' if base else 'global', c['title'], c['result'], c['evidence'], flush=True)
                assert len(result['platforms']) == 4
        finally:
            m.db.close()

if __name__ == '__main__':
    verify()
