"""Public GitHub Releases only. Never accept installer URLs or paths from the UI."""
from contextlib import contextmanager
import fcntl
import hashlib
from http.client import HTTPSConnection, HTTPException
import json
import os
from pathlib import Path
import platform
import plistlib
import re
import select
import shutil
import subprocess
import tempfile
import threading
import time
from urllib.parse import urljoin, urlsplit

from github_archive import context

ROOT = Path(__file__).resolve().parent
VERSION = json.loads((ROOT/'package.json').read_text())['version']
REPO = 'free2way/skillx'
API = 'https://api.github.com/repos/'+REPO+'/releases/latest'
RELEASES = 'https://github.com/'+REPO+'/releases'
CDNS = {'github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com'}
MAX_IMAGE = 150 * 1024 * 1024
PERIOD = 24 * 3600
BUSY = {'checking', 'downloading', 'verifying', 'preparing', 'restarting'}


def version(s):
    if not isinstance(s,str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,5})(?:\.(?:0|[1-9][0-9]{0,5})){2}',s):
        raise ValueError('版本号格式不正确')
    return tuple(map(int,s.split('.')))


def fetch(url, limit, *, out=None, progress=None):
    """Use only public HTTPS, with no ambient authentication or cross-host credentials."""
    api = url == API
    deadline = time.monotonic() + (25 if api else 300)
    for _ in range(4):
        parts = urlsplit(url)
        if (parts.scheme != 'https' or parts.fragment or
                parts.netloc not in ({'api.github.com'} if api else CDNS)):
            raise ValueError('非受信任的更新地址')
        conn = HTTPSConnection(parts.netloc, context=context(), timeout=18 if api else 45)
        try:
            headers = {'User-Agent': 'skillX/'+VERSION, 'Accept': 'application/vnd.github+json' if api else 'application/octet-stream'}
            conn.request('GET', parts.path+('?'+parts.query if parts.query else ''), headers=headers)
            res = conn.getresponse()
            if not api and res.status in (301,302,303,307,308):
                url = urljoin(url,res.getheader('Location',''))
                continue
            if res.status in (403,429):
                raise ValueError('GitHub 暂时限制访问，请稍后重试')
            if res.status != 200:
                raise ValueError('GitHub 更新请求失败（HTTP %d）'%res.status)
            if res.length is not None and res.length > limit:
                raise ValueError('下载大小超出限制')
            total = 0
            digest = hashlib.sha256()
            body = bytearray()
            while True:
                if time.monotonic() > deadline:
                    raise TimeoutError()
                block = res.read(min(131072, limit-total+1))
                if not block:
                    break
                total += len(block)
                if total > limit:
                    raise ValueError('下载大小超出限制')
                if out is None:
                    body.extend(block)
                else:
                    out.write(block)
                    digest.update(block)
                if progress:
                    progress(total)
            if out is not None:
                if total != limit:
                    raise ValueError('下载文件不完整，请重试')
                return digest.hexdigest()
            return bytes(body)
        finally:
            conn.close()
    raise ValueError('下载重定向次数过多')


def release(raw):
    if not isinstance(raw,dict) or raw.get('draft') is not False or raw.get('prerelease') is not False:
        raise ValueError('未找到可用的正式版')
    tag = raw.get('tag_name')
    if not isinstance(tag,str) or not tag.startswith('v'):
        raise ValueError('GitHub 版本标签无效')
    latest = tag[1:]
    newer = version(latest) > version(VERSION)
    name = 'skillX-'+latest+'-macOS-arm64.dmg'
    url = RELEASES+'/download/'+tag+'/'+name
    notes = raw.get('body')
    data = dict(latest=latest, newer=newer, link=RELEASES+'/tag/'+tag,
                notes=notes[:4000] if isinstance(notes,str) else '', size=0, signed=False)
    if not newer:
        return data
    assets = raw.get('assets')
    if not isinstance(assets,list):
        raise ValueError('无法读取发布附件')
    for suffix,limit in [('',MAX_IMAGE),('.sig',512)]:
        found = [a for a in assets if isinstance(a,dict) and a.get('name')==name+suffix]
        if len(found)!=1:
            return data
        item = found[0]
        if (item.get('state')!='uploaded' or item.get('browser_download_url')!=url+suffix or
                type(item.get('size')) is not int or not 0 < item['size'] <= limit):
            raise ValueError('发布附件地址或大小异常')
        if not suffix:
            digest = item.get('digest')
            if not isinstance(digest,str) or not re.fullmatch('sha256:[0-9a-f]{64}',digest):
                return data
            data.update(size=item['size'], sha=digest[7:])
    data.update(signed=True, url=url)
    return data


