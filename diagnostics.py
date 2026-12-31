"""Local dependency inventory, client discovery and short-lived repair plans."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time
import zipfile

from clients import BIN, CLIENTS, executable, probe
from manager import GLOBAL, PROJECT
from repositories import requirements

# Only literal package names are passed to Homebrew. Repository text is never a command.
FORMULAE = dict(git='git', gh='gh', python3='python', node='node', npm='node', npx='node',
                jq='jq', uv='uv', ffmpeg='ffmpeg', rg='ripgrep', pnpm='pnpm', bun=None,
                go='go', ruby='ruby', pandoc='pandoc', pdftoppm='poppler', tesseract='tesseract',
                curl='curl', deno='deno', yarn='yarn', aws='awscli', az='azure-cli',
                kubectl='kubernetes-cli', docker=None, gcloud=None, wrangler=None, vercel=None,
                bash=None, sh=None, pwsh=None, dotnet=None, pip=None, java=None, cargo=None)
COMMAND = re.compile(r'(?:^\s*(?:\$\s+)?|`|&&\s*)('+'|'.join(FORMULAE)+r')(?=[ \t]|`|$)', re.M)
INTERPRETERS = {'.py':'python3', '.sh':'sh', '.js':'node', '.mjs':'node', '.cjs':'node', '.ps1':'pwsh', '.rb':'ruby'}


def inspect_package(m, row):
    folder = m.archives.get(row['plugin'], m.src)
    prefix = row['plugin']+'/skills/'+row['name']+'/'
    try:
        with zipfile.ZipFile(folder/'skills.zip') as z:
            files = [f[len(prefix):] for f in z.namelist() if f.startswith(prefix)]
            content = z.read(prefix+'SKILL.md')
            text = content.decode('utf-8-sig').replace('\r\n','\n')
    except (KeyError, UnicodeError, zipfile.BadZipFile) as exc:
        raise ValueError('无法读取技能包，请重新同步来源') from exc
    header, sep, _ = text[4:].partition('\n---\n')
    name = re.search(r'(?m)^name:[ \t]*([^\n]+)', header)
    if not (text.startswith('---\n') and sep and name and name[1].strip(" \"'")==row['name']
            and re.search(r'(?m)^description:\s*\S',header)):
        raise ValueError('SKILL.md 缺少有效的名称或介绍，请检查上游文件')
    tools = set(COMMAND.findall(re.sub(r'(?m)^\s*```[^\n]*', '', text)))
    if any('GitHub CLI' in note for note in row['needs']) or 'GitHub CLI' in text:
        tools.add('gh')
    interpreters = {INTERPRETERS[Path(f).suffix] for f in files if Path(f).suffix in INTERPRETERS}
    flags = set(row['components']) | set(requirements(text, bool(interpreters)))
    deps = []
    brew = next((p for p in ('/opt/homebrew/bin/brew','/usr/local/bin/brew') if os.access(p, os.X_OK)), '')
    for tool in sorted(tools | interpreters):
        path = executable(m.home, tool)
        deps.append(dict(name=tool, path=path, reason='脚本运行环境' if tool in interpreters else '技能说明中提及',
                         package=FORMULAE[tool] if brew and not path else None))
    notes = []
    if 'gh' in tools:
        notes.append('GitHub CLI 需自行登录，可用 gh auth status 核实。')
    if '凭据' in flags:
        notes.append('涉及凭据，需在相应服务中确认授权。')
    if '脚本' in flags or any('辅助脚本' in x for x in row['needs']):
        notes.append('请检查脚本所需的第三方库及版本。检测不会运行脚本。')
    if 'CLI' in flags and not tools:
        notes.append('提及命令行工具，请对照上游说明确认工具名称。')
    special = sorted(flags & {'Codex 工具','Claude 工具','Cursor 工具','钩子','Hooks','规则','子代理'})
    if special:
        notes.append('涉及'+'、'.join(special)+'，请在客户端确认相关能力。')
    services = set(re.findall(r'\bmcp__([a-zA-Z0-9_-]{1,80}?)__', text))
    if 'MCP' in row['components'] and not services and not row.get('vendor'):
        services.add(row['plugin'])
    return content, deps, notes, sorted(services), 'MCP' in flags or bool(services), brew


def mcp_state(m, host, project, expected):
    try:
        active = set()
        for base in (['', project] if project else ['']):
            for item in m.mcp.listing(host, base)['items']:
                if item['status'] in ('active', 'external'):
                    active.add(item['name'].casefold())
        if not expected:
            return f'MCP · 找到 {len(active)} 个配置，需核对服务名'
        missing = [x for x in expected if x.casefold() not in active]
        if missing:
            return 'MCP · 未找到启用的同名配置 '+', '.join(missing)
        return 'MCP · 同名配置存在，连接待测试'
    except (OSError, ValueError, TypeError, KeyError):
        return 'MCP · 无法读取配置，请先检查文件'


def entry(m, scope, row, verified):
    folder, _ = m.target(scope)
    path = folder/row['name']
    records = m.records(scope)
    state = m.status(row, scope, records)
    status = state['state']
    if status == 'free':
        return 'missing', '尚未安装', True
    if status == 'managed' and state['update']:
        return 'blocked', '本地版本较旧，请先在可用更新中确认', False
    if status in ('managed', 'changed'):
        if status == 'changed':
            if os.path.lexists(path) or json.loads(records[row['name']]['info'])['hash'] != row['hash']:
                return 'blocked', '入口或版本已改变，已保护', False
        if row['hash'] not in verified:
            m.validate_object(row)
            verified.add(row['hash'])
        if status == 'changed':
            return 'broken', '入口丢失，原文件完整', True
        return 'ok', '已安装，文件校验通过', False
    return 'blocked', '其他来源或外部入口，已保护', False


def location(m, host, project, row):
    scope = ({'codex':'project','agy':'project','cursor':'projectCursor','claude':'projectClaude'}[host]
             if project else host)
    if host == 'claude' or scope == 'project':
        return scope
    shared = 'project' if project else 'both'
    for candidate in (scope, shared):
        folder, _ = m.target(candidate)
        if row['name'] in m.records(candidate) or os.path.lexists(folder/row['name']):
            return candidate
    return scope


def inventory(m, host, project, row, verified):
    result = dict(host=host, title=CLIENTS[host][0], scope='', path='', related=[], fixes=[])
    try:
        scope = location(m, host, project, row)
        path = ('项目/' + PROJECT[scope] if project else '~/' + GLOBAL[scope])
        result.update(scope=scope, path=path)
        state, detail, fix = entry(m, scope, row, verified)
        result.update(state=state, detail=detail)
        if fix:
            result['fixes'].append(row['id'])
        for sid in row['related']:
            other = m.byid.get(sid)
            if not other:
                result['related'].append(sid+' · 来源不可用')
                continue
            other_scope = location(m, host, project, other)
            status, note, can_fix = entry(m, other_scope, other, verified)
            result['related'].append(other['name']+' · '+note)
            if can_fix and other_scope == scope and state != 'blocked':
                result['fixes'].append(sid)
    except (OSError, ValueError, RuntimeError):
        result.update(state='blocked',detail='文件缺失、被改动或路径异常，已保护', fixes=[])
    return result


def install_tool(brew, package, home):
    env = dict(PATH=':'.join(BIN), HOME=str(home), HOMEBREW_NO_AUTO_UPDATE='1', HOMEBREW_NO_ANALYTICS='1',
               HOMEBREW_NO_INSTALL_CLEANUP='1', NONINTERACTIVE='1')
    try:
        p = subprocess.run([brew,'install','--formula',package], env=env, cwd='/',
                           stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=300)
    except subprocess.TimeoutExpired as exc:
        raise ValueError('Homebrew 安装超时，请复检或在终端查看进度') from exc
    if p.returncode:
        raise ValueError('安装失败，请在终端检查 brew install --formula '+package)


class Diagnostics:
    def __init__(self, manager):
        self.m = manager
        self.plans = {}
        self.gate = threading.BoundedSemaphore(2)

    def save(self, plan):
        key = secrets.token_urlsafe(24)
        now = time.monotonic()
        self.plans = {k:v for k,v in self.plans.items() if v[0] > now}
        while len(self.plans) >= 256:
            self.plans.pop(next(iter(self.plans)))
        self.plans[key] = (now+600, plan)
        return key

    def validate(self, req):
        m = self.m
        project = req.get('project','')
        if project and (not m.project or project != str(m.project)):
            raise ValueError('项目已变化，请重新检测')
        if req['revision'] != m.revision or req['id'] not in m.byid:
            raise ValueError('目录已变化，请刷新后重新检测')
        return m.byid[req['id']], project

    def check(self, req):
        m = self.m
        with m.lock:
            row, project = self.validate(req)
            content, deps, notes, services, mcp, brew = inspect_package(m,row)
            verified = set()
            platforms = [inventory(m, host, project, row, verified) for host in CLIENTS]
            if mcp:
                for item in platforms:
                    item['mcp'] = mcp_state(m,item['host'],project,services)
        with ThreadPoolExecutor(max_workers=4) as pool:
            futures = [(item,pool.submit(probe,m.home,item['host'],item['scope'],row['name'],content))
                       for item in platforms if item['scope']]
            for item,future in futures:
                item['result'],item['evidence'] = future.result()
        with m.lock:
            self.validate(req)
            base = dict(id=row['id'], revision=m.revision, project=project)
            for item in platforms:
                if not item['scope']:
                    item.update(result='unknown',evidence='路径异常，已跳过加载')
                if item['fixes'] and item['result'] != 'absent':
                    item['ticket'] = self.save(dict(**base,host=item['host'],scope=item['scope'],fixes=item['fixes']))
            for dep in deps:
                if dep['package']:
                    dep['ticket'] = self.save(dict(**base,tool=dep['name'],brew=brew))
        return dict(platforms=platforms, deps=deps, notes=notes, mcp=mcp, checked=int(time.time()))

    def repair(self, ticket):
        m = self.m
        with m.lock:
            expires, plan = self.plans.pop(ticket, (0,None))
            if time.monotonic() >= expires:
                raise ValueError('修复方案已过期，请重新检测')
            row, project = self.validate(plan)
            if 'tool' not in plan:
                current = inventory(m,plan['host'],project,row,set())
                if current['scope'] != plan['scope'] or current['fixes'] != plan['fixes']:
                    raise ValueError('安装状态已变化，请重新检测')
                return m.apply(plan['scope'],'install',plan['fixes'],m.revision,repair=True)
            _,deps,_,_,_,brew = inspect_package(m,row)
            package = next((d['package'] for d in deps if d['name']==plan['tool']),None)
            if not package or brew != plan['brew']:
                raise ValueError('依赖状态已变化，请重新检测')
        install_tool(brew,package,m.home)
        with m.lock, m.db:
            m.db.execute('INSERT INTO events(created,scope,action,items) VALUES(?,?,?,?)',
                         (int(time.time()),'Homebrew','repair',package))
        return dict(count=1)

    def handle(self, route, req):
        if not self.gate.acquire(blocking=False):
            raise ValueError('已有检测或修复正在进行，请稍后重试')
        try:
            if route == '/api/check':
                return self.check(req)
            return self.repair(req['ticket'])
        finally:
            self.gate.release()
