"""Local list persistence and user-selected cloud folder access for the Mac app."""
import json
import os
from pathlib import Path
import re
import secrets
import stat
import tempfile

from catalog import ROOT

LIMIT = 256 * 1024
FILE = re.compile(r'skillx-[a-f0-9]{32}\.json')
PUBLIC = {row['id'] for row in json.loads((ROOT/'data/catalog.json').read_text())['items']}
for vendor, bundle in json.loads((ROOT/'data/official-index.json').read_text()).items():
    PUBLIC.update('official-'+vendor+'/'+row['name'] for row in bundle['items'])


def document(value):
    if not isinstance(value, dict) or value.keys() != {'format','changes'} or value['format'] != 'skillx-lists/1':
        raise ValueError('不是 skillX 清单文件')
    changes = value['changes']
    if not isinstance(changes, dict) or any(
        key[:2] not in ('f:', 'q:') or key[2:] not in PUBLIC or
        type(n) is not int or not 0 < abs(n) <= 2**31-1
        for key,n in changes.items()
    ):
        raise ValueError('清单含未知技能或格式有误，请检查版本')
    return value


def read_file(path):
    if path.is_symlink() or not path.is_file():
        raise ValueError('请选择普通清单文件')
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK), 'rb') as f:
        if not stat.S_ISREG(os.fstat(f.fileno()).st_mode):
            raise ValueError('无效的清单文件')
        data = f.read(LIMIT+1)
    if len(data) > LIMIT:
        raise ValueError('清单超过大小限制')
    return document(json.loads(data))


def folder(cfg):
    path = Path(cfg['folder'])
    if not path.is_dir() or path.resolve() != path:
        raise ValueError('同步文件夹不可用，请检查云盘或重新连接')
    return path


def replicas(cfg):
    docs = []
    for path in folder(cfg).iterdir():
        if FILE.fullmatch(path.name):
            if len(docs) >= 32:
                raise ValueError('同步文件超过 32 份，请检查同步目录')
            docs.append(read_file(path))
    return docs


def write(cfg, doc):
    root = folder(cfg)
    dest = root/('skillx-'+cfg['id']+'.json')
    if dest.is_symlink():
        raise ValueError('同步文件不能是符号链接')
    if dest.exists() and read_file(dest) == doc:
        return
    with tempfile.NamedTemporaryFile(dir=root, delete=False) as f:
        tmp = Path(f.name)
    try:
        tmp.write_text(json.dumps(doc, separators=(',',':')))
        tmp.replace(dest)
    finally:
        tmp.unlink(missing_ok=True)


def handle(m, native, op, obj):
    if op == 'choose':
        if not native:
            raise ValueError('请在桌面应用中选择目录')
        path = Path(native('sync-folder',None)['path']).resolve()
        if path in (m.home,Path('/')) or not path.is_dir():
            raise ValueError('请选择专用文件夹')
        new = dict(folder=str(path), id=secrets.token_hex(16))
        if len(replicas(new)) >= 32:
            raise ValueError('同步文件夹已满')
    if op == 'open' and native:
        return read_file(Path(native('lists-open',None)['path']))
    if op == 'save' and native:
        raw = json.dumps(document(obj['doc'])).encode()
        native('lists-save',raw)
        return {}
    with m.lock, m.db:
        cfg = m.pref('listSync')
        if op == 'choose':
            if not cfg or cfg['folder'] != new['folder']:
                cfg = new
                m.set_pref('listSync',cfg)
        elif op == 'disconnect':
            m.set_pref('listSync',None)
            return {}
        elif op == 'read' and cfg:
            return dict(files=replicas(cfg),base=cfg.get('base'),id=cfg['id'])
        elif op == 'local' and not native:
            for kind,pref in [('likes','stars'),('list','queue')]:
                values = m.pref(pref,[])
                if values != obj['before'][kind]:
                    raise ValueError('清单已变化，请刷新')
                items = set(obj['next'][kind])
                if not items <= PUBLIC | set(values):
                    raise ValueError('清单含未知技能')
                m.set_pref(pref, obj['next'][kind])
            return {}
        elif op in ('apply','import'):
            doc = document(obj['doc'])
            current = dict(likes=m.pref('stars',[]),list=m.pref('queue',[]))
            if op == 'apply':
                if (not cfg or obj['id'] != cfg['id'] or obj['before'] != current
                        or obj['base'] != cfg.get('base')):
                    raise ValueError('清单已变化，请重试')
                write(cfg,doc)
                cfg['base'] = doc
                m.set_pref('listSync',cfg)
            for kind,pref,prefix in [('likes','stars','f:'),('list','queue','q:')]:
                values = set(current[kind])
                if op == 'apply':
                    values -= PUBLIC
                values.update(key[2:] for key,n in doc['changes'].items() if key.startswith(prefix) and n > 0)
                current[kind] = sorted(values)
                m.set_pref(pref,current[kind])
            return current
        elif op != 'status':
            raise ValueError('请先连接同步文件夹')
        return dict(name=Path(cfg['folder']).name if cfg else '')