def verify_signature(image, signature):
    result = subprocess.run(['/usr/bin/openssl','dgst','-sha256','-verify',
                             str(ROOT/'macos/update-public.pem'),'-signature',str(signature),str(image)],
                            stdin=subprocess.DEVNULL,capture_output=True,timeout=45)
    if result.returncode:
        raise ValueError('安装包发布签名无效，已中止升级')


def download(info, folder, notify):
    image = folder/'skillX.dmg'
    signature = folder/'skillX.dmg.sig'
    with image.open('xb') as file:
        digest = fetch(info['url'], info['size'], out=file, progress=lambda n: notify('downloading',n))
    notify('verifying')
    if digest != info['sha']:
        raise ValueError('安装包 SHA-256 校验失败，已中止升级')
    signature.write_bytes(fetch(info['url']+'.sig',512))
    verify_signature(image, signature)
    return image


def run(*cmd, timeout=90):
    return subprocess.run(cmd,check=True,stdin=subprocess.DEVNULL,capture_output=True,timeout=timeout)


def bundle_info(app):
    if app.is_symlink() or app.suffix!='.app':
        raise ValueError('应用路径异常')
    with (app/'Contents/Info.plist').open('rb') as file:
        info = plistlib.load(file)
    if info.get('CFBundleIdentifier')!='local.skillx.desktop' or info.get('CFBundleExecutable')!='skillX':
        raise ValueError('应用标识不匹配')
    return info


def validate(app, expected):
    info = bundle_info(app)
    if info.get('CFBundleShortVersionString')!=expected:
        raise ValueError('安装包内版本与发布版本不一致')
    minimum = tuple(map(int,info.get('LSMinimumSystemVersion','15.0').split('.')))
    if tuple(map(int,platform.mac_ver()[0].split('.'))) < minimum:
        raise ValueError('此版本需要 macOS '+info['LSMinimumSystemVersion']+' 或更高版本')
    binary = app/'Contents/MacOS/skillX'
    if binary.is_symlink() or not os.access(binary,os.X_OK):
        raise ValueError('应用主程序不可用')
    with binary.open('rb') as file:
        if file.read(8)!=bytes.fromhex('cffaedfe0c000001'):
            raise ValueError('安装包不适用于 Apple Silicon')
    run('/usr/bin/codesign','--verify','--deep','--strict',str(app))


@contextmanager
def mounted(image):
    path = image.parent/'mount'
    path.mkdir()
    run('/usr/bin/hdiutil','attach','-readonly','-nobrowse','-noautoopen','-mountpoint',str(path),str(image))
    try:
        yield path/'skillX.app'
    finally:
        run('/usr/bin/hdiutil','detach',str(path),timeout=40)


def install_reason(app):
    if not app:
        return '源码版请通过 GitHub 下载更新。'
    if app.is_relative_to('/Volumes') or 'AppTranslocation' in app.parts:
        return '请将 skillX 拖入「应用程序」，再从那里启动。'
    if not os.access(app.parent,os.W_OK) or not os.access(app,os.W_OK):
        return '当前安装目录不可写，请手动安装或移至可写的应用程序目录。'
    if platform.machine()!='arm64':
        return '自动升级仅支持 Apple Silicon。'
    return ''


def stage_update(app, info, notify):
    reason = install_reason(app)
    if reason:
        raise ValueError(reason)
    if bundle_info(app)['CFBundleShortVersionString'] != VERSION or version(info['latest']) <= version(VERSION):
        raise ValueError('当前版本已变化，请重启 skillX')
    with tempfile.TemporaryDirectory(prefix='skillX-download-') as tmp:
        image = download(info,Path(tmp),notify)
        notify('preparing')
        stage = Path(tempfile.mkdtemp(prefix='.skillX-update-',dir=app.parent))
        try:
            with mounted(image) as source:
                validate(source,info['latest'])
                target = stage/'skillX.app'
                run('/usr/bin/ditto',str(source),str(target))
                validate(target,info['latest'])
            return stage
        except BaseException:
            shutil.rmtree(stage,ignore_errors=True)
            raise


def handoff(app, stage):
    helper = app/'Contents/Helpers/skillXUpgrade'
    process = subprocess.Popen([str(helper),str(os.getpid()),str(app),str(stage)],stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,start_new_session=True,cwd='/')
    try:
        if not select.select([process.stdout],[],[],10)[0] or process.stdout.readline()!=b'READY\n':
            raise ValueError('无法启动升级助手，请改用手动安装')
        process.stdin.write(b'COMMIT\n')
        process.stdin.flush()
    finally:
        process.stdin.close()
        process.stdout.close()
    return process


