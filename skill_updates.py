"""Read-only discovery of upstream revisions, explicit installation and local history."""
import fcntl
import hashlib
from http.client import HTTPSConnection
import json
from pathlib import Path
import re
import tempfile
import threading
import time
from urllib.parse import quote

import catalog
import github_archive
import official
import repositories
from manager import GLOBAL, PROJECT, safe_dir, verify


def fingerprint(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def head(info, token):
    conn = HTTPSConnection('api.github.com', context=github_archive.context(), timeout=18)
    headers = {'User-Agent': 'skillX/0.10.0', 'Accept': 'application/vnd.github.sha'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    try:
        ref = quote(info['branch'] or 'HEAD', safe='')
        conn.request('GET', '/repos/' + info['repo'] + '/commits/' + ref, headers=headers)
        res = conn.getresponse()
        if res.status != 200:
            raise ValueError('无法读取仓库')
        sha = res.read(65).decode('ascii').strip()
        if not re.fullmatch('[0-9a-f]{40}', sha):
            raise ValueError('无效的提交号')
        return sha
    finally:
        conn.close()


def origin(row):
    return row['plugin'] if row.get('custom') else row.get('vendor', 'cursor')


def version(row):
    return dict(hash=row['hash'], version=str(row['version']))


class SkillUpdates:
    def __init__(self, manager):
        self.m = manager
        self.running = False
        self.progress = ''
        with manager.db:
            for item in manager.db.execute('SELECT * FROM installed WHERE previous IS NOT NULL'):
                old = json.loads(item['previous'])
                if old['id'] == item['skill']:
                    manager.db.execute('INSERT OR IGNORE INTO skill_history VALUES(?,?,?,?,?)',
                                       (item['scope'], old['id'], old['hash'], item['previous'], 0))

    def locked(self, row):
        return self.m.official.config.get(origin(row), {}).get('locked', False)

    def sources(self):
        keys = {origin(json.loads(r[0])) for r in self.m.db.execute('SELECT info FROM installed')}
        sources = {r['key']: r for r in self.m.official.listing()}
        for key, repo in self.m.repos.items():
            sources[key] = dict(**repo, name=repo['repo'], enabled=not repo.get('pending'))
        return {key: sources.get(key, dict(name=key, enabled=False)) for key in sorted(keys)}

    def archive(self, key, result):
        digest = result['archive']
        if not re.fullmatch('[0-9a-f]{64}', digest):
            raise ValueError('快照标识异常')
        folder = safe_dir(self.m.root, 'sources/' + digest)
        if hashlib.sha256((folder/'catalog.json').read_bytes()).hexdigest() != digest:
            raise ValueError('目录校验失败')
        data = verify(folder)
        if data['commit'] != result['commit'] or any(origin(row) != key for row in data['items']):
            raise ValueError('来源不一致')
        return folder, {row['id']: row for row in data['items']}

    def probe(self, key, source, previous):
        info = repositories.parse_repo(source['repo'], source.get('branch', ''), source.get('folder', ''))
        token = None
        if source.get('auth'):
            cred = self.m.vault.fetch(source['auth'])
            if cred['kind'] != 'github':
                raise ValueError('凭据类型不匹配')
            token = cred['secret']
        sha = head(info, token)
        result = dict(commit=sha, base=fingerprint(source))
        if sha == source['commit']:
            return result
        if previous.get('base') == result['base'] and previous.get('commit') == sha and previous.get('archive'):
            try:
                self.archive(key, previous)
                return previous
            except (ValueError, OSError, KeyError):
                pass
        with tempfile.TemporaryDirectory(dir=self.m.root) as tmp:
            folder = Path(tmp)/'snapshot'
            folder.mkdir()
            if key == 'cursor':
                catalog.fetch(folder)
            elif key in official.VENDORS:
                official.build(key, folder, sha)
            else:
                scan = github_archive.checkout_zip({**info, 'branch': sha}, folder, token)
                selected = [r['index'] for r in scan['items'] if r['path'] in source['paths']]
                if len(selected) != len(source['paths']):
                    raise ValueError('已导入的技能路径发生变化')
                repositories.create_archive(scan, selected, folder, key)
                (folder/'preview.zip').unlink()
            data = verify(folder)
            if data['commit'] != sha:
                raise ValueError('检查期间来源发生变化')
            if 'paths' in source:
                old = verify(self.m.root/'sources'/source['archive'])
                if {r['id'] for r in old['items']} != {r['id'] for r in data['items']}:
                    raise ValueError('已导入的技能标识发生变化')
            result['archive'] = hashlib.sha256((folder/'catalog.json').read_bytes()).hexdigest()
            dest = safe_dir(self.m.root, 'sources/' + result['archive'])
            dest.parent.mkdir(exist_ok=True)
            if not dest.exists():
                folder.rename(dest)
            self.archive(key, result)
            return result

    def scan(self, sources):
        m = self.m
        try:
            for index, (key, src) in enumerate(sources.items(), 1):
                with m.lock:
                    if self.sources().get(key) != src:
                        continue
                    self.progress = f"{index}/{len(sources)} · {src['name']}"
                    previous = m.pref('skills.check', {}).get(key, {})
                try:
                    result = self.probe(key, src, previous)
                except Exception:
                    # Never return credentials or private GitHub download URLs in diagnostics.
                    result = dict(base=fingerprint(src), error=True)
                with m.lock, m.db:
                    if self.sources().get(key) == src:
                        cache = m.pref('skills.check', {})
                        cache[key] = dict(result, checked=int(time.time()))
                        m.set_pref('skills.check', cache)
        finally:
            with m.lock:
                self.running = False
                self.progress = ''

    def start(self, auto):
        m = self.m
        if self.running or (auto and not m.pref('skills.auto', True)):
            return
        cache = m.pref('skills.check', {})
        todo = {}
        for key, src in self.sources().items():
            if not src['enabled'] or src.get('locked'):
                continue
            prev = cache.get(key, {})
            if auto and prev.get('base') == fingerprint(src) and time.time() - prev['checked'] < 86400:
                continue
            todo[key] = src
        if todo:
            self.running = True
            threading.Thread(target=self.scan, args=(todo,), daemon=True).start()

    def folder(self, key):
        if key in GLOBAL:
            return safe_dir(self.m.home, GLOBAL[key])
        base, rel = Path(key), PROJECT['project']
        for suffix in (PROJECT['projectCursor'], PROJECT['projectClaude']):
            if base.parts[-2:] == Path(suffix).parts:
                base, rel = base.parent.parent, suffix
                break
        if (not base.is_absolute() or not base.is_dir() or base.resolve() != base
                or base in (base.parent, self.m.home)):
            raise ValueError('项目已移动或不可访问')
        return safe_dir(base, rel)

    def report(self):
        m = self.m
        cache = m.pref('skills.check', {})
        sources = self.sources()
        snapshots, details, rows, choices = {}, [], [], {}
        for key, src in sources.items():
            prev = cache.get(key, {})
            if prev.get('base') != fingerprint(src):
                prev = {}
            state, message = 'idle', '待检查'
            if src.get('pending'):
                state, message = 'paused', '请重新连接仓库'
            elif not src['enabled']:
                state, message = 'paused', '来源已停用或移除'
            elif src.get('locked'):
                state, message = 'paused', '来源已锁定'
            elif prev.get('error'):
                state, message = 'error', '检查失败，请核对网络、权限或导入路径'
            elif prev:
                state, message = 'ok', prev['commit'][:8]
                if prev.get('archive'):
                    try:
                        snapshots[key] = self.archive(key, prev)
                    except (OSError, ValueError, KeyError):
                        state, message = 'error', '快照无效，请重新检查'
            details.append(dict(name=src['name'], key=key, state=state, message=message,
                                checked=prev.get('checked', 0)))
        states = {s['key']: s for s in details}
        for rec in m.db.execute('SELECT * FROM installed ORDER BY name,scope'):
            scope, sid = rec['scope'], rec['skill']
            old = json.loads(rec['info'])
            key = origin(old)
            item = fingerprint([scope, sid])
            source = states[key]
            blocked = ''
            path = None
            location = '~/' + GLOBAL[scope] if scope in GLOBAL else scope
            try:
                folder = self.folder(scope)
                if scope not in GLOBAL:
                    location = str(folder)
                path = folder / rec['name']
                if (not path.is_symlink() or path.readlink() != m.link_target(old)
                        or not (path/'SKILL.md').is_file()):
                    blocked = '安装入口已改变'
            except (ValueError, OSError, RuntimeError):
                blocked = '安装目录不可访问'
            archive, index = snapshots.get(key, (None, m.byid))
            new = index.get(sid)
            reason = ''
            if source['state'] in ('paused', 'error'):
                reason = source['message']
            elif not new or origin(new) != key or new['source'] != old['source'] or new.get('path') != old.get('path'):
                reason = '上游已移除或更换路径'
            elif new['hash'] == old['hash']:
                reason = '已是最新' if source['state'] == 'ok' else '与本地目录一致'
            history = {}
            versions = []
            for r in m.db.execute('SELECT * FROM skill_history WHERE scope=? AND skill=? AND digest<>? ORDER BY changed DESC',
                                  (scope, sid, old['hash'])):
                prior = json.loads(r['info'])
                if prior['id'] == sid and origin(prior) == key and prior['hash'] == r['digest']:
                    history[prior['hash']] = prior
                    versions.append(dict(**version(prior), changed=r['changed']//10**9))
            target = None if blocked or reason else new
            choices[item] = (scope, path, old, target, history, archive, blocked)
            rows.append(dict(key=item, id=sid, name=old['name'], source=source['name'], location=location,
                             current=version(old), target=version(target) if target else None, history=versions,
                             blocked=blocked, reason=reason))
        return dict(auto=m.pref('skills.auto', True), checking=self.running, progress=self.progress,
                    sources=details, rows=rows, revision=fingerprint([m.revision, rows, details])), choices

    def promote(self, promotions):
        m = self.m
        config = dict(m.official.config)
        repos = dict(m.repos)
        cache = m.pref('skills.check', {})
        for key, digest in promotions.items():
            if key in repos:
                repos[key] = dict(repos[key], archive=digest, commit=cache[key]['commit'])
            else:
                config[key] = dict(config.get(key, {}), enabled=True, updated=int(time.time()))
                if key == 'cursor':
                    m.set_pref('source', digest)
                else:
                    config[key]['archive'] = digest
        m.set_pref('official', config)
        m.set_pref('repos', repos)
        m.load()
        current = self.sources()
        for key in promotions:
            cache[key]['base'] = fingerprint(current[key])
            cache[key].pop('archive')
        m.set_pref('skills.check', cache)

    def apply(self, req):
        m = self.m
        action = req.get('action')
        selections = req.get('choices')
        if self.running or action not in ('update', 'rollback'):
            raise ValueError('请等待检查完成并选择有效操作')
        if not isinstance(selections, list) or not all(isinstance(x, dict) for x in selections):
            raise ValueError('无效清单')
        m.selected([x.get('key') for x in selections])
        with (m.root/'manage.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            m.load()
            report, choices = self.report()
            if req.get('revision') != report['revision']:
                raise ValueError('安装清单已变化，请刷新后重试')
            changes, promotions, verified = [], {}, set()
            for selection in selections:
                if selection['key'] not in choices:
                    raise ValueError('未知安装项')
                scope, path, old, target, history, archive, blocked = choices[selection['key']]
                new = target if action == 'update' else history.get(selection.get('hash'))
                if (blocked or not path or not new or new['hash'] != selection.get('hash')
                        or not path.is_symlink() or path.readlink() != m.link_target(old)):
                    raise ValueError('版本或安装入口已变化，请刷新后重试')
                if action == 'update':
                    m.materialize(new, archive)
                    if archive:
                        promotions[origin(old)] = archive.name
                for row in (old, new):
                    if row['hash'] not in verified:
                        m.validate_object(row)
                        verified.add(row['hash'])
                changes.append((scope, path, old, new))
            promote = (lambda: self.promote(promotions)) if promotions else None
            return m.commit_changes(changes, action, promote)

    def handle(self, action, req):
        with self.m.lock:
            if action in ('check', 'auto'):
                self.start(action == 'auto')
            elif action == 'settings' and isinstance(req.get('auto'), bool):
                with self.m.db:
                    self.m.set_pref('skills.auto', req['auto'])
            elif action == 'apply':
                return self.apply(req)
            elif action != 'status':
                raise ValueError('无效的技能更新操作')
            return self.report()[0]
