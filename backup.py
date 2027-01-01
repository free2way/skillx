"""Portable skillX snapshots. The UI encrypts the payload before saving it."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import secrets
import stat
import tempfile
import threading
import time
import unicodedata
import zipfile

from catalog import NAME
from manager import GLOBAL, PROJECT, safe_dir
from mcp import FILES, VALID, build_spec, parse, unique
from official import VENDORS
from repositories import parse_repo
from skill_updates import fingerprint

LIMIT = 128 * 1024**2
EXPANDED = 384 * 1024**2
MAX_FILES = 30000
ID = re.compile(NAME.pattern + '/' + NAME.pattern)
DIGEST = re.compile('[a-f0-9]{64}')
FORMAT = 'skillX-backup/1'
PREFS = ('skills.auto', 'update.auto')


def require(condition, message='备份内容无效或不完整'):
    if not condition:
        raise ValueError(message)


def text(s, size=4096):
    require(isinstance(s, str) and len(s) <= size and '\0' not in s)
    s.encode('utf8')
    return s


def location(scope):
    if scope in GLOBAL:
        return scope, None
    path = Path(scope)
    require(path.is_absolute())
    for scope in ('projectCursor', 'projectClaude'):
        if path.parts[-2:] == Path(PROJECT[scope]).parts:
            return scope, path.parent.parent
    return 'project', path


def clean_row(r):
    """Never accept imported UI flags, HTML links or catalog permissions."""
    name, plugin = r['name'], r['plugin']
    require(NAME.fullmatch(name) and NAME.fullmatch(plugin) and r['id'] == plugin+'/'+name)
    require(DIGEST.fullmatch(r['hash']))
    row = dict(name=name, plugin=plugin, id=r['id'], hash=r['hash'])
    for key in ('version','source','title','desc','category','license'):
        row[key] = text(r[key], 65536)
    for key in ('components','needs','related'):
        require(isinstance(r[key],list))
        row[key] = [text(s) for s in r[key]]
    if r.get('vendor'):
        vendor = r['vendor']
        require(vendor in VENDORS and plugin == 'official-'+vendor and r['source'] == VENDORS[vendor][1])
        row.update(vendor=vendor, publisher=VENDORS[vendor][0], path=text(r['path']), commit=text(r['commit']))
    elif r.get('custom'):
        require(plugin.startswith('gh-'))
        row['custom'] = True
    return row


def source_config(key, repo):
    info = parse_repo(repo['repo'],repo['branch'],repo['folder'])
    ident = json.dumps([info['repo'].lower(),info['branch'],info['folder']])
    slug = re.sub('[^a-z0-9-]','-',info['repo'].lower().split('/')[-1])[:38]
    require(key == 'gh-'+slug+'-'+hashlib.sha256(ident.encode()).hexdigest()[:12])
    require(re.fullmatch('[a-f0-9]{40,64}',repo['commit']) and isinstance(repo['paths'],list))
    return dict(**info, plugin=key, commit=repo['commit'], paths=[text(p) for p in repo['paths']],
                pending=True, auth='')


def portable_service(host, entry):
    direct = entry.get('direct', entry['spec'])
    if 'command' in direct:
        return dict(transport='stdio', command=direct['command'], args=direct['args'])
    return dict(transport='http', url=direct.get('url',direct.get('serverUrl')))


def snapshot(m, history, services):
    projects = {}
    def project_id(path):
        if path is None:
            return ''
        return projects.setdefault(path, 'p'+str(len(projects)+1))

    rows, configs, objects = [], [], {}
    for rec in m.db.execute('SELECT * FROM installed ORDER BY scope,name'):
        scope, project = location(rec['scope'])
        row = clean_row(json.loads(rec['info']))
        path = m.skill_updates.folder(rec['scope']) / row['name']
        require(path.is_symlink() and path.readlink() == m.link_target(row),
                '安装入口已变化，请先修复 '+row['name'])
        prior = []
        if history:
            for record in m.db.execute('SELECT * FROM skill_history WHERE scope=? AND skill=? AND digest<>? ORDER BY changed DESC',
                                       (rec['scope'],row['id'],row['hash'])):
                old = clean_row(json.loads(record['info']))
                require(old['id'] == row['id'])
                prior.append(dict(row=old,changed=record['changed']))
        for item in [row]+[r['row'] for r in prior]:
            if item['hash'] not in objects:
                m.validate_object(item)
                objects[item['hash']] = item
        rows.append(dict(scope=scope,project=project_id(project),row=row,history=prior))
    if services:
        for key, value in m.db.execute("SELECT key,value FROM prefs WHERE key LIKE 'mcp:%' ORDER BY key"):
            path = Path(key[4:])
            for host, (glob, rel) in FILES.items():
                project = None
                if path != m.home/glob:
                    if tuple(path.parts[-len(Path(rel).parts):]) != Path(rel).parts:
                        continue
                    project = path.parents[len(Path(rel).parts)-1]
                for name, entry in json.loads(value).items():
                    configs.append(dict(host=host,name=name,project=project_id(project),
                                        spec=portable_service(host,entry), needsAuth=bool(entry.get('auth') or entry.get('needsAuth'))))
                break
    payload = dict(format=FORMAT,created=int(time.time()),rows=rows,services=configs,
                   projects={key:path.name for path,key in projects.items()},
                   favorites=m.pref('stars',[]),prefs={key:m.pref(key,True) for key in PREFS},
                   official={s['key']:dict(enabled=s['enabled'],locked=s['locked']) for s in m.official.listing()
                             if s['key'] in m.official.config},
                   repos={key:source_config(key,r) for key,r in m.repos.items()})
    buf = io.BytesIO()
    content = json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    require(len(content) <= 16*1024**2, '备份清单过大')
    size = len(content)
    with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
        z.writestr('manifest.json',content)
        for digest in objects:
            base = m.root/'objects'/digest
            for path in sorted(base.rglob('*')):
                require(not path.is_symlink())
                if not path.is_file():
                    continue
                size += path.stat().st_size
                require(size <= EXPANDED and len(z.filelist)<MAX_FILES and buf.tell()<=LIMIT,
                        '备份过大，请取消包含历史版本后重试')
                z.write(path, 'objects/'+digest+'/'+path.relative_to(base).as_posix())
    require(buf.tell() <= LIMIT, '压缩后超过 128 MiB，请取消包含历史版本后重试')
    data = buf.getvalue()
    unpack(data)
    return data


def unpack(data):
    """Validate the whole archive before allowing a plan. Never extract arbitrary member names."""
    require(0 < len(data) <= LIMIT)
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            require(len(z.filelist)<=MAX_FILES and sum(e.file_size for e in z.filelist)<=EXPANDED)
            require(z.getinfo('manifest.json').file_size<=16*1024**2)
            doc = json.loads(z.read('manifest.json'),object_pairs_hook=unique)
            require(doc['format']==FORMAT, '不支持此备份格式，请检查 skillX 版本')
            require(type(doc['created']) is int and 0<doc['created']<10**11)
            for k, label in doc['projects'].items():
                require(re.fullmatch('p[0-9]+',k) and text(label,512))
            require(set(doc['prefs'])==set(PREFS) and all(type(v) is bool for v in doc['prefs'].values()))
            require(isinstance(doc['favorites'],list) and all(ID.fullmatch(s) for s in doc['favorites']))
            doc['repos']={k:source_config(k,r) for k,r in doc['repos'].items()}
            for k, v in doc['official'].items():
                require((k=='cursor' or k in VENDORS) and set(v)=={'enabled','locked'}
                        and all(type(b) is bool for b in v.values()))
            names, expected = set(), {}
            for item in doc['rows']:
                scope, proj = item['scope'], item['project']
                require((scope in GLOBAL and proj=='') or (scope in PROJECT and proj in doc['projects']))
                row = item['row'] = clean_row(item['row'])
                key = scope, proj, row['name']
                require(key not in names)
                names.add(key)
                for old in item['history']:
                    require(type(old['changed']) is int and 0<=old['changed']<2**63)
                    old['row'] = clean_row(old['row'])
                    require(old['row']['id']==row['id'])
                for r in [row]+[v['row'] for v in item['history']]:
                    expected.setdefault(r['hash'],[]).append(r)
            for c in doc['services']:
                require(c['host'] in FILES and VALID.fullmatch(c['name']) and type(c['needsAuth']) is bool)
                require(c['project']=='' or c['project'] in doc['projects'])
                key = 'mcp',c['host'],c['project'],c['name']
                require(key not in names)
                names.add(key)
                spec = build_spec(c['host'],c['spec'])
                c['spec'] = portable_service(c['host'],dict(spec=spec))
            files, seen = {}, set()
            for e in z.infolist():
                name = e.filename
                key = unicodedata.normalize('NFC',name).casefold()
                require(key not in seen and name==e.orig_filename and not e.flag_bits&1)
                seen.add(key)
                require(stat.S_IFMT(e.external_attr>>16) in (0,stat.S_IFREG))
                if name=='manifest.json':
                    continue
                parts = name.split('/')
                require(len(parts)>=3 and parts[0]=='objects' and parts[1] in expected
                        and not any(p in ('','.','..') or len(p.encode())>255 for p in parts)
                        and not re.search(r'[\\:\x00-\x1f]',name) and len(parts)<100)
                files.setdefault(parts[1],{})[Path(*parts[2:])] = e
            require(set(files)==set(expected))
            for digest, members in files.items():
                rows = expected[digest]
                h = hashlib.sha256()
                for rel,e in sorted(members.items()):
                    f = rows[0]['plugin']+'/'+rel.as_posix()
                    h.update(f.encode()+b'\0'+hashlib.sha256(z.read(e)).digest()+bytes([bool(e.external_attr>>16&0o111)]))
                require(h.hexdigest()==digest, '技能文件校验失败')
                require(all(r['plugin']==rows[0]['plugin'] and Path('skills',r['name'],'SKILL.md') in members for r in rows))
            return doc, files
    except (KeyError,AttributeError,TypeError,IndexError,RecursionError,zipfile.BadZipFile,RuntimeError,OverflowError) as exc:
        raise ValueError('备份格式错误或文件已损坏') from exc


def materialize(m, data, files, objects):
    root = safe_dir(m.root,'objects')
    root.mkdir(exist_ok=True)
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        for digest,row in objects.items():
            dest = root/digest
            if not os.path.lexists(dest):
                with tempfile.TemporaryDirectory(dir=root) as tmp:
                    stage = Path(tmp)/'version'
                    for rel,entry in files[digest].items():
                        path = stage/rel
                        path.parent.mkdir(parents=True,exist_ok=True)
                        with path.open('xb') as f:
                            f.write(z.read(entry.filename))
                        path.chmod(0o755 if entry.external_attr>>16&0o111 else 0o644)
                    stage.rename(dest)
            m.validate_object(row)


class Backups:
    def __init__(self, m):
        self.m = m
        self.pending = None

    def inventory(self):
        m = self.m
        return dict(skills=m.db.execute('SELECT count(*) FROM installed').fetchone()[0],
                    history=m.db.execute('SELECT count(*) FROM skill_history h WHERE EXISTS '
                        '(SELECT 1 FROM installed i WHERE i.scope=h.scope AND i.skill=h.skill '
                        "AND json_extract(i.info,'$.hash')<>h.digest)").fetchone()[0],
                    favorites=len(m.pref('stars',[])),repos=len(m.repos),
                    services=sum(len(json.loads(r[0])) for r in m.db.execute("SELECT value FROM prefs WHERE key LIKE 'mcp:%'")))

    def discard(self,ticket):
        with self.m.lock:
            if self.pending and self.pending['ticket']==ticket:
                self.pending = None

    def preview(self,data):
        doc, files = unpack(data)
        ticket = secrets.token_hex(24)
        with self.m.lock:
            self.pending = dict(doc=doc, files=files, data=data, ticket=ticket, maps={},
                                expires=time.monotonic()+900, replace=False, settings=True, services=True)
            timer = threading.Timer(900, self.discard, args=(ticket,))
            timer.daemon = True
            timer.start()
            return self.plan()[0]

    def plan(self):
        m, state = self.m, self.pending
        doc, maps = state['doc'], state['maps']
        report, changes, prior, objects, services = [], [], [], {}, {}
        for path in maps.values():
            require(path.is_dir() and path.resolve()==path and path not in (path.parent,m.home)
                    and not path.is_relative_to(m.root),'项目已移动，请重新选择')
        checked=set()
        for item in doc['rows']:
            scope, proj, row = item['scope'],item['project'],item['row']
            entry = dict(id=row['id'],name=row['name'],version=row['version'],digest=row['hash'][:8],
                         location=doc['projects'].get(proj,''),status='未选择项目',kind='skill')
            report.append(entry)
            if proj and proj not in maps:
                continue
            base, rel = (maps[proj],PROJECT[scope]) if proj else (m.home,GLOBAL[scope])
            key = str(base) + ('' if scope=='project' else '/'+rel) if proj else scope
            entry['location'] = str(base/rel) if proj else '~/'+rel
            old = None
            repair = False
            try:
                folder = safe_dir(base,rel)
                path = folder/row['name']
                record = m.db.execute('SELECT * FROM installed WHERE scope=? AND name=?',(key,row['name'])).fetchone()
                if record:
                    if record['skill'] != row['id']:
                        entry['status']='同名冲突'
                        continue
                    old = json.loads(record['info'])
                    entry['current']=old['hash']
                    missing = not os.path.lexists(path)
                    if missing and old['hash']!=row['hash'] or (not missing and
                            (not path.is_symlink() or path.readlink()!=m.link_target(old))):
                        entry['status']='入口已改变'
                        continue
                    cache = safe_dir(m.root,'objects')/old['hash']
                    repair = missing or (not os.path.lexists(cache) and old['hash']==row['hash'])
                    if os.path.lexists(cache) or not repair:
                        if old['hash'] not in checked:
                            m.validate_object(old)
                            checked.add(old['hash'])
                    if repair:
                        entry['missingLink']=missing
                    if old['hash']!=row['hash'] and not state['replace']:
                        entry['status']='保留本机版本'
                        continue
                else:
                    if os.path.lexists(path):
                        entry['status']='同名冲突'
                        continue
                    if not proj and m.status(row,scope,{})['state']!='free':
                        entry['status']='其他入口占用'
                        continue
                    if scope in ('project','projectCursor') and any(os.path.lexists(base/PROJECT[k]/row['name'])
                            for k in ('project','projectCursor')):
                        entry['status']='其他入口占用'
                        continue
            except (OSError,ValueError,RuntimeError):
                entry['status']='本机内容已改变'
                continue
            if repair:
                entry['status']='修复缺失文件'
                changes.append((key,path,None if missing else old,row))
                objects[row['hash']]=row
            elif old and old['hash']==row['hash']:
                entry['status']='版本相同'
            else:
                entry['status']='切换版本' if old else '新安装'
                changes.append((key,path,old,row))
                objects[row['hash']]=row
            for v in item['history']:
                hist=v['row']
                if not m.db.execute('SELECT 1 FROM skill_history WHERE scope=? AND skill=? AND digest=?',
                                    (key,row['id'],hist['hash'])).fetchone():
                    prior.append((key,row['id'],hist['hash'],json.dumps(hist),v['changed']))
                    objects[hist['hash']]=hist
        if state['services']:
            for service in doc['services']:
                proj,host,name = service['project'],service['host'],service['name']
                entry=dict(name=name,id=host,location=doc['projects'].get(proj,''),kind='mcp',
                           status='未选择项目',needsAuth=service['needsAuth'],spec=service['spec'])
                report.append(entry)
                if proj and proj not in maps:
                    continue
                try:
                    base = maps[proj] if proj else m.home
                    path = safe_dir(base,FILES[host][int(bool(proj))])
                    entry['location']=str(path) if proj else '~/'+FILES[host][0]
                    key = 'mcp:'+str(path)
                    saved = services.get(key,m.pref(key,{}))
                    _,existing = parse(path.read_bytes() if path.exists() else b'',host)
                    if name in existing or name in saved:
                        entry['status']='保留本机服务'
                        continue
                except (OSError,ValueError,RuntimeError):
                    entry['status']='配置不可用'
                    continue
                saved[name]=dict(spec=build_spec(host,service['spec']),active=False,needsAuth=service['needsAuth'])
                services[key]=saved
                entry['status']='停用导入'
        settings={}
        pending=[]
        if state['settings']:
            settings.update(doc['prefs'])
            settings['stars']=sorted(set(m.pref('stars',[]))|set(doc['favorites']))
            settings['repos']={**doc['repos'],**m.repos}
            config=dict(m.official.config)
            for key,flags in doc['official'].items():
                if key in config:
                    continue
                if key!='cursor' and flags['enabled']:
                    pending.append(key)
                    config[key]=dict(locked=flags['locked'],enabled=False)
                else:
                    config[key]=flags
            settings['official']=config
        settings.update(services)
        stamp=fingerprint([state['ticket'],report,prior,settings,m.revision,
                           {key:m.pref(key) for key in settings},state['replace'],state['settings'],state['services']])
        summary=dict(ticket=state['ticket'],revision=stamp,created=doc['created'],rows=report,
                     projects=doc['projects'],maps={k:str(v) for k,v in maps.items()},
                     settings=state['settings'],replace=state['replace'],services=state['services'],
                     installs=len(changes),history=len(prior),favorites=len(doc['favorites']),
                     repositories=[v['repo'] for v in doc['repos'].values()],pending=pending,
                     prefs=doc['prefs'],configs=sum(e['status']=='停用导入' for e in report))
        return summary,changes,prior,objects,settings

    def apply(self, req):
        m = self.m
        with safe_dir(m.root,'manage.lock').open('a') as lock, safe_dir(m.root,'mcp.lock').open('a') as mcp:
            fcntl.flock(lock,fcntl.LOCK_EX)
            fcntl.flock(mcp,fcntl.LOCK_EX)
            m.load()
            summary,changes,prior,objects,settings=self.plan()
            require(summary['revision']==req.get('revision'),'本机状态已变化，请重新预览')
            require(req.get('confirm') is True,'请先确认备份来源')
            for _,path,_,_ in changes:
                path.parent.mkdir(parents=True,exist_ok=True)
            require(self.plan()[0]['revision']==summary['revision'],'安装位置已变化，请重新预览')

            def save():
                for key,value in settings.items():
                    m.set_pref(key,value)
                m.db.executemany('INSERT OR IGNORE INTO skill_history VALUES(?,?,?,?,?)',prior)
                m.load()
                if not changes:
                    m.db.execute('INSERT INTO events(created,scope,action,items) VALUES(?,?,?,?)',
                                 (int(time.time()),'both','restore','配置与历史记录'))
            materialize(m,self.pending['data'],self.pending['files'],objects)
            m.commit_changes(changes,'restore',save)
            self.pending=None
            return dict(count=len(changes),history=len(prior),services=summary['configs'],
                        settings=summary['settings'],pending=summary['pending'],
                        skipped=sum(x['status'] not in ('新安装','切换版本','停用导入','版本相同','修复缺失文件') for x in summary['rows']))

    def handle(self,op,req,project=None):
        m=self.m
        with m.lock:
            if op=='inventory':
                return self.inventory()
            if op=='export':
                return snapshot(m,req.get('history') is True, req.get('services') is True)
            state=self.pending
            require(state and state['ticket']==req.get('ticket') and time.monotonic()<state['expires'],
                    '预览已过期，请重新打开备份')
            if op=='close':
                self.pending=None
                return dict(ok=True)
            if op=='map':
                key=req['project']
                require(key in state['doc']['projects'])
                if req.get('clear'):
                    state['maps'].pop(key,None)
                else:
                    base=(project or m.project)
                    require(base and base.is_dir(),'请在桌面版选择目录，或用 --project 指定目标项目')
                    base=base.resolve()
                    require(base not in (m.home,base.parent) and not base.is_relative_to(m.root),'请选择有效项目目录')
                    require(all(k==key or v!=base for k,v in state['maps'].items()),'多个项目不能使用同一目录')
                    state['maps'][key]=base
            elif op=='plan':
                for key in ('replace','settings','services'):
                    if type(req.get(key)) is bool:
                        state[key]=req[key]
            elif op=='apply':
                require(not m.skill_updates.running,'正在检查技能更新，请稍后重试')
                return self.apply(req)
            else:
                raise ValueError('不支持的备份操作')
            return self.plan()[0]
