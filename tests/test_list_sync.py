import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from list_sync import document, handle, PUBLIC
from manager import Manager

FIX='cursor-team-kit/fix-ci'
OTHER='official-openai/playwright'
SECRET='gh-private-id/personal'


def doc(items):
    return {'format':'skillx-lists/1','changes':items}


class Lists(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root=Path(temp.name).resolve()
        self.cloud=self.root/'cloud'
        self.cloud.mkdir()
        self.m=Manager(self.root/'one')
        self.addCleanup(self.m.db.close)
        self.panel=lambda *_:{'path':str(self.cloud)}
        handle(self.m,self.panel,'choose',{})

    def test_public_only_and_disconnect(self):
        self.assertEqual(len(PUBLIC),683)
        self.m.set_pref('stars',[SECRET])
        self.m.set_pref('queue',[SECRET])
        state=handle(self.m,self.panel,'read',{})
        state.update(before={'likes':[SECRET],'list':[SECRET]},doc=doc({'f:'+FIX:1,'q:'+OTHER:1}))
        result=handle(self.m,self.panel,'apply',state)
        self.assertEqual(set(result['likes']),{FIX,SECRET})
        self.assertEqual(set(result['list']),{OTHER,SECRET})
        file,=self.cloud.glob('*.json')
        self.assertNotIn(SECRET,file.read_text())
        self.assertEqual(json.loads(file.read_text()),state['doc'])
        self.assertRaises(ValueError,handle,self.m,self.panel,'apply',state)
        other=Manager(self.root/'two')
        self.addCleanup(other.db.close)
        handle(other,self.panel,'choose',{})
        self.assertEqual(handle(other,self.panel,'read',{})['files'],[state['doc']])
        handle(self.m,self.panel,'disconnect',{})
        self.assertTrue(file.exists())
        self.assertRaises(ValueError,handle,self.m,self.panel,'read',{})

    def test_refuse_unknown_files_and_symlinks(self):
        for key,n in [('q:'+SECRET,1),('f:'+FIX,0),('f:'+FIX,True),('f:'+FIX,1.5),('q:'+FIX,2**40)]:
            self.assertRaises(ValueError,document,doc({key:n}))
        file=self.cloud/('skillx-'+'a'*32+'.json')
        target=self.root/'other'
        target.write_text(json.dumps(doc({})))
        file.symlink_to(target)
        self.assertRaises(ValueError,handle,self.m,self.panel,'read',{})
        self.assertRaises(ValueError,handle,self.m,None,'choose',{'folder':str(self.root)})
        file.unlink()
        file.write_text('broken')
        self.assertRaises(ValueError,handle,self.m,self.panel,'read',{})

    def test_session_storage(self):
        with patch.object(self.m.vault,'persistent',True),patch('vault.keychain') as key:
            action=self.m.vault.account_session
            self.assertIsNone(action('get',{})['value'])
            action('set',dict(value='test-auth-secret'))
            key.return_value={'secret':'test-auth-secret'}
            self.assertEqual(action('get',{})['value'],'test-auth-secret')
            self.assertNotIn('test-auth-secret',''.join(self.m.db.iterdump()))
            self.assertFalse(self.m.vault.items())
            action('clear',{})
            self.assertIsNone(action('get',{})['value'])
