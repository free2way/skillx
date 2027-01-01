"""Build the Chinese index and the offline payload from a Cursor marketplace checkout."""
import hashlib
import os
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile

from adapter.build import adapt_skills, table

ROOT = Path(__file__).resolve().parent
REMOTE = 'https://github.com/cursor/plugins.git'
NAME = re.compile('[a-z0-9][a-z0-9_-]{0,100}')
SLUG = re.compile('(?:third_party/)?[a-z0-9][a-z0-9_-]{0,100}')
CATEGORIES = ['开发工具', '代码质量', '设计创意', '办公协作', '学习成长', '其他']


def category(p, n):
    if n.startswith('principle-') or p == 'teaching' or n in ('teach', 'how', 'why', 'bro', 'reframe', 'reflect', 'recall', 'poteto-help', 'continual-learning'):
        return '学习成长'
    if p in ('grok-voice', 'docs-canvas') or n in ('build-figma','make-bot-ui','control-ui','ketchup-video','pr-review-canvas'):
        return '设计创意'
    if p.startswith('google-') or p in ('redocly','prosocial') or n in ('technical-writing','unslop','ketchup','weekly-review','what-did-i-get-done','get-pr-comments','show-me-your-work'):
        return '办公协作'
    if p in ('gopuff','morpho','x-money','x','tailscale'):
        return '其他'
    if p == 'thermos' or re.search('review|lint|test|verification|verify|errors|correct|benchmark|blast-radius|tdd|no-|deslop|interrogate|best-practices', n):
        return '代码质量'
    return '开发工具'


def git(folder, *args):
    return subprocess.check_output(['git', '-c', 'core.hooksPath=/dev/null', '-C', str(folder), *args], text=True, timeout=150,
                                   env=dict(os.environ,GIT_TERMINAL_PROMPT='0')).strip()


def fetch(dest):
    with tempfile.TemporaryDirectory() as tmp:
        src = Path(tmp) / 'upstream'
        git(tmp, 'clone', '--depth=1', '--filter=blob:none', '--sparse', REMOTE, str(src))
        paths = git(src, 'ls-tree', '-r', '--name-only', 'HEAD').splitlines()
        plugins = {m[1] for path in paths if (m := re.fullmatch('((?:third_party/)?[a-z0-9_-]+)/skills/[^/]+/SKILL.md', path))}
        if not plugins:
            raise ValueError('上游没有标准技能目录')
        git(src,'sparse-checkout','set','.cursor-plugin','third_party',*sorted(plugins))
        return build(src, dest)