class Updates:
    def __init__(self, manager, app=None, restart=None):
        self.manager = manager
        self.app = app
        self.restart = restart
        self.lock = threading.RLock()
        self.phase = 'idle'
        self.error = ''
        self.received = 0
        self.info = {}
        self.worker = None
        self.helper = None
        self.auto = manager.pref('update.auto', True) is True
        self.checked = 0
        self.attempt = 0
        cached = manager.pref('update.cache',{})
        try:
            if 0 < cached.get('checked',0) <= time.time():
                self.info = release(cached['raw'])
                self.checked = cached['checked']
                self.phase = 'available' if self.info['newer'] else 'current'
        except (AttributeError,KeyError,ValueError,TypeError):
            pass

    def status(self):
        with self.lock:
            reason = install_reason(self.app)
            if self.info.get('newer') and not self.info['signed']:
                reason = '该版本缺少签名或校验信息，请查看发布页。'
            return dict(current=VERSION, auto=self.auto, checked=self.checked, phase=self.phase,
                        received=self.received, error=self.error, reason=reason,
                        **{k:v for k,v in self.info.items() if k not in ('url','sha')})

    def notify(self, phase, received=None):
        with self.lock:
            self.phase = phase
            if received is not None:
                self.received = received

    def check(self):
        raw = json.loads(fetch(API,1024*1024))
        info = release(raw)
        now = int(time.time())
        with self.manager.lock,self.manager.db:
            self.manager.set_pref('update.cache',dict(raw=raw,checked=now))
        with self.lock:
            self.info = info
            self.checked = now
            self.phase = 'available' if info['newer'] else 'current'

    def install(self):
        with (self.manager.root/'upgrade.lock').open('a') as file:
            try:
                fcntl.flock(file,fcntl.LOCK_EX|fcntl.LOCK_NB)
            except BlockingIOError:
                raise ValueError('另一个 skillX 正在升级') from None
            # Re-read the official release; cached data is never trusted for installation.
            info = release(json.loads(fetch(API,1024*1024)))
            if not info.get('signed') or info!=self.info:
                raise ValueError('发布内容已变化，请重新检查更新')
            stage = stage_update(self.app, info, self.notify)
            try:
                self.helper = handoff(self.app,stage)
            except BaseException:
                shutil.rmtree(stage,ignore_errors=True)
                raise
            self.notify('restarting')
            self.restart()

    def perform(self, op):
        try:
            (self.install if op=='install' else self.check)()
            return
        except json.JSONDecodeError:
            message = 'GitHub 返回的数据无效，请稍后重试'
        except ValueError as exc:
            message = str(exc)
        except (HTTPException,TimeoutError,ConnectionError):
            message = '连接 GitHub 失败或超时，请重试'
        except (OSError,subprocess.SubprocessError,plistlib.InvalidFileException):
            message = '升级准备失败，请检查网络、磁盘空间和应用目录权限。' if op=='install' else '无法连接 GitHub，请检查网络后重试。'
        except Exception:
            message = '软件更新失败，请稍后重试或前往 GitHub 下载。'
        with self.lock:
            self.phase = 'error'
            self.error = message

    def handle(self, op, req):
        with self.lock:
            if op=='status':
                return self.status()
            if self.phase in BUSY:
                if op=='auto':
                    return self.status()
                raise ValueError('正在检查或升级，请稍候')
            if op=='settings':
                if type(req.get('auto')) is not bool:
                    raise ValueError('设置无效')
                with self.manager.lock,self.manager.db:
                    self.manager.set_pref('update.auto',req['auto'])
                self.auto = req['auto']
                return self.status()
            if op=='auto':
                if (not self.app or not self.auto or time.time()-self.checked < PERIOD
                        or time.time()-self.attempt < 3600):
                    return self.status()
            elif op=='install':
                if (not self.restart or self.status()['reason'] or not self.info.get('signed')
                        or req.get('version')!=self.info.get('latest') or self.phase!='available'):
                    raise ValueError('请先检查并确认可升级的版本')
            elif op!='check':
                raise ValueError('未知的更新请求')
            self.error = ''
            self.received = 0
            self.phase = 'downloading' if op=='install' else 'checking'
            self.attempt = time.time()
            self.worker = threading.Thread(target=self.perform,args=(op,),daemon=True)
            self.worker.start()
            return self.status()
