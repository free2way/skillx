from pathlib import Path
from unittest.mock import Mock,patch
import io
import json
import tempfile
import unittest

from manager import Manager
import updates as u


def fixture(v='1.10.0'):
    name='skillX-'+v+'-macOS-arm64.dmg'
    assets=[dict(name=name+suffix,state='uploaded',size=100,digest='sha256:'+'a'*64,
                 browser_download_url=u.RELEASES+'/download/v'+v+'/'+name+suffix)
            for suffix in ('','.sig')]
    return dict(tag_name='v'+v,draft=False,prerelease=False,assets=assets,body='release')


class ReleasePolicy(unittest.TestCase):
    def test_numeric_versions_only(self):
        self.assertGreater(u.version('1.10.0'),u.version('1.9.9'))
        for bad in ('0.1','1.0.-1','1.2.0b','v3.1.0','1.1.0/abc','01.0.0','1.1.2-rc1',None):
            with self.assertRaises(ValueError):
                u.version(bad)
        self.assertFalse(u.release(fixture(u.VERSION))['newer'])
        self.assertFalse(u.release(fixture('0.0.1'))['newer'])

    def test_only_final(self):
        for key in ('draft','prerelease'):
            with self.assertRaises(ValueError):
                u.release(dict(fixture(),**{key:True}))

    def test_wrong_source_size_or_platform(self):
        for change in (dict(browser_download_url='https://github.com/foreign'),dict(size=-1),
                       dict(size=u.MAX_IMAGE+1),dict(state='pending')):
            data=fixture()
            data['assets'][0].update(change)
            with self.assertRaises(ValueError):
                u.release(data)
        data=fixture()
        data['assets'][0]['name']='skillX-intel.dmg'
        self.assertFalse(u.release(data)['signed'])

    def test_ambiguous_or_unsigned(self):
        for op in ('missing','duplicate','digest'):
            data=fixture()
            if op=='missing':
                data['assets'].pop()
            elif op=='duplicate':
                data['assets'].append(data['assets'][0])
            else:
                data['assets'][0].pop('digest')
            self.assertFalse(u.release(data)['signed'])

    @patch('updates.HTTPSConnection')
    def test_redirects_and_length(self, conn):
        r=conn.return_value.getresponse.return_value
        r.status=302
        for url in ('https://github.com.evil.example/x','http://github.com/asset','https://user@github.com/a'):
            r.getheader.return_value=url
            with self.assertRaises(ValueError):
                u.fetch('https://github.com/download',1024)
        r.status=200
        r.length=0
        r.read.side_effect=[b'ab',b'']
        with self.assertRaises(ValueError):
            u.fetch('https://github.com/download',4,out=io.BytesIO())
        r.length=None
        r.read.side_effect=[b'abc']
        with self.assertRaises(ValueError):
            u.fetch(u.API,2)

    def test_mismatch_rejected_before_mount(self):
        with tempfile.TemporaryDirectory() as d, patch('updates.fetch',return_value='b'*64), patch('updates.verify_signature') as verify:
            with self.assertRaisesRegex(ValueError,'SHA-256'):
                u.download(u.release(fixture()),Path(d),lambda *a:None)
            verify.assert_not_called()

    def test_location(self):
        self.assertTrue(u.install_reason(None))
        self.assertTrue(u.install_reason(Path('/Volumes/skillX/skillX.app')))
        self.assertTrue(u.install_reason(Path('/test/AppTranslocation/demo/skillX.app')))


class Lifecycle(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.m=Manager(Path(folder.name))
        self.addCleanup(self.m.db.close)
        self.restart=Mock()
        self.app=self.m.home/'skillX.app'
        self.app.mkdir()
        allow=patch('updates.install_reason',side_effect=lambda p: '' if p else 'source')
        allow.start()
        self.addCleanup(allow.stop)
        self.up=u.Updates(self.m,self.app,self.restart)
        self.raw=json.dumps(fixture()).encode()

    def wait(self,op='check',**req):
        self.up.handle(op,req)
        self.up.worker.join(4)
        self.assertFalse(self.up.worker.is_alive())
        return self.up.status()

    def test_auto_frequency_persistence_and_manual(self):
        with patch('updates.fetch',return_value=self.raw) as fetch:
            data=self.wait('auto')
            self.assertEqual(data['phase'],'available')
            self.assertNotIn('url',data)
            self.up=u.Updates(self.m,self.app,self.restart)
            self.assertEqual(self.up.handle('auto',{})['phase'],'available')
            self.assertEqual(fetch.call_count,1)
            self.up.handle('settings',dict(auto=False))
            self.up=u.Updates(self.m,self.app,self.restart)
            self.up.checked=0
            self.up.handle('auto',{})
            self.assertEqual(fetch.call_count,1)
            self.wait()
            self.assertEqual(fetch.call_count,2)
            self.assertFalse(self.up.status()['auto'])

    def test_source_manual_only(self):
        self.up=u.Updates(self.m)
        with patch('updates.fetch',return_value=self.raw) as fetch:
            self.up.handle('auto',{})
            fetch.assert_not_called()
            self.wait()
            with self.assertRaises(ValueError):
                self.up.handle('install',dict(version='1.10.0'))

    def test_offline_and_recovery(self):
        with patch('updates.fetch',side_effect=[TimeoutError(),b'bad',self.raw]):
            self.assertEqual(self.wait()['phase'],'error')
            self.assertEqual(self.wait()['phase'],'error')
            self.assertEqual(self.wait()['phase'],'available')

    def test_install_requires_matching_offer_and_refresh(self):
        with patch('updates.fetch',side_effect=[self.raw,json.dumps(fixture('1.11.0')).encode()]),patch('updates.stage_update') as stage:
            self.wait()
            with self.assertRaises(ValueError):
                self.up.handle('install',dict(version='9.9.9'))
            self.assertEqual(self.wait('install',version='1.10.0')['phase'],'error')
            stage.assert_not_called()
            self.restart.assert_not_called()

    def test_install_never_accepts_paths_from_client(self):
        with patch('updates.fetch',return_value=self.raw),patch('updates.stage_update') as stage,patch('updates.handoff') as swap:
            self.wait()
            result=self.wait('install',version='1.10.0',url='untrusted',path='/tmp/wrong')
            self.assertEqual(result['phase'],'restarting')
            self.assertEqual(stage.call_args.args[1]['url'],fixture()['assets'][0]['browser_download_url'])
            swap.assert_called_once_with(self.app,stage.return_value)
            self.restart.assert_called_once()
            with self.assertRaises(ValueError):
                self.up.handle('install',dict(version='1.10.0'))

    def test_failed_download_never_restarts(self):
        with patch('updates.fetch',return_value=self.raw),patch('updates.stage_update',side_effect=ValueError('签名错误')),patch('updates.handoff') as swap:
            self.wait()
            result=self.wait('install',version='1.10.0')
            self.assertEqual(result['error'],'签名错误')
            swap.assert_not_called()
            self.restart.assert_not_called()
