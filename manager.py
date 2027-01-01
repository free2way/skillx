"""Local, reversible skill registrations. Never execute code from the catalog."""
import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import sqlite3
import tempfile
import threading
import time
import zipfile

from list_sync import PUBLIC
from catalog import ROOT, NAME, fetch

GLOBAL = {'both':'.agents/skills','codex':'.codex/skills','agy':'.gemini/config/skills','cursor':'.cursor/skills','claude':'.claude/skills'}
PROJECT = {'project':'.agents/skills','projectCursor':'.cursor/skills','projectClaude':'.claude/skills'}
BUNDLED=ROOT/'data'


def safe_dir(base, relative):
    dest=base/relative
    if not dest.resolve().is_relative_to(base.resolve()) or any(p.is_symlink() for p in [dest,*dest.parents] if p.is_relative_to(base)):
        raise ValueError('安装目录存在重定向，请先核查 '+str(dest))
    return dest


def verify(directory):
    data=json.loads((directory/'catalog.json').read_text())
    if hashlib.sha256((directory/'skills.zip').read_bytes()).hexdigest()!=data['sha256']:
        raise ValueError('技能包校验失败')
    if 'mcpSha256' in data and hashlib.sha256((directory/'mcp.json').read_bytes()).hexdigest()!=data['mcpSha256']:
        raise ValueError('MCP 目录校验失败')
    for row in data['items']:
        if not NAME.fullmatch(row['name']) or not NAME.fullmatch(row['plugin']) or row['id']!=row['plugin']+'/'+row['name']:
            raise ValueError('技能路径异常')
        if len(row['hash'])!=64 or not all(c in '0123456789abcdef' for c in row['hash']):
            raise ValueError('无效的文件指纹')
    return data


