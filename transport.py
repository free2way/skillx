"""Bounded MCP initialization checks and a credential-bound stdio adapter."""
import http.client
import json
import os
import re
import select
import signal
import ssl
import subprocess
import sys
import tempfile
import time
from urllib.parse import urlsplit

from github_archive import context
from vault import ID, headers, keychain

LIMIT=2*1024*1024
VERSIONS=('2025-11-25','2025-06-18','2025-03-26','2024-11-05')


class Failure(ValueError):
    pass


def decode(raw):
    try:
        obj=json.loads(raw)
        if isinstance(obj,dict) and obj.get('jsonrpc')=='2.0':
            return obj
    except (ValueError,RecursionError):
        pass
    raise Failure('收到的响应不是有效的 MCP 消息')


def messages(res):
    if res.getheader('Content-Type','').split(';')[0].strip().lower()!='text/event-stream':
        raw=res.read(LIMIT+1)
        if len(raw)>LIMIT:
            raise Failure('服务响应过大')
        yield decode(raw)
        return
    data=[]
    remaining=LIMIT
    while remaining>0:
        line=res.readline(remaining+1)
        if not line:
            break
        remaining-=len(line)
        line=line.rstrip(b'\r\n')
        if line.startswith(b'data:'):
            data.append(line[5:].lstrip())
        if not line and data:
            yield decode(b'\n'.join(data))
            data.clear()
    raise Failure('MCP 事件流结束或超限')


class HTTP:
    def __init__(self,url,auth,timeout=10):
        from mcp import endpoint
        self.url=urlsplit(endpoint(url))
        self.headers={'Content-Type':'application/json','Accept':'application/json, text/event-stream'}
        if auth:
            self.headers.update(headers(auth,url))
        self.timeout=timeout

    def send(self,obj,emit=None):
        u=self.url
        if u.scheme=='https':
            conn=http.client.HTTPSConnection(u.hostname,u.port,timeout=self.timeout,context=context())
        else:
            conn=http.client.HTTPConnection(u.hostname,u.port,timeout=self.timeout)
        try:
            conn.request('POST',u.path or '/',body=json.dumps(obj).encode(),headers=self.headers)
            res=conn.getresponse()
            if res.status in (401,403):
                raise Failure('认证失败或权限不足，请检查凭据和服务授权（HTTP %d）'%res.status)
            if 300<=res.status<400:
                raise Failure('服务返回重定向，为保护凭据已停止。请填写最终地址。')
            if res.status not in (200,202,204):
                raise Failure('服务拒绝请求（HTTP %d）'%res.status)
            if 'id' not in obj or 'method' not in obj:
                return
            if obj['method']=='initialize':
                session=res.getheader('Mcp-Session-Id')
                if session:
                    if not re.fullmatch(r'[!-~]{1,1024}',session):
                        raise Failure('会话标识无效')
                    self.headers['Mcp-Session-Id']=session
            for msg in messages(res):
                if msg.get('id')==obj['id'] and 'method' not in msg:
                    if obj['method']=='initialize' and 'result' in msg:
                        version=msg['result'].get('protocolVersion')
                        if version not in VERSIONS:
                            raise Failure('服务使用了不受支持的 MCP 版本')
                        self.headers['MCP-Protocol-Version']=version
                    return msg
                if emit and 'method' in msg and 'id' not in msg:
                    emit(msg)
            raise Failure('未收到对应请求的 MCP 响应')
        finally:
            conn.close()


def handshake(send):
    hello={'jsonrpc':'2.0','id':1,'method':'initialize','params':{
        'clientInfo':{'name':'skillX','version':'0.10.1'},'capabilities':{},'protocolVersion':VERSIONS[0]}}
    reply=send(hello)
    result=reply.get('result')
    if not isinstance(result,dict) or not isinstance(result.get('capabilities'),dict):
        raise Failure('MCP 服务未接受初始化')
    info=result.get('serverInfo')
    if (not isinstance(info,dict) or not isinstance(info.get('name'),str)
            or not isinstance(info.get('version'),str) or result.get('protocolVersion') not in VERSIONS):
        raise Failure('服务信息不完整或协议版本不受支持')
    send({'jsonrpc':'2.0','method':'notifications/initialized'})
    # Only return fixed protocol data, never echo untrusted server strings.
    return dict(version=result['protocolVersion'],capabilities=[k for k in ('tools','resources','prompts','logging') if k in result['capabilities']])


def local(spec):
    env={k:os.environ[k] for k in ('PATH','HOME','LANG','TMPDIR','USER') if k in os.environ}
    with tempfile.TemporaryDirectory() as tmp:
        proc=subprocess.Popen([spec['command'],*spec['args']],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,cwd=tmp,env=env,start_new_session=True,bufsize=0)
        try:
            def send(obj):
                proc.stdin.write(json.dumps(obj).encode()+b'\n')
                if 'id' not in obj:
                    return
                buf=b''
                remaining=LIMIT
                end=time.monotonic()+10
                while remaining>0:
                    delay=end-time.monotonic()
                    if delay<=0 or not select.select([proc.stdout],[],[],delay)[0]:
                        raise TimeoutError
                    chunk=os.read(proc.stdout.fileno(),65536)
                    if not chunk:
                        raise Failure('本地程序已退出，请检查命令、参数和依赖')
                    remaining-=len(chunk)
                    buf+=chunk
                    while b'\n' in buf:
                        line,buf=buf.split(b'\n',1)
                        msg=decode(line)
                        if msg.get('id')==obj['id'] and 'method' not in msg:
                            return msg
                raise Failure('服务响应过大')
            return handshake(send)
        finally:
            proc.stdin.close()
            proc.stdout.close()
            try:
                proc.wait(timeout=.4)
            except subprocess.TimeoutExpired:
                pass
            try:
                os.killpg(proc.pid,signal.SIGTERM)
                time.sleep(.08)
                os.killpg(proc.pid,signal.SIGKILL)
            except ProcessLookupError:
                pass
            proc.wait(timeout=2)


def probe(spec,auth):
    start=time.monotonic()
    try:
        result=local(spec) if 'command' in spec else handshake(HTTP(spec['url'],auth).send)
        return dict(ok=True,ms=round((time.monotonic()-start)*1000),**result)
    except Failure as exc:
        message=str(exc)
    except (TimeoutError,subprocess.TimeoutExpired):
        message='连接超时，请检查网络或程序启动时间'
    except FileNotFoundError:
        message='找不到可执行程序，请使用绝对路径'
    except ssl.SSLError:
        message='TLS 证书或握手验证失败'
    except (OSError,http.client.HTTPException,TypeError,ValueError,AttributeError):
        message='无法完成握手，请检查服务地址、网络或本地命令'
    return dict(ok=False,message=message)


def relay(uid):
    if not ID.fullmatch(uid):
        return 2
    entry=keychain('get',uid)
    remote=HTTP(entry['url'],entry,timeout=120)
    def emit(msg):
        print(json.dumps(msg),flush=True)
    for line in sys.stdin.buffer:
        req=decode(line)
        try:
            answer=remote.send(req,emit)
            if answer:
                emit(answer)
        except Exception:
            if 'id' in req:
                emit(dict(jsonrpc='2.0',id=req['id'],error=dict(code=-32000,message='skillX MCP upstream unavailable')))
    return 0
