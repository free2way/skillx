"""Preview a GitHub tree without checkout; store only approved skills."""
from pathlib import Path
import hashlib
import json
import os
import re
import secrets
import subprocess
import tempfile
import time
from urllib.parse import quote, unquote
import zipfile

from catalog import NAME


def parse_repo(url,branch='',folder=''):
    match=re.fullmatch(r'(?:https://github\.com/)?([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9_.-]{1,100})(?:/tree/([^/]+)(?:/(.*))?)?',url.strip().rstrip('/'))
    if not match:
        raise ValueError('请输入 github.com 仓库链接或 owner/repo')
    owner,repo,ref,sub=match.groups()
    repo=repo.removesuffix('.git')
    branch=branch.strip() or unquote(ref or '')
    folder=folder.strip().strip('/') or unquote(sub or '')
    if not repo.strip('.') or (branch and not re.fullmatch(r'[a-zA-Z0-9_][a-zA-Z0-9_./-]{0,160}',branch)):
        raise ValueError('仓库或分支格式不正确')
    if len(folder)>300 or any(part in ('.','..','.git') for part in Path(folder).parts) or re.search(r'[\\\x00-\x1f]',folder):
        raise ValueError('目录不合法')
    return dict(repo=owner+'/'+repo,branch=branch,folder=folder)


def git(root,*args,body=None):
    env=dict(os.environ,GIT_TERMINAL_PROMPT='0',GIT_CONFIG_GLOBAL=os.devnull,GIT_CONFIG_NOSYSTEM='1',
             GIT_ALLOW_PROTOCOL='https')
    return subprocess.run(['git','-c','core.hooksPath=/dev/null','-c','credential.helper=',
                           '-c','http.followRedirects=false',*args],cwd=root,input=body,
                          env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=120,check=True).stdout


def read_tree(root,info,dest):
    rev=git(root,'rev-parse','HEAD').decode().strip()
    paths={}
    for line in git(root,'ls-tree','-rzl','HEAD').split(b'\0'):
        if not line:
            continue
        meta,raw=line.split(b'\t',1)
        mode,kind,oid,size=meta.split()
        key=raw.decode()
        if mode in (b'100644',b'100755'):
            paths[key]=(oid,int(size),mode==b'100755')
    return scan_files(info,dest,rev,paths,lambda keys:git_blobs(root,paths,keys))


def git_blobs(root,paths,keys):
    content=git(root,'cat-file','--batch',body=b''.join(paths[k][0]+b'\n' for k in keys))
    offset=0
    blobs={}
    for key in keys:
        end=content.index(b'\n',offset)
        oid,kind,size=content[offset:end].split()
        if oid!=paths[key][0] or kind!=b'blob' or int(size)!=paths[key][1]:
            raise ValueError('Git 文件校验失败')
        blobs[key]=content[end+1:end+1+int(size)]
        offset=end+2+int(size)
    return blobs


def requirements(raw,script):
    flags=['脚本'] if script else []
    for label,pattern in [('MCP',r'\bmcp\b|mcp__'),('CLI',r'\bcli\b|\bgcloud\b|\baz login\b'),
                          ('凭据',r'api[-_ ]key|access token|oauth|credentials'),
                          ('Codex 工具',r'\$CODEX_HOME|codex[_-]helpers|codex_app\.'),
                          ('Claude 工具',r'CLAUDE_PLUGIN_ROOT|CLAUDE_SKILL_DIR|claude_code\.'),
                          ('Cursor 工具',r'cursor[-_]specific|\.cursor/rules/|cursor\.commands'),
                          ('钩子',r'^hooks:')]:
        if re.search(pattern,raw,re.I|re.M):
            flags.append(label)
    return flags


