"""Fixed vendor identities, immutable snapshots and user-confirmed updates."""
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import secrets
import tempfile
import time

from catalog import ROOT, fetch
from github_archive import checkout_zip
from repositories import create_archive

VENDORS={
    'openai':('OpenAI','openai/skills','skills/.curated','Codex 工作流、设计交付、浏览器测试与部署'),
    'anthropics':('Anthropic','anthropics/skills','skills','文档与演示制作、创意设计和开发工具'),
    'google-gemini':('Google Gemini','google-gemini/gemini-skills','skills','Gemini API、多模态应用与检索增强生成'),
    'vercel-labs':('Vercel','vercel-labs/agent-skills','skills','React、Next.js 性能优化与前端部署'),
    'cloudflare':('Cloudflare','cloudflare/skills','skills','Workers、边缘计算、网络与智能体开发'),
    'supabase':('Supabase','supabase/agent-skills','skills','PostgreSQL 优化与后端服务集成'),
    'google':('Google','google/skills','','Google Cloud、数据分析、广告和应用服务'),
    'microsoft':('Microsoft','microsoft/skills','','Azure、Copilot、Microsoft 365 与多语言 SDK'),
}
LABELS=json.loads((ROOT/'data/official-zh.json').read_text())
INDEX=ROOT/'data/official-index.json'
CURSOR=('Cursor','cursor/plugins','','工程工作流、代码评审、办公与学习套件')


def category(name):
    for label,expr in [('办公协作','^(pdf|xlsx|docx|pptx|notion|wiki-|linear|doc-|internal-comms|teams-|slack-to|m365-)'),
        ('设计创意','figma|design|art$|canvas|brand-|theme-|video|gif-|speech$|ui-|podcast|hatch-pet'),
        ('代码质量','test|diagnos|troubleshoot|security|audit|review|best-practices|optimization|gh-fix|playwright|observability'),
        ('学习成长','guide|docs|onboarding|basics|quickstart|learning')]:
        if re.search(expr,name):
            return label
    return '开发工具'


def select(scan):
    # Prefer product skills over plugin copies at Google, canonical plugin paths at Microsoft.
    buckets=defaultdict(list)
    for row in scan['items']:
        buckets[row['name'].casefold()].append(row)
    unique=[]
    for rows in buckets.values():
        rows.sort(key=lambda r:(not r['path'].startswith(('skills/','.github/plugins/')),r['path']))
        unique.append(dict(rows[0],aliases=[r['path'] for r in rows[1:]]))
    return unique


def build(key,dest,commit=''):
    label,repo,folder,summary=VENDORS[key]
    scan=checkout_zip(dict(repo=repo,folder=folder,branch=commit),dest,None,official=True)
    rows=select(scan)
    plugin='official-'+key
    create_archive(scan,[r['index'] for r in rows],dest,plugin,individual=True)
    (dest/'preview.zip').unlink()
    byname={r['name']:r for r in rows}
    catalog=dest/'catalog.json'
    meta=json.loads(catalog.read_text())
    meta.update(vendor=key,skipped=scan['skipped'],duplicates=len(scan['items'])-len(rows))
    for item in meta['items']:
        name=item['name']
        src=byname[name]
        desc=LABELS.get(key+'/'+name)
        flags=src['requirements']
        needs=[]
        if '脚本' in flags:
            needs.append('含辅助脚本或可执行文件，首次调用前请检查内容与运行环境。')
        if flags:
            needs.append('原文或文件中检测到 '+'、'.join(flags)+'。请结合上游说明确认运行条件。')
        item.pop('custom')
        item.update(vendor=key,publisher=label,title=name,original=item['desc'],translated=bool(desc),
                    desc=desc or (label+' 新增技能，中文介绍待补充。'+item['desc']),
                    category=category(name),components=flags,needs=needs,
                    license='查阅上游许可',path=src['path'],aliases=src['aliases'],commit=scan['commit'])
    catalog.write_text(json.dumps(meta,ensure_ascii=False,separators=(',',':')))
    return meta


def snapshot(meta):
    return dict(commit=meta['commit'],skipped=meta.get('skipped',0),duplicates=meta.get('duplicates',0),
                items=[{k:r.get(k) for k in ('name','path','components','aliases','hash')} for r in meta['items']])


def summary_diff(old,new):
    field='name' if 'vendor' in new else 'id'
    oldmap={r[field]:r['hash'] for r in old['items']}
    newmap={r[field]:r['hash'] for r in new['items']}
    return dict(added=sorted(newmap.keys()-oldmap.keys()),removed=sorted(oldmap.keys()-newmap.keys()),
                changed=sorted(n for n in newmap.keys()&oldmap.keys() if newmap[n]!=oldmap[n]))