def build(src, dest):
    commit = git(src, 'rev-parse', 'HEAD')
    market = json.loads((src / '.cursor-plugin/marketplace.json').read_text())
    labels = {k: (v, d) for k,v,d in (line.split('\t') for line in (ROOT/'labels.tsv').read_text().splitlines())}
    labels.update(table('skills'))
    items = []
    dest.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest/'skills.zip', 'w', zipfile.ZIP_DEFLATED) as z, tempfile.TemporaryDirectory() as temp:
        for plug in market['plugins']:
            folder = plug['source']
            if not SLUG.fullmatch(folder):
                continue
            p = folder.split('/')[-1]
            base = src/folder
            if not (base/'skills').is_dir():
                continue
            if base.is_symlink() or (base/'skills').is_symlink() or not base.resolve().is_relative_to(src.resolve()):
                raise ValueError('拒绝链接目录 '+folder)
            if any(f.is_symlink() for f in base.rglob('*')):
                raise ValueError('插件中含符号链接 '+folder)
            info = json.loads((base/'.cursor-plugin/plugin.json').read_text())
            extra = [label for path,label in [('mcp.json','MCP'),('hooks','Hooks'),('agents','子代理'),('rules','规则')] if (base/path).exists()]
            stage = Path(temp)/folder
            for name in ['skills','agents','docs','LICENSE','README.md','scripts','references','assets']:
                f = base/name
                if f.is_dir():
                    shutil.copytree(f, stage/name)
                elif f.is_file():
                    stage.mkdir(parents=True,exist_ok=True)
                    shutil.copyfile(f, stage/name)
            if p=='pstack':
                adapt_skills(stage)
                # These instructions run as skills. Standalone role registration is separate.
                help_path = stage/'skills/setup-pstack/SKILL.md'
                help_path.write_text(help_path.read_text().split('# 配置与诊断')[0]+
                    '# 配置与诊断\n通过 skillX 安装时默认沿用宿主模型。按当前会话核对工具与代理角色，缺少原生角色时按平台约定回退。不要改动独立版 pstack 或 Cursor 配置。\n')
            group = []
            for skill in sorted((stage/'skills').glob('*/SKILL.md')):
                name = skill.parent.name
                if not NAME.fullmatch(name):
                    raise ValueError(name)
                raw = skill.read_text()
                title, desc = labels.get(name, (name,plug.get('description') or '上游新增技能，中文说明待补充。'))
                if p!='pstack':
                    if not raw.startswith('---\n') or '\n---\n' not in raw[4:]:
                        raise ValueError('技能缺少标准元数据 '+name)
                    header, body = raw[4:].split('\n---\n',1)
                    if 'disable-model-invocation: true' in header and not (skill.parent/'agents/openai.yaml').exists():
                        (skill.parent/'agents').mkdir(exist_ok=True)
                        (skill.parent/'agents/openai.yaml').write_text('policy:\n  allow_implicit_invocation: false\n')
                    if name not in labels:
                        raw = re.sub('(?m)^name:.*$', 'name: '+name, raw, count=1)
                    else:
                        manual = 'disable-model-invocation: true\n' if 'disable-model-invocation: true' in header else ''
                        raw = '---\nname: '+name+'\ndescription: '+json.dumps(title+'。'+desc,ensure_ascii=False)+'\n'+manual+'---\n'+body
                    head, body = raw[4:].split('\n---\n',1)
                    skill.write_text('---\n'+head+'\n---\n\n默认使用简体中文。按当前平台提供的工具和用户授权范围执行。下文提及的 Cursor 专用能力、外部服务和代理如不可用，说明限制。涉及推送、发布、写入外部服务或删除时必须先确认相应授权。\n\n'+body)
                if len(skill.read_bytes())>23500:
                    head, instructions=skill.read_text()[4:].split('\n---\n',1)
                    (skill.parent/'full-guide.md').write_text(instructions)
                    skill.write_text('---\n'+head+'\n---\n\n先阅读同目录的 [完整操作指南](full-guide.md)，再按其中的说明执行。默认使用简体中文，并遵循当前平台和用户的授权范围。\n')
                deps = []
                if 'MCP' in extra:
                    deps.append('插件提供 MCP 服务，使用相关工具需另行连接并授权。')
                if 'Hooks' in extra:
                    deps.append('插件包含 Hooks 自动钩子。本工具不载入钩子，自动循环等行为可能不可用。')
                if '子代理' in extra:
                    deps.append('插件带有子代理。仅注册技能，使用宿主现有角色或按说明手动分步执行。')
                if p=='pstack':
                    deps.append('包含中文平台适配和关联资料。可按需启用单项，也可选择完整 pstack 套件。')
                if p in ('docs-canvas','pr-review-canvas','continual-learning') or 'skills-cursor' in raw:
                    deps.append('依赖 Cursor 专用环境，其他平台只能使用部分指引。')
                if (skill.parent/'scripts').exists() or (stage/'scripts').exists():
                    deps.append('包含辅助脚本。安装时不会运行脚本，请在使用前检查。')
                if 'gh ' in raw:
                    deps.append('涉及 GitHub CLI，需安装 gh 并登录。')
                if 'playwright' in raw.lower():
                    deps.append('浏览器验收可能需要 Playwright。')
                if name=='build-figma':
                    deps.append('需连接 Figma MCP，另需 figma-design-to-code 和 cursor-team-kit 的界面验收工具。')
                if name in ('dyl-ready-pr','dyl-review'):
                    deps.append('深度评审还需 thermos 的原生子代理。')
                references={
                    'build-figma':['cursor-team-kit/verify-this','cursor-team-kit/control-ui'],
                    'dyl-mode':['pstack/setup-pstack','cursor-team-kit/control-ui','cursor-team-kit/deslop','cursor-team-kit/verify-this'],
                    'dyl-ready-pr':['pstack/setup-pstack','cursor-team-kit/control-ui','cursor-team-kit/verify-this','cursor-team-kit/deslop'],
                    'dyl-review':['pstack/setup-pstack'],
                }.get(name,[])
                group.append(dict(id=p+'/'+name,plugin=p,source=folder,name=name,title=title,desc=desc,
                                  category=category(p,name),version=info.get('version','未标注'),
                                  license=info.get('license','见源文件'),components=extra,needs=deps,related=references))
            fingerprint=hashlib.sha256()
            for f in sorted(stage.rglob('*')):
                if not f.is_file():
                    continue
                key = p+'/'+f.relative_to(stage).as_posix()
                data=f.read_bytes()
                fingerprint.update(key.encode()+b'\0'+hashlib.sha256(data).digest()+bytes([bool(f.stat().st_mode & 0o111)]))
                z.write(f,key)
            for row in group:
                row['hash']=fingerprint.hexdigest()
            items.extend(group)
        if len(set(x['id'] for x in items))!=len(items) or not items:
            raise ValueError('上游技能标识有冲突')
    catalog={'commit':commit,'items':items,'sha256':hashlib.sha256((dest/'skills.zip').read_bytes()).hexdigest()}
    from mcp import presets
    if (src/'third_party').is_dir():
        presets(src,dest/'mcp.json',commit)
        catalog['mcpSha256']=hashlib.sha256((dest/'mcp.json').read_bytes()).hexdigest()
    (dest/'catalog.json').write_text(json.dumps(catalog,ensure_ascii=False,indent=1))
    return catalog


if __name__ == '__main__':
    import sys
    result = build(Path(sys.argv[1]),ROOT/'data') if len(sys.argv)>1 else fetch(ROOT/'data')
    print(result['commit'],len(result['items']))
