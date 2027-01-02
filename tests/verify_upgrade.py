"""macOS release rehearsal using only disposable apps, a local signed DMG and no real profile."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
import updates as u


def launch(app, stage):
    helper = app/'Contents/Helpers/skillXUpgrade'
    with subprocess.Popen(['/bin/sleep','0.5']) as old:
        with subprocess.Popen([str(helper),str(old.pid),str(app),str(stage),'--smoke-test'],
                              stdin=-1, stdout=-1, start_new_session=True) as process:
            assert process.stdout.readline()==b'READY\n'
            process.stdin.write(b'COMMIT\n')
            process.stdin.flush()
            old.wait()
            return process.wait(timeout=105)


def verify():
    version = u.VERSION
    dmg = Path(f'skillX-{version}-macOS-arm64.dmg').resolve()
    sig = dmg.with_suffix('.dmg.sig')
    digest = hashlib.sha256(dmg.read_bytes()).hexdigest()
    u.verify_signature(dmg,sig)
    with tempfile.TemporaryDirectory(prefix='skillX rehearsal ') as td:
        root = Path(td).resolve()
        bad = root/'bad.sig'
        bad.write_bytes(sig.read_bytes()[:-1]+bytes([sig.read_bytes()[-1]^1]))
        try:
            u.verify_signature(dmg,bad)
        except ValueError:
            print('Invalid signature rejected',flush=True)
        else:
            raise AssertionError('tampered signature')
        app = root/'skillX.app'
        # Use the exact released app for the candidate. Simulate an older
        # updater-capable build in a separate copy, with an earlier version.
        local = root/'test.dmg'
        shutil.copyfile(dmg,local)
        with u.mounted(local) as source:
            u.validate(source,version)
            u.run('/usr/bin/ditto',str(source),str(app))
        u.run('/usr/libexec/PlistBuddy','-c','Set :CFBundleShortVersionString 0.10.0',str(app/'Contents/Info.plist'))
        u.run('/usr/bin/codesign','--force','--deep','--sign','-',str(app))
        def fetch(url, limit, *, out=None, progress=None):
            if out is None:
                return sig.read_bytes()
            out.write(dmg.read_bytes())
            progress(dmg.stat().st_size)
            return digest
        info = dict(url='fixture', size=dmg.stat().st_size, sha=digest, latest=version)
        with patch.object(u,'VERSION','0.10.0'), patch.object(u,'fetch',fetch):
            stage = u.stage_update(app,info,lambda *s: print(*s,flush=True))
        code = launch(app,stage)
        print('New app launch code',code,flush=True)
        assert code==0 and (stage/'ready').exists()
        u.validate(app,version)
        assert u.bundle_info(stage/'skillX.app')['CFBundleShortVersionString']=='0.10.0'
        # Simulate an early crash using a test-only replacement executable.
        broken = stage/'skillX.app'
        (stage/'ready').unlink()
        exe = broken/'Contents/MacOS/skillX'
        exe.unlink()
        shutil.copyfile('/usr/bin/false',exe)
        exe.chmod(0o755)
        u.run('/usr/bin/codesign','--force','--deep','--sign','-',str(broken))
        code = launch(app,stage)
        print('Rollback code',code,flush=True)
        assert code==7
        u.validate(app,version)
        time.sleep(5)
        print('Signed update and rollback OK')


if __name__=='__main__':
    verify()
