"""Download a GitHub source archive without forwarding the API credential."""
from http.client import HTTPSConnection, HTTPException
import io
import re
import ssl
import stat
from urllib.parse import urlsplit, quote
from zipfile import ZipFile,BadZipFile


def context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:
        return ssl.create_default_context()


def download(info,token):
    target='/repos/'+info['repo']+'/zipball'
    if info['branch']:
        target+='/'+quote(info['branch'],safe='')
    api=HTTPSConnection('api.github.com',context=context(),timeout=30)
    common={'User-Agent':'skillX/0.10.1'}
    try:
        headers={**common,'Accept':'application/vnd.github+json'}
        if token:
            headers['Authorization']='Bearer '+token
        api.request('GET',target,headers=headers)
        response=api.getresponse()
        if response.status in (401,403,404):
            raise ValueError('仓库或分支不可见。请检查 GitHub 令牌的仓库访问权限、Contents 读取权限及 API 限额。')
        location=urlsplit(response.getheader('Location',''))
        if response.status!=302 or location.scheme!='https' or location.netloc!='codeload.github.com':
            raise ValueError('GitHub 未返回可信的下载地址')
    finally:
        api.close()
    cdn=HTTPSConnection('codeload.github.com',context=context(),timeout=55)
    try:
        cdn.request('GET',location.path+('?'+location.query if location.query else ''),headers=common)
        res=cdn.getresponse()
        if res.status!=200:
            raise ValueError('仓库下载失败，请重试')
        limit=64*1024**2
        blob=res.read(limit+1)
        if len(blob)>limit:
            raise ValueError('仓库压缩包超过 64 MiB，请精简仓库后再试')
        return blob
    finally:
        cdn.close()


def checkout_zip(info,dest,token,*,official=False):
    from repositories import scan_files
    try:
        content=download(info,token)
        with ZipFile(io.BytesIO(content)) as z:
            rev=z.comment.decode('ascii')
            if not re.fullmatch('[a-f0-9]{40,64}',rev):
                raise ValueError('GitHub 压缩包缺少提交标识')
            if official and info['branch'] and rev!=info['branch']:
                raise ValueError('官方目录提交与所选版本不符')
            paths={}
            if len(z.infolist())>70000:
                raise ValueError('仓库文件条目过多')
            for f in z.infolist():
                _,sep,key=f.filename.partition('/')
                if not sep or f.is_dir() or stat.S_IFMT(f.external_attr>>16) not in (0,stat.S_IFREG):
                    continue
                if key in paths:
                    raise ValueError('仓库包含重复路径')
                paths[key]=(f,f.file_size,bool((f.external_attr>>16)&0o111))
            return scan_files(info,dest,rev,paths,lambda keys:{k:z.read(paths[k][0]) for k in keys},official=official)
    except (HTTPException,OSError,BadZipFile,UnicodeError,RuntimeError):
        raise ValueError('无法下载或解析 GitHub 仓库，请检查网络与访问权限') from None