def scan_files(info,dest,rev,files,read,*,official=False):
    folder=info['folder']
    paths={}
    licenses=('LICENSE','LICENSE.md','LICENSE.txt')
    for key,desc in files.items():
        if folder and key not in licenses and not key.startswith(folder+'/'):
            continue
        if re.search(r'[\\:\x00-\x1f]',key) or key.startswith('/'):
            continue
        parts=key.split('/')
        if official and info['repo']=='microsoft/skills' and key not in licenses:
            if not re.fullmatch(r'\.github/(?:plugins/[^/]+/)?skills/[^/]+/.+',key):
                continue
            parts=parts[1:]
        if any(s.lower() in ('','.git','.github','.env','node_modules','.venv','..','.') for s in parts):
            continue
        paths[key]=desc
    roots=[k[:-len('SKILL.md')] for k in paths if k.split('/')[-1]=='SKILL.md']
    if not roots:
        raise ValueError('指定目录中没有找到 SKILL.md')
    if len(roots)>600:
        raise ValueError('超过 600 个技能，请指定一个子目录')
    grouped={r:[] for r in roots}
    for key in paths:
        parent=Path(key).parent
        while True:
            prefix='' if str(parent)=='.' else parent.as_posix()+'/'
            if prefix in grouped:
                grouped[prefix].append(key)
                break
            if parent==parent.parent:
                break
            parent=parent.parent
    keys=[p for g in grouped.values() for p in g]
    extra=next((k for k in licenses if k in paths),None)
    if extra and extra not in keys:
        keys.append(extra)
    if len(keys)>10000 or sum(paths[k][1] for k in keys)>48*1024**2:
        raise ValueError('技能文件超过 48 MB 或文件过多，请缩小导入目录')
    blobs=read(keys)
    rows=[]
    with zipfile.ZipFile(dest/'preview.zip','w',zipfile.ZIP_DEFLATED) as archive:
        if extra:
            archive.writestr('_LICENSE',blobs[extra])
        for n,(prefix,files) in enumerate(grouped.items()):
            entry=prefix+'SKILL.md'
            try:
                raw=blobs[entry].decode('utf-8-sig').replace('\r\n','\n')
            except UnicodeDecodeError:
                continue
            if not raw.startswith('---\n') or '\n---\n' not in raw[4:]:
                continue
            header,body=raw[4:].split('\n---\n',1)
            name_match=re.search(r'(?m)^name:[ \t]*([^\n]+)',header)
            desc_match=re.search(r'(?m)^description:[ \t]*([^\n]*(?:\n[ \t]+[^\n]+)*)',header)
            if not name_match or not desc_match:
                continue
            name=name_match[1].strip(" \"'")
            desc=' '.join(desc_match[1].strip(" >|+-\"'\n").split())
            if not NAME.fullmatch(name) or not desc:
                continue
            has_script=False
            for path in files:
                rel=path[len(prefix):]
                executable=paths[path][2]
                has_script|=executable or rel.startswith('scripts/') or rel.endswith(('.py','.js','.sh','.command','.ps1','.exe'))
                zi=zipfile.ZipInfo(str(n)+'/'+rel)
                zi.external_attr=(0o100755 if executable else 0o100644)<<16
                archive.writestr(zi,blobs[path],compress_type=zipfile.ZIP_DEFLATED)
            row=dict(index=n,path=entry,name=name,desc=desc[:480],count=len(files),scripts=has_script)
            if official:
                row['requirements']=requirements(raw,has_script)
            rows.append(row)
    if not rows:
        raise ValueError('没有符合命名与元数据要求的技能。需要 SKILL.md、name 和 description。')
    return dict(**info,commit=rev,items=rows,skipped=len(roots)-len(rows))


def checkout(info,dest):
    import sys
    if getattr(sys,'frozen',False):
        from github_archive import checkout_zip
        return checkout_zip(info,dest,None)
    with tempfile.TemporaryDirectory() as tmp:
        flags=['--branch',info['branch']] if info['branch'] else []
        try:
            git(tmp,'clone','--quiet','--depth=1','--no-checkout','--single-branch',*flags,
                'https://github.com/'+info['repo']+'.git','source')
            return read_tree(Path(tmp)/'source',info,dest)
        except subprocess.SubprocessError as exc:
            raise ValueError('无法读取公开仓库。请检查仓库地址、分支、Git 安装与网络。') from exc


