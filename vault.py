"""Credentials are purpose-bound. The UI and SQLite only see metadata."""
import json
import re
import secrets
import sys
from pathlib import Path

SERVICE='local.skillx.credentials.v1'
ID=re.compile(r'[0-9a-f]{32}')


def keychain(action, uid, value=None):
    import Security as S
    from Foundation import NSData
    query={S.kSecClass:S.kSecClassGenericPassword,S.kSecAttrService:SERVICE,S.kSecAttrAccount:uid}
    if action=='get':
        status,result=S.SecItemCopyMatching({**query,S.kSecReturnData:True,S.kSecMatchLimit:S.kSecMatchLimitOne},None)
        if status==0:
            return json.loads(bytes(result))
    elif action=='delete':
        status=S.SecItemDelete(query)
        if status==S.errSecItemNotFound:
            return
    else:
        payload=json.dumps(value).encode()
        attrs={S.kSecValueData:NSData.dataWithBytes_length_(payload,len(payload))}
        if action=='add':
            status,_=S.SecItemAdd({**query,**attrs,S.kSecAttrLabel:'skillX · '+value['label']},None)
        else:
            status=S.SecItemUpdate(query,attrs)
    if status!=0:
        raise ValueError('无法访问 skillX 钥匙串项目，请检查授权或重新创建凭据。')


def public(entry):
    return {k:entry[k] for k in ('id','kind','label','url','header')}


def headers(entry,url):
    if entry['kind'] not in ('bearer','api') or url!=entry['url']:
        raise ValueError('凭据仅可用于绑定的 MCP 地址')
    if entry['kind']=='bearer':
        return {'Authorization':'Bearer '+entry['secret']}
    return {entry['header']:entry['secret']}


def bridge_command(uid):
    if not ID.fullmatch(uid):
        raise ValueError('凭据编号无效')
    args=[] if getattr(sys,'frozen',False) else [str(Path(__file__).with_name('desktop.py'))]
    return sys.executable,[*args,'--mcp-bridge',uid]


class Vault:
    def __init__(self,manager):
        self.m=manager
        self.session={}
        self.persistent=False
        if sys.platform=='darwin':
            try:
                import Security
                self.persistent=True
            except ImportError:
                pass

    def items(self):
        return self.m.pref('credentials',{}) if self.persistent else {k:public(v) for k,v in self.session.items()}

    def fetch(self,uid):
        with self.m.lock:
            if uid not in self.items():
                raise ValueError('凭据不可用，请在认证管理中重新选择')
            return keychain('get',uid) if self.persistent else self.session[uid]

    def linked(self,uid):
        rows=self.m.db.execute("SELECT value FROM prefs WHERE key LIKE 'mcp:%'")
        return any(c.get('auth')==uid for row in rows for c in json.loads(row[0]).values())

    def handle(self,action,req):
        from mcp import endpoint
        with self.m.lock,self.m.db:
            entries=self.items()
            if action=='list':
                return dict(persistent=self.persistent,items=[dict(**e,linked=self.linked(e['id'])) for e in entries.values()])
            if action=='add':
                uid=secrets.token_hex(16)
                kind=req['kind']
                label=req['label'].strip()
                if not re.fullmatch(r'[^\x00-\x1f]{1,50}',label) or any(x['label']==label for x in entries.values()):
                    raise ValueError('请输入不重复的名称，最多 50 字')
                if kind not in ('github','bearer','api'):
                    raise ValueError('认证方式不支持')
                url='https://api.github.com' if kind=='github' else endpoint(req['url'].strip())
                if not url.startswith('https://'):
                    raise ValueError('密钥只允许绑定 HTTPS 服务')
                header=req.get('header','').strip() if kind=='api' else 'Authorization'
                if kind=='api' and (not re.fullmatch('[a-zA-Z][a-zA-Z0-9_-]{0,70}',header)
                        or header.lower() in {'authorization','content-length','content-type','transfer-encoding','host','cookie','origin','connection','upgrade','expect','accept','te','trailer','via','referer','user-agent'}
                        or header.lower().startswith(('proxy-','sec-','mcp-','x-forwarded-'))):
                    raise ValueError('请使用有效的 API Key 请求头，例如 X-API-Key')
                meta=dict(id=uid,kind=kind,label=label,url=url,header=header)
            elif action in ('rotate','delete'):
                uid=req['id']
                if uid not in entries:
                    raise ValueError('凭据不存在')
                meta=entries[uid]
            else:
                raise ValueError('未知认证操作')
            if action=='delete':
                if self.linked(uid):
                    raise ValueError('请先编辑关联的 MCP 服务，将认证切换为无或其他凭据。')
                if self.persistent:
                    keychain('delete',uid)
                else:
                    del self.session[uid]
                del entries[uid]
            else:
                token=req['secret'].strip()
                if not re.fullmatch(r'[!-~]{1,4096}',token):
                    raise ValueError('请填写不含空格或换行的有效令牌')
                record=dict(**meta,secret=token)
                if self.persistent:
                    keychain('add' if action=='add' else 'update',uid,record)
                else:
                    self.session[uid]=record
                entries[uid]=meta
            if self.persistent:
                self.m.set_pref('credentials',entries)
            return {'id':uid}
