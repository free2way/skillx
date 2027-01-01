"""Manage only records explicitly registered by skillX. Test only on explicit request."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import time
import tomllib
from urllib.parse import urlsplit

from catalog import ROOT

FILES = {
    'cursor': ('.cursor/mcp.json', '.cursor/mcp.json'),
    'claude': ('.claude.json', '.mcp.json'),
    'agy': ('.gemini/config/mcp_config.json', '.agents/mcp_config.json'),
    'codex': ('.codex/config.toml', '.codex/config.toml'),
}
VALID = re.compile(r'[a-zA-Z0-9_-]{1,80}')
LIBRARY = ROOT/'data/mcp.json'


def endpoint(value):
    u=urlsplit(value)
    if (not u.hostname or u.username is not None or u.password is not None
            or u.query or u.fragment or re.search(r'[\s\x00-\x1f\\{}<>]',value)
            or len(value)>1024 or u.port==0 or not value.isascii()
            or not (u.scheme=='https' or (u.scheme=='http' and u.hostname in ('localhost','127.0.0.1','::1')))):
        raise ValueError('请使用不含凭据或查询参数的 HTTPS 地址。本机可使用 HTTP。')
    return value


def presets(src,dest,commit):
    result=[]
    for path in sorted(src.glob('third_party/*/mcp.json')):
        meta=path.parent/'.cursor-plugin/plugin.json'
        if any(f.is_symlink() for f in (src/'third_party',path.parent,path,meta.parent,meta)):
            raise ValueError('MCP 目录含有链接')
        if not meta.is_file() or not re.fullmatch(r'[a-zA-Z0-9_-]+',path.parent.name):
            continue
        manifest=json.loads(meta.read_text())
        for key,record in json.loads(path.read_text()).get('mcpServers',{}).items():
            if record.get('type') not in (None,'http','streamable-http') or not VALID.fullmatch(key):
                continue
            try:
                url=endpoint(record.get('url',''))
            except ValueError:
                continue
            result.append(dict(name=key,title=manifest.get('displayName',key),url=url,
                               commit=commit,source=path.parent.name,extra='auth' in record or 'headers' in record))
    if not result:
        raise ValueError('上游未包含可用的 MCP 目录')
    dest.write_text(json.dumps(result,ensure_ascii=False,indent=1))



def build_spec(host,spec):
    if spec.get('transport')=='http':
        url=endpoint(spec['url'].strip())
        if host=='agy':
            return dict(serverUrl=url)
        if host=='codex':
            return dict(url=url)
        return dict(type='http',url=url)
    if spec.get('transport')!='stdio':
        raise ValueError('只支持 HTTP 和 stdio')
    command=spec['command'].strip()
    args=spec['args']
    if (not command or len(command)>512 or (' ' in command and not command.startswith('/'))
            or not isinstance(args,list) or len(args)>64 or any(not isinstance(a,str)
            or len(a)>2048 or re.search(r'[\x00-\x1f]',a) for a in [command,*args])):
        raise ValueError('请将可执行程序与参数分开填写，每个参数独占一行')
    if re.search(r'(?i)bearer\s|--?(token|password|api[-_]key|secret|authorization)\b|://[^/]+@', ' '.join(args)):
        raise ValueError('请勿在参数中传递密钥。在客户端单独设置认证信息。')
    return dict(command=command,args=args,**({'type':'stdio'} if host=='claude' else {}))


def unique(pairs):
    result=dict(pairs)
    if len(result)!=len(pairs):
        raise ValueError('配置含重复键，请先在客户端修正。')
    return result


def parse(raw,host):
    try:
        text=raw.decode('utf8')
        obj=tomllib.loads(text) if host=='codex' else json.loads(text.strip() or '{}',object_pairs_hook=unique)
        group='mcp_servers' if host=='codex' else 'mcpServers'
        if not isinstance(obj,dict) or not isinstance(obj.get(group,{}),dict):
            raise ValueError
        return obj,obj.setdefault(group,{})
    except (ValueError,UnicodeError):
        raise ValueError('无法无损解析该配置，未写入。请检查 TOML 或标准 JSON 语法。') from None


def toml_block(name,spec):
    lines=['# skillX begin '+name,'[mcp_servers.'+name+']']
    lines.extend(k+' = '+json.dumps(v,ensure_ascii=False) for k,v in spec.items())
    return '\n'.join(lines+['# skillX end '+name,''])


def encode(raw,host,name,old,new):
    obj,services=parse(raw,host)
    if old is not None:
        if services.get(name)!=old:
            raise ValueError('客户端已修改此服务，无法覆盖')
        del services[name]
    if new is not None:
        if name in services:
            raise ValueError('服务名称已存在')
        services[name]=new
    if host=='codex':
        text=raw.decode()
        if old is not None:
            block=toml_block(name,old)
            if text.count(block)!=1:
                raise ValueError('配置块已变化，无法安全修改')
            text=text.replace(block,'')
        if new is not None:
            text+=('' if not text or text.endswith('\n') else '\n')+toml_block(name,new)
        contents=text.encode()
    else:
        contents=(json.dumps(obj,ensure_ascii=False,indent=2,allow_nan=False)+'\n').encode()
    if parse(contents,host)[0]!=obj:
        raise ValueError('配置校验失败，未写入')
    return contents


def atomic(path,contents,expected):
    path.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=path.parent) as td:
        tmp=Path(td)/'new'
        tmp.write_bytes(contents)
        tmp.chmod(0o600)
        if path.is_symlink() or (path.read_bytes() if path.exists() else None)!=expected:
            raise ValueError('配置已变动，请重新预览')
        os.replace(tmp,path)


class MCP:
    def __init__(self,manager):
        self.m=manager
        self.pending={}

    def file(self,host,project):
        from manager import safe_dir
        if host not in FILES:
            raise ValueError('未知平台')
        base=self.m.home
        if project:
            self.m.target('project')
            base=self.m.project
            if str(base)!=project:
                raise ValueError('项目位置已变化')
        return safe_dir(base,FILES[host][int(bool(project))])

    def read(self,host,project):
        path=self.file(host,project)
        raw=path.read_bytes() if path.exists() else None
        _,servers=parse(raw or b'',host)
        key='mcp:'+str(path)
        return path,raw,servers,key,self.m.pref(key,{})

    def listing(self,host,project):
        path,_,servers,_,saved=self.read(host,project)
        out=[]
        for name in sorted(servers.keys() | saved.keys()):
            entry=saved.get(name)
            cfg=servers.get(name)
            if not entry:
                out.append(dict(name=name,status='external',transport='stdio' if isinstance(cfg,dict) and 'command' in cfg else 'remote'))
                continue
            active=entry['active']
            status=('active' if active else 'paused')
            if (active and cfg!=entry['spec']) or (not active and name in servers):
                status='changed'
            c=entry.get('direct',entry['spec'])
            out.append(dict(name=name,status=status,needsAuth=entry.get('needsAuth',False),auth=entry.get('auth',''),transport='stdio' if 'command' in c else 'http',
                            url=c.get('url',c.get('serverUrl','')),command=c.get('command',''),args=c.get('args',[])))
        return dict(path=str(path),displayPath=str(path) if project else "~/"+FILES[host][0],items=out)

    def plan(self,req):
        host=req['host']
        name=req['name']
        action=req['action']
        if not VALID.fullmatch(name) or action not in ('add','edit','pause','resume','delete'):
            raise ValueError('名称只能使用英文字母、数字、短横线、下划线，最多 80 个字符')
        path,raw,servers,key,saved=self.read(host,req.get('project'))
        record=saved.get(name)
        if action=='add' and (record or name in servers):
            raise ValueError('已有同名服务，请换一个名称')
        if action!='add' and not record:
            raise ValueError('只能管理 skillX 新增的服务')
        if record and record.get('needsAuth') and action=='resume':
            raise ValueError('请先编辑此服务并重新绑定凭据')
        if record and not record['active'] and name in servers:
            raise ValueError('当前入口已由其他服务占用')
        old=record['spec'] if record and record['active'] else None
        if action in ('add','edit'):
            direct=spec=build_spec(host,req)
            uid=req.get('auth','') if req['transport']=='http' else ''
            if uid:
                from vault import bridge_command
                if not self.m.vault.persistent:
                    raise ValueError('临时凭据仅供测试。请使用桌面版保存到钥匙串后再关联客户端。')
                meta=self.m.vault.items().get(uid)
                if not meta or meta['kind']=='github' or meta['url']!=req['url'].strip():
                    raise ValueError('请选择与该地址绑定的 MCP 凭据')
                program,args=bridge_command(uid)
                spec=build_spec(host,dict(transport='stdio',command=program,args=args))
        else:
            spec=record['spec']
            uid=record.get('auth','')
            direct=record.get('direct',spec)
        active=action in ('add','resume') or (action=='edit' and record['active'])
        new=spec if active else None
        output=encode(raw or b'',host,name,old,new) if old!=new else raw
        if old is not None and servers.get(name)!=old:
            raise ValueError('配置与记录不一致，已保护手动修改')
        if action=='delete':
            del saved[name]
        else:
            saved[name]=dict(spec=spec,active=active)
            if uid:
                saved[name].update(auth=uid,direct=direct)
        stamp=hashlib.sha256(repr((path,raw,saved)).encode()).hexdigest()
        preview=toml_block(name,spec) if host=='codex' else json.dumps({'mcpServers':{name:spec}},ensure_ascii=False,indent=2)
        return path,raw,key,saved,output,stamp,dict(path=str(path),preview=preview,active=active)

    def handle(self,mode,req):
        if mode=='test':
            from transport import probe
            spec=build_spec('codex',req)
            uid=req.get('auth') if req.get('transport')=='http' else None
            if 'command' in spec and req.get('confirmLocal') is not True:
                raise ValueError('请先确认启动此本地程序')
            auth=self.m.vault.fetch(uid) if uid else None
            if auth:
                from vault import headers
                headers(auth,spec['url'])
            return probe(spec,auth)
        with self.m.lock:
            if mode=='list':
                return self.listing(req['host'],req.get('project'))
            if mode=='preview':
                *_,stamp,result=self.plan(req)
                ticket=secrets.token_hex(18)
                now=time.monotonic()
                self.pending={k:v for k,v in self.pending.items() if now-v[0]<300}
                self.pending[ticket]=(now,req,stamp)
                return dict(**result,ticket=ticket)
            if mode!='apply':
                raise ValueError('未知操作')
            entry=self.pending.pop(req.get('ticket'),None)
            if not entry or time.monotonic()-entry[0]>300:
                raise ValueError('预览已过期，请重试')
            _,req,stamp=entry
            with (self.m.root/'mcp.lock').open('a') as lock:
                fcntl.flock(lock,fcntl.LOCK_EX)
                path,raw,key,saved,output,current,_=self.plan(req)
                if current!=stamp:
                    raise ValueError('配置发生变化，请重新预览')
                changed=output!=raw
                if changed and raw is not None:
                    backups=self.m.root/'backups'
                    backups.mkdir(mode=0o700,exist_ok=True)
                    backup=backups/(str(time.time_ns())+'-'+req['host']+'.bak')
                    atomic(backup,raw,None)
                if changed:
                    atomic(path,output,raw)
                try:
                    with self.m.db:
                        self.m.set_pref(key,saved)
                        self.m.db.execute('INSERT INTO events(created,scope,action,items) VALUES(?,?,?,?)',
                            (int(time.time()),str(path),'mcp-'+req['action'],req['name']))
                except BaseException:
                    if changed:
                        if raw is not None:
                            atomic(path,raw,output)
                        elif path.read_bytes()==output:
                            path.unlink()
                    raise
            return {'ok':True}