class Official:
    def __init__(self,m):
        self.m=m
        self.seeds=json.loads(INDEX.read_text())
        self.pending={}

    def load(self):
        from manager import verify
        m=self.m
        self.config=m.pref('official',{})
        self.bundles={}
        if not self.config.get('cursor',{}).get('enabled',True):
            m.byid={}
        for key in VENDORS:
            state=self.config.get(key,{})
            archive=state.get('archive')
            if not archive:
                continue
            if not re.fullmatch('[0-9a-f]{64}',archive):
                raise ValueError('官方缓存路径无效')
            folder=m.root/'sources'/archive
            if hashlib.sha256((folder/'catalog.json').read_bytes()).hexdigest()!=archive:
                raise ValueError('官方目录校验失败')
            bundle=verify(folder)
            plugin='official-'+key
            if bundle['vendor']!=key or any(r.get('vendor')!=key or r['plugin']!=plugin or
                    r['source']!=VENDORS[key][1] for r in bundle['items']):
                raise ValueError('官方来源标识不一致')
            self.bundles[key]=bundle
            if state['enabled']:
                m.archives[plugin]=folder
                for r in bundle['items']:
                    text=LABELS.get(key+'/'+r['name'],r['desc'])
                    m.byid[r['id']]=dict(r,desc=text)

    def current(self,key):
        if key=='cursor':
            return self.m.data
        return self.bundles.get(key,self.seeds[key])

    def listing(self):
        results=[]
        for key,(name,repo,folder,desc) in {'cursor':CURSOR,**VENDORS}.items():
            state=self.config.get(key,{})
            current=self.current(key)
            results.append(dict(key=key,name=name,repo=repo,desc=desc,commit=current['commit'],
                count=len(current['items']),duplicates=current.get('duplicates',0),skipped=current.get('skipped',0),
                enabled=state.get('enabled',key=='cursor'),cached=key=='cursor' or key in self.bundles,
                locked=state.get('locked',False),updated=state.get('updated',0)))
        return results

    def browse(self,key):
        rows=[]
        for r in self.current(key)['items']:
            n=r['name']
            rows.append(dict(name=n,desc=LABELS.get(key+'/'+n,r.get('desc','中文介绍待补充')),
                path=r.get('path') or r['source']+'/skills/'+n+'/SKILL.md',components=r['components'],
                aliases=r.get('aliases',[])))
        return rows

    def save(self,key,change):
        m=self.m
        prior=self.config
        if m.pref('official',{})!=prior:
            raise ValueError('其他窗口已更改来源，请重启后重试')
        try:
            with m.db:
                if key=='cursor' and 'archive' in change:
                    m.set_pref('source',change.pop('archive'))
                m.set_pref('official',{**prior,key:{**prior.get(key,{}),**change}})
                m.load()
        except BaseException:
            m.load()
            raise
        return {'ok':True}

    def store(self,key,folder):
        from manager import verify
        verify(folder)
        target=self.m.root/'sources'/hashlib.sha256((folder/'catalog.json').read_bytes()).hexdigest()
        target.parent.mkdir(exist_ok=True)
        if not target.exists():
            folder.rename(target)
        verify(target)
        return self.save(key,dict(enabled=True,archive=target.name,updated=int(time.time())))

    def handle(self,mode,req):
        key=req['key']
        if key!='cursor' and key not in VENDORS:
            raise ValueError('未知官方来源')
        m=self.m
        with m.lock:
            now=time.monotonic()
            for token,(stamp,tmp,_,_) in list(self.pending.items()):
                if now-stamp>600:
                    tmp.cleanup()
                    del self.pending[token]
            current=self.current(key)
            state=self.config.get(key,{})
            if req.get('commit')!=current['commit']:
                raise ValueError('目录已变化，请刷新')
            if mode=='browse':
                return self.browse(key)
            if mode=='lock':
                return self.save(key,dict(locked=not state.get('locked',False)))
            if mode=='disable':
                return self.save(key,dict(enabled=False))
            if mode=='enable' and (key=='cursor' or key in self.bundles):
                return self.save(key,dict(enabled=True))
            if mode not in ('enable','check','apply'):
                raise ValueError('不支持的来源操作')
            if mode!='enable' and (state.get('locked') or not state.get('enabled',key=='cursor')):
                raise ValueError('请先启用来源并解除版本锁定')
            if mode=='apply':
                entry=self.pending.pop(req['ticket'],None)
                if not entry:
                    raise ValueError('确认已过期，请重新检查')
                _,tmp,vendor,rev=entry
                with tmp:
                    if vendor!=key or rev!=m.revision:
                        raise ValueError('来源状态已改变，请重新检查')
                    return self.store(key,Path(tmp.name))
            rev=m.revision
        tmp=tempfile.TemporaryDirectory(dir=m.root)
        try:
            folder=Path(tmp.name)
            new=fetch(folder) if key=='cursor' else build(key,folder,current['commit'] if mode=='enable' else '')
            with m.lock:
                if rev!=m.revision:
                    raise ValueError('来源已更改，请重试')
                if mode=='enable':
                    if snapshot(new)!=current:
                        raise ValueError('下载结果与内置快照不一致，未启用')
                    return self.store(key,folder)
                if current['commit']==new['commit'] and not summary_diff(current,new)['changed']:
                    return {'same':True}
                ticket=secrets.token_hex(16)
                self.pending[ticket]=(time.monotonic(),tmp,key,rev)
                tmp=None
                return dict(ticket=ticket,commit=new['commit'],**summary_diff(current,new))
        finally:
            if tmp is not None:
                tmp.cleanup()
