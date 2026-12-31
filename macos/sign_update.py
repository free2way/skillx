"""Maintainer-only: create a Keychain signing identity once, then sign release DMGs."""
from pathlib import Path
import argparse
import subprocess
import tempfile

import Security as S
from Foundation import NSData

PUBLIC = Path(__file__).with_name('update-public.pem')
QUERY = {S.kSecClass: S.kSecClassGenericPassword,
         S.kSecAttrService: 'local.skillx.release-signing.v1',
         S.kSecAttrAccount: 'free2way/skillx'}


def openssl(*args, data=None):
    return subprocess.run(['/usr/bin/openssl', *args], input=data, capture_output=True,
                          check=True, timeout=60).stdout


def key(initialize):
    status, stored = S.SecItemCopyMatching({**QUERY, S.kSecReturnData: True,
                                            S.kSecMatchLimit: S.kSecMatchLimitOne}, None)
    if status == S.errSecItemNotFound and initialize and not PUBLIC.exists():
        secret = openssl('ecparam', '-name', 'prime256v1', '-genkey', '-noout')
        status, _ = S.SecItemAdd({**QUERY, S.kSecAttrLabel: 'skillX Release Signing v1',
                                  S.kSecValueData: NSData.dataWithBytes_length_(secret, len(secret))}, None)
        if status:
            raise SystemExit('Could not create the release signing identity in Keychain')
    elif status == 0:
        secret = bytes(stored)
    else:
        raise SystemExit('Release key unavailable. Use the original signing Mac and unlock Keychain.')
    pub = openssl('ec', '-pubout', data=secret)
    if initialize and not PUBLIC.exists():
        with PUBLIC.open('xb') as f:
            f.write(pub)
    if not PUBLIC.exists() or PUBLIC.read_bytes() != pub:
        raise SystemExit('Release key does not match the pinned public key')
    return secret


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--init', action='store_true')
    parser.add_argument('dmg', nargs='?', type=Path)
    args = parser.parse_args()
    if bool(args.dmg) == args.init:
        parser.error('use --init or supply a release DMG')
    private = key(args.init)
    if args.init:
        print('Public verification key ready:', PUBLIC.name)
        return
    image = args.dmg.resolve(strict=True)
    if image.suffix != '.dmg':
        parser.error('expected a DMG')
    sig = image.with_suffix('.dmg.sig')
    with tempfile.TemporaryDirectory(dir=image.parent) as folder:
        temp = Path(folder)/'signature'
        openssl('dgst', '-sha256', '-sign', '/dev/stdin', '-out', str(temp), str(image), data=private)
        openssl('dgst', '-sha256', '-verify', str(PUBLIC), '-signature', str(temp), str(image))
        temp.replace(sig)
    print('Verified:', sig.name)


if __name__ == '__main__':
    main()
