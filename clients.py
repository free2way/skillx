"""Ask local clients to enumerate a skill in a disposable profile, without a prompt."""
import json
import os
from pathlib import Path
import re
import select
import signal
import subprocess
import tempfile
import time

from manager import GLOBAL, PROJECT

CLIENTS = {
    'codex': ('Codex', 'codex', 'Codex.app'),
    'agy': ('Antigravity', 'agy', 'Antigravity.app'),
    'cursor': ('Cursor', 'cursor-agent', 'Cursor.app'),
    'claude': ('Claude Code', 'claude', 'Claude.app'),
}
BIN = ('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin')
ARGS = {
    'codex': ['app-server'],
    'claude': ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json',
               '--verbose', '--tools', '', '--strict-mcp-config'],
    'agy': ['acp', '--disable-telemetry'],
    'cursor': ['acp'],
}


def executable(home, name):
    # Never search the selected project or an inherited relative PATH.
    roots = [home/'.local/bin', *map(Path, BIN)]
    paths = [d/name for d in roots]
    if name == 'codex':
        paths.extend([Path('/Applications/Codex.app/Contents/Resources/codex'),
                      Path('/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex')])
    if name == 'cursor-agent':
        agent = home/'.local/bin/agent'
        if 'cursor' in str(agent.resolve()).lower():
            paths.append(agent)
    return next((str(p) for p in paths if p.is_file() and os.access(p, os.X_OK)), '')


def messages(process, timeout=9):
    end = time.monotonic() + timeout
    buf = b''
    total = 0
    while total < 2**21:
        ready, _, _ = select.select([process.stdout], [], [], max(0, end-time.monotonic()))
        if not ready:
            raise TimeoutError
        block = os.read(process.stdout.fileno(), 65536)
        if not block:
            return
        total += len(block)
        buf += block
        while b'\n' in buf:
            line, buf = buf.split(b'\n', 1)
            try:
                item = json.loads(line)
            except (ValueError, UnicodeError):
                continue
            if isinstance(item, dict):
                yield item


def exchange(process, host, project, skill, name):
    def send(**obj):
        process.stdin.write(json.dumps(obj).encode() + b'\n')

    if host == 'codex':
        send(method='initialize', id=1, params=dict(clientInfo=dict(name='skillx', title='skillX', version='0.10.1')))
    elif host == 'claude':
        send(type='control_request', request_id='s', request=dict(subtype='initialize', hooks={}))
    else:
        send(jsonrpc='2.0', method='initialize', id=1, params=dict(protocolVersion=1, clientCapabilities={}))
    for msg in messages(process):
        if msg.get('error'):
            if re.search('authenticat|log.?in|sign.?in|unauthorized', str(msg['error']), re.I):
                return 'auth', '隔离环境需要登录，未使用现有凭据'
            return 'unknown', '接口拒绝请求，请检查客户端版本'
        if host == 'claude':
            reply = msg.get('response', {})
            if msg.get('type') != 'control_response' or reply.get('request_id') != 's':
                continue
            commands = reply.get('response', {}).get('commands')
            if isinstance(commands, list):
                if any(c.get('name') == name for c in commands):
                    return 'found', 'Claude Code 命令列表包含 /'+name
                return 'absent', '命令列表未返回此名称，可能禁止手动调用'
        elif host == 'codex':
            if msg.get('id') == 1:
                send(method='initialized', params={})
                send(method='skills/list', id=2, params=dict(cwds=[str(project)], forceReload=True))
            elif msg.get('id') == 2:
                for group in msg['result']['data']:
                    if group['cwd'] != str(project):
                        continue
                    for entry in group['skills']:
                        if entry['name'] == name and Path(entry['path']).resolve() == skill.resolve():
                            if entry.get('enabled') is False:
                                return 'absent', '客户端已禁用此技能'
                            return 'found', 'skills/list 返回相同名称和文件路径'
                    return 'absent', 'skills/list 未返回该文件，请检查技能格式'
        elif msg.get('id') == 1:
            send(jsonrpc='2.0', method='session/new', id=2, params=dict(cwd=str(project), mcpServers=[]))
        elif msg.get('method') == 'session/update':
            update = msg['params']['update']
            if update.get('sessionUpdate') == 'available_commands_update':
                if any(c['name'].removeprefix('/') == name for c in update['availableCommands']):
                    return 'found', 'ACP 命令列表包含 /'+name
                return 'absent', 'ACP 命令列表未列出此技能'
    return 'unknown', '客户端未提供可核对的列表'


def probe(home, host, scope, name, content):
    _, binary, app = CLIENTS[host]
    path = executable(home, binary)
    if not path:
        installed = any((base/app).exists() for base in (Path('/Applications'), home/'Applications'))
        return 'missing', ('检测到桌面应用，' if installed else '')+'未找到 '+binary+' 命令'
    header = content.decode('utf-8-sig').replace('\r\n', '\n').split('\n---\n', 1)[0]
    if re.search(r'(?im)^\s*["\x27]?(hooks|mcpServers)["\x27]?\s*:', header):
        return 'unknown', '声明了钩子或服务，已跳过客户端加载'
    try:
        with tempfile.TemporaryDirectory(prefix='skillx-check-') as tmp:
            root = Path(tmp).resolve()
            project = root/'workspace'
            project.mkdir()
            (root/'.codex').mkdir()
            skill = root/'package'/name/'SKILL.md'
            skill.parent.mkdir(parents=True)
            skill.write_bytes(content)
            base = project/PROJECT[scope] if scope in PROJECT else root/GLOBAL[scope]
            base.mkdir(parents=True)
            (base/name).symlink_to(skill.parent)
            env = dict(HOME=str(root), PATH=':'.join(BIN), XDG_CONFIG_HOME=str(root/'.config'),
                       CODEX_HOME=str(root/'.codex'), CLAUDE_CONFIG_DIR=str(root/'.claude'),
                       CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC='1', DISABLE_AUTOUPDATER='1',
                       OPENAI_BASE_URL='http://127.0.0.1:1', ANTHROPIC_BASE_URL='http://127.0.0.1:1')
            with subprocess.Popen([path, *ARGS[host]], env=env, cwd=project, stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                  bufsize=0, start_new_session=True) as proc:
                try:
                    return exchange(proc, host, project, skill, name)
                finally:
                    try:
                        os.killpg(proc.pid, signal.SIGTERM)
                        proc.wait(timeout=1)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
    except TimeoutError:
        return 'unknown', '等待客户端列表超时'
    except (OSError, KeyError, ValueError, TypeError, AttributeError, subprocess.SubprocessError):
        return 'unknown', '无法读取客户端列表，请检查命令行版本'