class Manager:
    def __init__(self,home=None,project=None):
        self.home=(home or Path.home()).resolve()
        self.root=safe_dir(self.home,'.local/share/skillX')
        self.root.mkdir(parents=True,exist_ok=True,mode=0o700)
        self.project=project.resolve() if project else None
        self.lock=threading.RLock()
        self.root.chmod(0o700)
        db_path=safe_dir(self.root,'store.sqlite')
        self.db=sqlite3.connect(db_path,check_same_thread=False)
        db_path.chmod(0o600)
        self.db.row_factory=sqlite3.Row
        self.db.executescript("""
          CREATE TABLE IF NOT EXISTS installed(scope TEXT, name TEXT, skill TEXT, info TEXT, previous TEXT, PRIMARY KEY(scope,name));
          CREATE TABLE IF NOT EXISTS skill_history(
            scope TEXT,skill TEXT,digest TEXT,info TEXT,changed INTEGER,PRIMARY KEY(scope,skill,digest));
          CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, created INTEGER, scope TEXT, action TEXT, items TEXT);
          CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY,value TEXT);
        """)
        from official import Official
        self.official=Official(self)
        self.load()
        from mcp import MCP
        from repositories import Repositories
        from vault import Vault
        self.vault=Vault(self)
        self.mcp=MCP(self)
        self.repositories=Repositories(self)
        from diagnostics import Diagnostics
        self.diagnostics=Diagnostics(self)
        from skill_updates import SkillUpdates
        self.skill_updates=SkillUpdates(self)
        from backup import Backups
        self.backups=Backups(self)

    def pref(self,key,default=None):
        r=self.db.execute('SELECT value FROM prefs WHERE key=?',(key,)).fetchone()
        return json.loads(r[0]) if r else default

    def set_pref(self,key,value):
        self.db.execute('INSERT OR REPLACE INTO prefs VALUES(?,?)',(key,json.dumps(value)))

    def load(self):
        path=self.pref('source')
        self.src=(self.root/'sources'/path) if path and NAME.fullmatch(path) else BUNDLED
        self.data=verify(self.src)
        self.byid={v['id']:v for v in self.data['items']}
        self.archives={}
        self.official.load()
        self.repos=self.pref('repos',{})
        for plugin,repo in self.repos.items():
            if repo.get('pending'):
                continue
            if not NAME.fullmatch(repo['archive']):
                raise ValueError('仓库缓存路径不合法')
            folder=self.root/'sources'/repo['archive']
            bundle=verify(folder)
            if any(row['plugin']!=plugin or not row.get('custom') for row in bundle['items']):
                raise ValueError('仓库信息不一致')
            self.archives[plugin]=folder
            self.byid.update({row['id']:row for row in bundle['items']})
        self.revision=self.data['commit']
        if self.repos or self.official.config:
            self.revision+='-'+hashlib.sha256(json.dumps([self.repos,self.official.config],sort_keys=True).encode()).hexdigest()[:16]

    def sync(self):
        with self.lock:
            if self.official.config.get('cursor',{}).get('locked'):
                raise ValueError('Cursor 版本已锁定，请先在官方来源中解锁')
            revision=self.revision
        with tempfile.TemporaryDirectory(dir=self.root) as tmp:
            src=Path(tmp)
            data=fetch(src)
            verify(src)
            with self.lock,self.db:
                if self.revision!=revision:
                    raise ValueError('来源已更改，请重试')
                target=self.root/'sources'/hashlib.sha256((src/'catalog.json').read_bytes()).hexdigest()
                target.parent.mkdir(exist_ok=True)
                if not target.exists():
                    target.mkdir()
                    for f in ['catalog.json','skills.zip','mcp.json']:
                        shutil.copyfile(src/f,target/f)
                verify(target)
                self.set_pref('source',target.name)
                self.load()
        return {'count':len(self.data['items']),'commit':self.data['commit'],'services':len(json.loads((target/'mcp.json').read_text()))}

    def target(self,scope):
        if scope in PROJECT:
            if not self.project or not self.project.is_dir() or self.project==self.home or self.project.parent==self.project:
                raise ValueError('请先选择有效的项目文件夹')
            return safe_dir(self.project,PROJECT[scope]),str(self.project)+('' if scope=='project' else '/'+PROJECT[scope])
        if scope not in GLOBAL:
            raise ValueError('未知安装范围')
        return safe_dir(self.home,GLOBAL[scope]),scope

    def records(self,scope):
        folder,key=self.target(scope)
        return {row['name']:dict(row) for row in self.db.execute('SELECT * FROM installed WHERE scope=?',(key,))}

    def link_target(self,row):
        return self.root/'objects'/row['hash']/'skills'/row['name']

    def status(self,row,scope,records):
        folder,_=self.target(scope)
        path=folder/row['name']
        rec=records.get(row['name'])
        if rec:
            info=json.loads(rec['info'])
            if rec['skill']!=row['id']:
                return {'state':'conflict','conflict':rec['skill']}
            if not path.is_symlink() or path.readlink()!=self.link_target(info) or not (path/'SKILL.md').is_file():
                return {'state':'changed'}
            return {'state':'managed','update':info['hash']!=row['hash'],'current':info['version'],'back':bool(rec['previous'])}
        locations=[path]
        if scope in PROJECT:
            if scope!='projectClaude':
                locations=[self.project/PROJECT[k]/row['name'] for k in ('project','projectCursor')]
        else:
            keys=['both','codex','agy','cursor'] if scope=='both' else (['claude'] if scope=='claude' else ['both',scope])
            locations=[self.home/GLOBAL[k]/row['name'] for k in keys]
            if scope in ('agy','both'):
                locations.append(self.home/'.gemini/antigravity/skills'/row['name'])
        for test in locations:
            if os.path.lexists(test):
                known=(row['plugin']=='pstack' and test.resolve().is_relative_to(self.home/'.local/share/pstack-zh'))
                return {'state':'external' if known else 'occupied','where':str(test)}
        return {'state':'free'}

    def catalog(self,scope):
        with self.lock:
            dest,key=self.target(scope)
            recs=self.records(scope)
            rows=dict(self.byid)
            for rec in recs.values():
                if rec['skill'] not in rows:
                    rows[rec['skill']]={**json.loads(rec['info']),'retired':True}
            entries=[{**r,**self.status(r,scope,recs)} for r in rows.values()]
            for row in entries:
                if any("GitHub CLI" in msg for msg in row['needs']) and not shutil.which("gh"):
                    row['needs']=[*row['needs'],'本机当前路径下未检测到 gh 命令。']
            return dict(items=entries,official=self.official.listing(),commit=self.data['commit'],revision=self.revision,repos=list(self.repos.values()),dest=str(dest),project=str(self.project or ''),
                        favorites=self.pref('stars',[]),queue=self.pref('queue',[]),syncIds=sorted(PUBLIC),
                        platforms={'Codex':bool(shutil.which('codex') or (self.home/'.codex').exists()),
                        'Cursor':bool(shutil.which('cursor') or Path('/Applications/Cursor.app').exists() or (self.home/'.cursor').exists()),
                        'Claude Code':bool(shutil.which('claude') or (self.home/'.claude').exists()),
                        'Antigravity':bool(shutil.which('agy') or (self.home/'.gemini/config').exists())},
                        events=[dict(r) for r in self.db.execute('SELECT * FROM events ORDER BY id DESC LIMIT 100')])

    def materialize(self,row,archive_dir=None):
        root=safe_dir(self.root,'objects')
        root.mkdir(exist_ok=True)
        dest=root/row['hash']
        if dest.is_symlink():
            raise ValueError('版本目录被替换')
        if not dest.exists():
            prefix=row['plugin']+'/'
            with tempfile.TemporaryDirectory(dir=root) as temp, zipfile.ZipFile((archive_dir or self.archives.get(row['plugin'],self.src))/'skills.zip') as archive:
                stage=Path(temp)/'release'
                for e in archive.infolist():
                    if not e.filename.startswith(prefix) or e.is_dir():
                        continue
                    rel=Path(e.filename[len(prefix):])
                    if rel.is_absolute() or '..' in rel.parts:
                        raise ValueError('压缩包路径异常')
                    if row.get('vendor') and rel.as_posix()!='LICENSE' and rel.parts[:2]!=('skills',row['name']):
                        continue
                    f=stage/rel
                    f.parent.mkdir(parents=True,exist_ok=True)
                    with f.open('xb') as out:
                        out.write(archive.read(e))
                    f.chmod(0o755 if e.external_attr>>16 & 0o111 else 0o644)
                stage.rename(dest)

    def validate_object(self,row):
        if (not NAME.fullmatch(row['name']) or not NAME.fullmatch(row['plugin'])
                or row['id']!=row['plugin']+'/'+row['name'] or len(row['hash'])!=64
                or any(c not in '0123456789abcdef' for c in row['hash'])):
            raise ValueError('技能记录无效')
        folder=safe_dir(self.root,'objects')/row['hash']
        h=hashlib.sha256()
        if folder.is_symlink() or not (self.link_target(row)/'SKILL.md').is_file():
            raise ValueError('技能文件缺失')
        for f in sorted(folder.rglob('*')):
            if f.is_symlink():
                raise ValueError('版本内容被替换')
            if f.is_file():
                name=row['plugin']+'/'+f.relative_to(folder).as_posix()
                h.update(name.encode()+b'\0'+hashlib.sha256(f.read_bytes()).digest()+bytes([bool(f.stat().st_mode&0o111)]))
        if h.hexdigest()!=row['hash']:
            raise ValueError('缓存与版本不符，为保护本地改动已暂停操作')

    @staticmethod
    def replace(path,before,after):
        if before is None:
            path.symlink_to(after)
        elif not path.is_symlink() or path.readlink()!=before:
            raise ValueError('本地入口已被更改，未覆盖 '+str(path))
        elif after is None:
            path.unlink()
        else:
            with tempfile.TemporaryDirectory(dir=path.parent) as tmp:
                link=Path(tmp)/'entry'
                link.symlink_to(after)
                link.replace(path)

    def selected(self,ids):
        if not isinstance(ids,list) or not ids or len(ids)>1000 or not all(isinstance(x,str) for x in ids):
            raise ValueError('请先选择技能')
        if len(set(ids))!=len(ids):
            raise ValueError('清单含重复条目')
        return ids

    def apply(self,scope,action,ids,commit,*,repair=False):
        if action not in ('install','remove','update','rollback'):
            raise ValueError('未知操作')
        with self.lock, (self.root/'manage.lock').open('a') as lock:
            fcntl.flock(lock,fcntl.LOCK_EX)
            if commit!=self.revision:
                raise ValueError('目录已更新，请刷新后重试')
            folder,key=self.target(scope)
            recs=self.records(scope)
            changes=[]
            names=set()
            verified=set()
            for sid in self.selected(ids):
                row=self.byid.get(sid)
                if not row:
                    rec=next((r for r in recs.values() if r['skill']==sid),None)
                    if not rec or action not in ('remove','rollback'):
                        raise ValueError('目录中没有该项')
                    row=json.loads(rec['info'])
                name=row['name']
                if name in names:
                    raise ValueError('同名技能只能选一个来源 '+name)
                names.add(name)
                status=self.status(row,scope,recs)
                rec=recs.get(name)
                old=json.loads(rec['info']) if rec else None
                if repair and action=='install' and status['state']=='changed' and old and old['hash']==row['hash']:
                    if os.path.lexists(folder/name):
                        raise ValueError('入口已被更改，未覆盖 '+name)
                    self.validate_object(old)
                    changes.append((key,folder/name,None,old))
                    continue
                if status['state']!=('free' if action=='install' else 'managed'):
                    raise ValueError('无法变更 '+name+'，请检查已有安装或同名目录')
                if old and action in ('update','rollback') and old['hash'] not in verified:
                    self.validate_object(old)
                    verified.add(old['hash'])
                new=None
                if action=='rollback':
                    if not rec['previous']:
                        raise ValueError('缺少可回滚版本')
                    new=json.loads(rec['previous'])
                    if new['id']!=sid:
                        raise ValueError('回滚来源不一致')
                elif action in ('install','update'):
                    if action=='update' and self.skill_updates.locked(row):
                        raise ValueError('来源已锁定，请先解锁')
                    if action=='update' and not status['update']:
                        raise ValueError('已是当前版本')
                    self.materialize(row)
                    new=row
                if new and new['hash'] not in verified:
                    self.validate_object(new)
                    verified.add(new['hash'])
                changes.append((key,folder/name,old,new))
            folder.mkdir(parents=True,exist_ok=True)
            return self.commit_changes(changes,'repair' if repair else action)

    def commit_changes(self,changes,action,promote=None):
        """Callers hold both management locks. Restore links if a database or filesystem write fails."""
        touched=[]
        events={}
        try:
            with self.db:
                if promote:
                    promote()
                for key,path,old,new in changes:
                    before=self.link_target(old) if old else None
                    after=self.link_target(new) if new else None
                    self.replace(path,before,after)
                    touched.append((path,after,before))
                    events.setdefault(key,[]).append((new or old)['id'])
                    if not new:
                        self.db.execute('DELETE FROM installed WHERE scope=? AND name=?',(key,path.name))
                        continue
                    if not (path/'SKILL.md').is_file():
                        raise ValueError('写入后检查失败')
                    if (action=='repair' or (action=='restore' and (not old or old['hash']==new['hash']))) and self.db.execute(
                            'SELECT 1 FROM installed WHERE scope=? AND name=?',(key,path.name)).fetchone():
                        continue
                    if old:
                        self.db.execute('INSERT OR REPLACE INTO skill_history VALUES(?,?,?,?,?)',
                            (key,old['id'],old['hash'],json.dumps(old),time.time_ns()))
                    self.db.execute('INSERT OR REPLACE INTO installed VALUES(?,?,?,?,?)',
                        (key,path.name,new['id'],json.dumps(new),json.dumps(old) if old else None))
                for key,ids in events.items():
                    self.db.execute('INSERT INTO events(created,scope,action,items) VALUES(?,?,?,?)',
                        (int(time.time()),key,action,', '.join(ids)))
        except BaseException as exc:
            failed=[]
            for args in reversed(touched):
                try:
                    self.replace(*args)
                except (OSError,ValueError):
                    failed.append(str(args[0]))
            if promote:
                self.load()
            if failed:
                raise ValueError('以下入口被外部修改，无法自动恢复：'+'、'.join(failed)) from exc
            raise
        return {'count':len(changes)}

    def download(self,ids):
        with self.lock:
            selected=[self.byid[i] for i in self.selected(ids)]
            paths={r['plugin']+'/skills/'+r['name']+'/' for r in selected}
            paths.update(r['plugin']+'/LICENSE' for r in selected)
            if any(r['plugin']=='pstack' for r in selected):
                paths.add('pstack/skills/poteto-mode/platform.md')
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as dst:
                for src in {self.archives.get(row['plugin'],self.src) for row in selected}:
                    with zipfile.ZipFile(src/'skills.zip') as z:
                        for e in z.infolist():
                            if e.filename.startswith(tuple(paths)):
                                dst.writestr(e,z.read(e))
                origins={r['plugin']:{k:v for k,v in self.repos[r['plugin']].items() if k!='auth'} for r in selected if r.get('custom')}
                for r in selected:
                    if r.get('vendor'):
                        origins[r['plugin']]=dict(repo=r['source'],commit=r['commit'])
                dst.writestr('skillx.json',json.dumps({'source':'cursor/plugins' if not origins else 'skillX','commit':self.data['commit'],'skills':ids,'repositories':origins},indent=2))
            return buf.getvalue()
