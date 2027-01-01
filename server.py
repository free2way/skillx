"""skillX local UI. Only the loopback origin holding the page token can mutate state."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import argparse
import json
from pathlib import Path
import secrets
import subprocess
import sys
import threading
from updates import Updates
from backup import LIMIT
import webbrowser
import list_sync
from urllib.parse import urlsplit

from manager import Manager, ROOT, PROJECT
from mcp import LIBRARY


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, data, code=200, mime='application/json'):
        if not isinstance(data,bytes):
            data=json.dumps(data,ensure_ascii=False).encode('utf8')
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; connect-src 'self' https://ewzanwnliacnrdptelnc.supabase.co; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
        self.send_header('Referrer-Policy','no-referrer')
        if mime=='application/zip':
            self.send_header('Content-Disposition','attachment; filename=skillX.zip')
        self.end_headers()
        self.wfile.write(data)

    def authorized(self):
        return self.headers.get('Host')==self.server.local

    def do_GET(self):
        if not self.authorized():
            return self.reply({},403)
        route=urlsplit(self.path).path
        if route=='/':
            route='/index.html'
        types={'/index.html':'text/html; charset=utf-8','/app.js':'text/javascript','/app.css':'text/css','/mark.svg':'image/svg+xml'}
        if route not in types:
            return self.reply({},404)
        data=(ROOT/'public'/route[1:]).read_bytes()
        if route=='/index.html':
            data=data.replace(b'__TOKEN__',b'desktop' if self.server.native else b'web')
        self.reply(data,mime=types[route])

    def do_POST(self):
        if (not self.authorized() or self.headers.get('X-SkillX')!=self.server.token
                or self.headers.get('Origin')!=('http://'+self.server.local)):
            return self.reply({'error':'页面已过期，请刷新'},403)
        if self.path.startswith('/api/update/'):
            return self.dispatch()
        with self.server.activities:
            if self.server.updates.phase in ('downloading','verifying','preparing','restarting'):
                return self.reply({'error':'正在升级，请等应用重启后再操作。'},409)
            self.server.inflight+=1
        try:
            self.dispatch()
        finally:
            with self.server.activities:
                self.server.inflight-=1

    def dispatch(self):
        mgr=self.server.mgr
        try:
            size=int(self.headers.get('Content-Length','0'))
            if self.path in ('/api/backup/save','/api/backup/preview'):
                if not 0<size<=LIMIT+64:
                    raise ValueError('备份大小超限')
                data=self.rfile.read(size)
                if self.path.endswith('save'):
                    if not self.server.native or not data.startswith(b'SKILLX01'):
                        raise ValueError('无法保存备份')
                    return self.reply(self.server.native('backup-save',data))
                return self.reply(mgr.backups.preview(data))
            if not 0<size<(512000 if self.path in ('/api/skills/apply','/api/lists/apply','/api/lists/import','/api/lists/save','/api/session/pending','/api/lists/local') else 100000):
                raise ValueError('请求大小超限')
            obj=json.loads(self.rfile.read(size))
            if not isinstance(obj,dict):
                raise ValueError('无效的请求')
            if self.path.startswith('/api/update/'):
                action=self.path.removeprefix('/api/update/')
                with self.server.activities:
                    if action=='install' and (self.server.inflight or mgr.skill_updates.running):
                        raise ValueError('其他操作尚未完成，请稍后再升级')
                    result=self.server.updates.handle(action,obj)
                return self.reply(result)
            if self.path.startswith('/api/backup/'):
                op=self.path.removeprefix('/api/backup/')
                if op=='open' and self.server.native:
                    path=Path(self.server.native('backup-open',None)['path'])
                    if not path.is_file() or path.stat().st_size>LIMIT+64:
                        raise ValueError('请选择有效的备份文件')
                    data=path.read_bytes()
                    if not data.startswith(b'SKILLX01'):
                        raise ValueError('请选择 skillX 加密备份文件')
                    return self.reply(data,mime='application/octet-stream')
                project=None
                if op=='map' and not obj.get('clear') and self.server.native:
                    project=Path(self.server.native('project',None)['path'])
                result=mgr.backups.handle(op,obj,project)
                if op=='apply' and result['settings']:
                    with self.server.updates.lock,mgr.lock:
                        self.server.updates.auto=mgr.pref('update.auto',True)
                return self.reply(result,mime='application/octet-stream' if op=='export' else 'application/json')
            if self.path.startswith('/api/skills/'):
                return self.reply(mgr.skill_updates.handle(self.path.removeprefix('/api/skills/'),obj))
            scope=obj.get('scope','both')
            if self.path in ('/api/check','/api/repair'):
                return self.reply(mgr.diagnostics.handle(self.path, obj))
            if self.path.startswith('/api/official/'):
                return self.reply(mgr.official.handle(self.path.split('/')[-1],obj))
            if self.path.startswith('/api/vault/'):
                return self.reply(mgr.vault.handle(self.path.split('/')[-1],obj))
            if self.path=='/api/mcp/library':
                with mgr.lock:
                    library=mgr.src/'mcp.json' if 'mcpSha256' in mgr.data else LIBRARY
                    return self.reply(library.read_bytes())
            if self.path.startswith('/api/mcp/'):
                return self.reply(mgr.mcp.handle(self.path.split('/')[-1],obj))
            if self.path=='/api/repos/preview':
                return self.reply(mgr.repositories.preview(obj))
            if self.path in ('/api/repos/import','/api/repos/remove'):
                return self.reply(mgr.repositories.change(self.path.split('/')[-1],obj))
            if self.path=='/api/catalog':
                return self.reply(mgr.catalog(scope))
            if self.path.startswith('/api/session/') and self.server.native:
                return self.reply(mgr.vault.account_session(self.path.split('/')[-1],obj))
            if self.path.startswith('/api/lists/'):
                return self.reply(list_sync.handle(mgr,self.server.native,self.path.split('/')[-1],obj))
            if self.path in ('/api/stars','/api/queue'):
                with mgr.lock,mgr.db:
                    key='stars' if self.path=='/api/stars' else 'queue'
                    values=set(mgr.pref(key,[]))
                    if obj['id'] not in mgr.byid and (obj['star'] or obj['id'] not in values):
                        raise ValueError('技能不存在')
                    (values.add if obj['star'] else values.discard)(obj['id'])
                    mgr.set_pref(key,sorted(values))
                    return self.reply(sorted(values))
            if self.path=='/api/apply':
                with mgr.lock:
                    if scope in PROJECT and str(mgr.project)!=obj.get('project'):
                        raise ValueError('目标项目已更改，请重新确认')
                    return self.reply(mgr.apply(scope,obj['action'],obj['ids'],obj['commit']))
            if self.path=='/api/github' and self.server.native:
                link=urlsplit(obj['url'])
                if link.scheme!='https' or link.netloc!='github.com':
                    raise ValueError('仅允许打开 GitHub 链接')
                return self.reply(self.server.native('github',obj['url']))
            if self.path=='/api/save' and self.server.native:
                return self.reply(self.server.native('save',mgr.download(obj['ids'])))
            if self.path=='/api/download':
                return self.reply(mgr.download(obj['ids']),mime='application/zip')
            if self.path=='/api/sync':
                return self.reply(mgr.sync())
            if self.path=='/api/project':
                if self.server.native:
                    project=Path(self.server.native('project',None)['path']).resolve()
                elif sys.platform!='darwin':
                    raise ValueError('请用 python3 server.py --project 项目路径 指定文件夹')
                else:
                    res=subprocess.run(['osascript','-e','POSIX path of (choose folder with prompt "选择 skillX 的项目安装目录")'],text=True,capture_output=True,timeout=120)
                    if res.returncode:
                        raise ValueError('未选择目录。也可使用 --project 参数指定项目。')
                    project=Path(res.stdout.strip()).resolve()
                if not project.is_dir() or project==mgr.home or project.parent==project:
                    raise ValueError('请选择具体的项目目录')
                with mgr.lock:
                    mgr.project=project
                return self.reply({'project':str(project)})
            return self.reply({},404)
        except subprocess.SubprocessError:
            self.reply({'error':'操作失败或超时，请检查 Git 与网络连接，或使用本地目录。'},400)
        except (OSError,ValueError,TypeError,KeyError) as error:
            self.reply({'error':str(error)},400)
        except Exception:
            import traceback
            traceback.print_exc()
            self.reply({'error':'本地操作失败，请查看启动终端的记录。'},500)


def service(mgr,port,*,bundle=None,restart=None):
    server=ThreadingHTTPServer(('127.0.0.1',port),Handler)
    server.native=None
    server.activities=threading.Lock()
    server.inflight=0
    server.updates=Updates(mgr,bundle,restart)
    server.token=secrets.token_hex(32)
    server.local='127.0.0.1:'+str(server.server_port)
    server.mgr=mgr
    return server


if __name__=='__main__':
    p=argparse.ArgumentParser(description='skillX 本地技能管理器')
    p.add_argument('--port',type=int,default=47821)
    p.add_argument('--project',type=Path)
    p.add_argument('--open',action='store_true')
    p.add_argument('--session-only',action='store_true')
    args=p.parse_args()
    if args.project and not args.project.is_dir():
        p.error('项目目录不存在')
    try:
        running=service(Manager(project=args.project),args.port)
        if args.session_only:
            running.mgr.vault.persistent=False
    except OSError as exc:
        import errno
        if exc.errno!=errno.EADDRINUSE:
            raise
        p.error('本地端口已占用，可通过 --port 47822 选择其他端口')
    with running as server:
        url='http://'+server.local+'/#'+server.token
        print('skillX  '+url,flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
