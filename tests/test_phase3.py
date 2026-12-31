from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch,MagicMock
import io
import json
import sys
import tempfile
import threading
import unittest
import zipfile

from github_archive import download
from manager import Manager
from transport import relay,probe
from vault import headers


class Integration(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home=Path(tmp.name)
        self.m=Manager(self.home)
        self.addCleanup(self.m.db.close)
        self.v=self.m.vault
        self.v.persistent=False
        self.url='https://example.com/mcp'
        self.cfg=dict(kind='bearer',label='demo',url=self.url,secret='example-test-secret')

    def test_session_rotation_and_binding(self):
        item=self.v.handle('add',self.cfg)
        self.assertNotIn(self.cfg['secret'],json.dumps(self.v.handle('list',{})))
        self.v.handle('rotate',dict(**item,secret='new-token'))
        saved=self.v.fetch(item['id'])
        self.assertEqual(headers(saved,self.url),{'Authorization':'Bearer new-token'})
        with self.assertRaises(ValueError):
            headers(saved,self.url+'/different')
        self.v.handle('delete',item)
        with self.assertRaises(ValueError):
            self.v.fetch(item['id'])
        self.assertNotIn(b'new-token',(self.m.root/'store.sqlite').read_bytes())

    def test_header_validation(self):
        cfg=dict(self.cfg,kind='api')
        for header in ['Host','Content-Length','X-Key\r\nBad','Proxy-Authorization']:
            with self.assertRaises(ValueError):
                self.v.handle('add',dict(cfg,header=header))
        uid=self.v.handle('add',dict(cfg,header='X-API-Key'))['id']
        self.assertEqual(headers(self.v.fetch(uid),self.url),{'X-API-Key':cfg['secret']})
        with self.assertRaises(ValueError):
            self.m.mcp.handle('test',dict(transport='http',url='https://other.example/mcp',auth=uid))

    def test_persistent_binding_and_delete(self):
        self.v.persistent=True
        with patch('vault.keychain'):
            item=self.v.handle('add',self.cfg)
            for host in ['codex','agy','cursor','claude']:
                req=dict(host=host,auth=item['id'],name='fixture',url=self.url,action='add',transport='http')
                preview=self.m.mcp.handle('preview',req)
                self.assertNotIn(self.cfg['secret'],str(preview))
                self.assertIn('--mcp-bridge',preview['preview'])
                self.m.mcp.handle('apply',preview)
                with self.assertRaises(ValueError):
                    self.v.handle('delete',item)
                row=self.m.mcp.listing(host,None)['items'][0]
                self.assertEqual(row['url'],self.url)
                self.assertEqual(row['auth'],item['id'])
                self.m.mcp.handle('apply',self.m.mcp.handle('preview',dict(req,action='delete')))
            self.v.handle('delete',item)
        for f in self.home.rglob('*'):
            if f.is_file():
                self.assertNotIn(self.cfg['secret'].encode(),f.read_bytes())

    def test_private_repository(self):
        item=self.v.handle('add',dict(self.cfg,kind='github'))
        buf=io.BytesIO()
        with zipfile.ZipFile(buf,'w') as z:
            z.comment=b'a'*40
            z.writestr('owner-sample-abc/skills/test/SKILL.md','---\nname: test\ndescription: demo\n---\nContent')
            z.writestr('owner-sample-abc/skills/test/../bad','skip')
            z.writestr('owner-sample-abc/skills/test/.env','skip')
        first,last=MagicMock(),MagicMock()
        first.getresponse.return_value.status=302
        first.getresponse.return_value.getheader.return_value='https://codeload.github.com/owner/sample/zip/main?token=example'
        last.getresponse.return_value.status=200
        last.getresponse.return_value.read.return_value=buf.getvalue()
        with patch('github_archive.HTTPSConnection',side_effect=[first,last]):
            scan=self.m.repositories.preview(dict(url='owner/sample',folder='skills',auth=item['id']))
        self.assertEqual(first.request.call_args.kwargs['headers']['Authorization'],'Bearer '+self.cfg['secret'])
        self.assertNotIn('Authorization',last.request.call_args.kwargs['headers'])
        self.assertNotIn(self.cfg['secret'],str(scan))
        self.assertEqual(scan['items'][0]['count'],1)
        plugin=self.m.repositories.change('import',dict(ids=[0],ticket=scan['ticket']))['plugin']
        self.assertEqual(self.m.repos[plugin]['auth'],item['id'])
        with zipfile.ZipFile(io.BytesIO(self.m.download([plugin+'/test']))) as z:
            self.assertNotIn(item['id'].encode(),z.read('skillx.json'))
        self.assertNotIn(self.cfg['secret'],json.dumps(self.m.catalog('cursor')))

    def test_reject_untrusted_redirect(self):
        mock=MagicMock()
        with patch('github_archive.HTTPSConnection',return_value=mock) as connect:
            mock.getresponse.return_value.status=302
            mock.getresponse.return_value.getheader.return_value='https://codeload.github.com.evil.invalid/xyz'
            with self.assertRaises(ValueError):
                download(dict(repo='owner/name',branch='main'),'dummy')
            self.assertEqual(connect.call_count,1)

    def test_http_handshake(self):
        calls=[]
        class Handler(BaseHTTPRequestHandler):
            def log_message(self,*args): pass
            def do_POST(self):
                obj=json.loads(self.rfile.read(int(self.headers['Content-Length'])))
                calls.append((obj['method'],self.headers.get('Mcp-Session-Id')))
                if self.path in ('/401','/307'):
                    self.send_response(int(self.path[1:]))
                    self.send_header('Location','http://localhost/')
                    self.end_headers()
                    return
                if obj['method']!='initialize':
                    self.send_response(202)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header('Mcp-Session-Id','fixture')
                self.send_header('Content-Type','text/event-stream')
                self.end_headers()
                result=dict(serverInfo=dict(name='secret-test',version='1'),capabilities=dict(tools={}),protocolVersion='2025-06-18')
                self.wfile.write(b'data: '+json.dumps(dict(jsonrpc='2.0',id=1,result=result)).encode()+b'\n\n')
        with ThreadingHTTPServer(('127.0.0.1',0),Handler) as srv:
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            try:
                def test(path):
                    return probe(dict(url='http://127.0.0.1:%d/%s'%(srv.server_port,path)),None)
                result=test('mcp')
                self.assertTrue(result['ok'])
                self.assertNotIn('secret-test',str(result))
                self.assertEqual(calls,[('initialize',None),('notifications/initialized','fixture')])
                self.assertIn('401',test('401')['message'])
                self.assertIn('重定向',test('307')['message'])
                self.assertEqual(len(calls),4)
            finally:
                srv.shutdown()

    def test_local_consent_and_handshake(self):
        code='import json; msg=json.loads(input()); print(json.dumps(dict(jsonrpc="2.0",id=msg["id"],result=dict(serverInfo=dict(name="fixture",version="1"),protocolVersion="2025-11-25",capabilities={}))),flush=True); input()'
        req=dict(transport='stdio',command=sys.executable,args=['-c',code])
        with self.assertRaises(ValueError):
            self.m.mcp.handle('test',req)
        self.assertTrue(self.m.mcp.handle('test',dict(req,confirmLocal=True))['ok'])

    def test_bridge(self):
        fake=MagicMock()
        fake.buffer=io.BytesIO(b'{"jsonrpc":"2.0","id":5,"method":"tools/list"}\n')
        output=io.StringIO()
        with patch('transport.keychain',return_value=self.cfg),patch('transport.HTTP') as http,patch('sys.stdin',fake),patch('sys.stdout',output):
            http.return_value.send.return_value=dict(jsonrpc='2.0',id=5,result=dict(tools=[]))
            relay('a'*32)
            http.assert_called_once_with(self.url,self.cfg,timeout=120)
        self.assertEqual(json.loads(output.getvalue())['id'],5)