def create_archive(scan,ids,folder,plugin,*,individual=False):
    selected=[row for row in scan['items'] if row['index'] in ids]
    if not selected or len(selected)!=len(ids) or len({x['name'].casefold() for x in selected})!=len(ids):
        raise ValueError('请选择技能，同名技能只保留一个来源')
    entries=[]
    names=set()
    with zipfile.ZipFile(folder/'preview.zip') as source, zipfile.ZipFile(folder/'skills.zip','w',zipfile.ZIP_DEFLATED) as out:
        mapping={str(row['index']):row['name'] for row in selected}
        files={}
        for e in source.infolist():
            owner,_,suffix=e.filename.partition('/')
            if owner in mapping:
                key='skills/'+mapping[owner]+'/'+suffix
            elif e.filename=='_LICENSE':
                key='LICENSE'
            else:
                continue
            if key.casefold() in names:
                raise ValueError('技能包含大小写冲突的文件名')
            names.add(key.casefold())
            files[Path(key)]=e
        digest=hashlib.sha256()
        fingerprints={name:hashlib.sha256() for name in mapping.values()}
        for rel in sorted(files):
            e=files[rel]
            key=plugin+'/'+rel.as_posix()
            data=source.read(e)
            part=(key.encode()+b'\0'+hashlib.sha256(data).digest()+bytes([bool(e.external_attr>>16 & 0o111)]))
            if individual:
                targets=fingerprints.values() if key==plugin+'/LICENSE' else [fingerprints[rel.parts[1]]]
                for target in targets:
                    target.update(part)
            else:
                digest.update(part)
            z=zipfile.ZipInfo(key)
            z.external_attr=e.external_attr
            out.writestr(z,data,compress_type=zipfile.ZIP_DEFLATED)
        for row in selected:
            name=row['name']
            needs=['第三方原始技能。请先查看上游指令及依赖，安装不会自动启用其他插件。']
            if row['scripts']:
                needs.append('包含可执行文件或辅助脚本，请在调用前检查。')
            entries.append(dict(id=plugin+'/'+name,plugin=plugin,name=name,source=scan['repo'],title=name,
                                custom=True,desc=row['desc'],category='其他',version=scan['commit'][:8],
                                license='见上游仓库',components=[],needs=needs,related=[],hash=(fingerprints[name] if individual else digest).hexdigest(),
                                url='https://github.com/'+scan['repo']+'/blob/'+scan['commit']+'/'+quote(row['path'])))
    meta=dict(commit=scan['commit'],items=entries,sha256=hashlib.sha256((folder/'skills.zip').read_bytes()).hexdigest())
    (folder/'catalog.json').write_text(json.dumps(meta))


class Repositories:
    def __init__(self,m):
        self.m=m
        self.pending={}

    def preview(self,req):
        info=parse_repo(req.get('url',''),req.get('branch',''),req.get('folder',''))
        with self.m.lock:
            for key,(stamp,td,_) in list(self.pending.items()):
                if time.monotonic()-stamp>900:
                    td.cleanup()
                    del self.pending[key]
        td=tempfile.TemporaryDirectory(dir=self.m.root)
        try:
            uid=req.get('auth','')
            if uid:
                cred=self.m.vault.fetch(uid)
                if cred['kind']!='github':
                    raise ValueError('需要 GitHub 专用令牌')
                from github_archive import checkout_zip
                scan=checkout_zip(info,Path(td.name),cred['secret'])
            else:
                scan=checkout(info,Path(td.name))
            scan['auth']=uid
        except Exception:
            td.cleanup()
            raise
        key=secrets.token_hex(16)
        with self.m.lock:
            self.pending[key]=(time.monotonic(),td,scan)
        return dict(**scan,ticket=key)

    def change(self,mode,req):
        from manager import verify
        with self.m.lock,self.m.db:
            repos=self.m.pref('repos',{})
            if mode=='remove':
                plugin=req['plugin']
                if plugin not in repos:
                    raise ValueError('来源已经移除')
                del repos[plugin]
            elif mode=='import':
                pending=self.pending.pop(req.get('ticket'),None)
                if not pending:
                    raise ValueError('预览已失效，请重新读取仓库')
                stamp,td,scan=pending
                with td:
                    if time.monotonic()-stamp>900:
                        raise ValueError('预览已过期')
                    slug=scan['repo'].lower().split('/')[-1]
                    ident=json.dumps([scan['repo'].lower(),scan['branch'],scan['folder']])
                    plugin='gh-'+re.sub('[^a-z0-9-]','-',slug)[:38]+'-'+hashlib.sha256(ident.encode()).hexdigest()[:12]
                    tmp=Path(td.name)
                    create_archive(scan,req['ids'],tmp,plugin)
                    meta=verify(tmp)
                    dest=self.m.root/'sources'/(hashlib.sha256((tmp/'catalog.json').read_bytes()).hexdigest())
                    dest.parent.mkdir(exist_ok=True)
                    if not dest.exists():
                        (tmp/'preview.zip').unlink()
                        tmp.rename(dest)
                    verify(dest)
                    repos[plugin]={**{k:scan[k] for k in ('repo','branch','folder','commit','auth')},
                                   'plugin':plugin,'archive':dest.name,'paths':[x['path'] for x in scan['items'] if x['index'] in req['ids']]}
            else:
                raise ValueError('未知仓库操作')
            self.m.set_pref('repos',repos)
            self.m.load()
            return dict(plugin=plugin)
