"""Native macOS window with a private local API. Also hosts the stdio bridge."""
import os
import re
import sys
import threading
from pathlib import Path


def run():
    import objc
    import AppKit as A
    import WebKit as W
    from PyObjCTools import AppHelper
    from server import Manager,service
    from Foundation import NSURL,NSURLRequest,NSObject
    os.environ['PATH']='/opt/homebrew/bin:/usr/local/bin:'+os.environ.get('PATH','/usr/bin:/bin')
    app=A.NSApplication.sharedApplication()
    app.setActivationPolicy_(A.NSApplicationActivationPolicyRegular)
    smoke='--smoke-test' in sys.argv
    if smoke:
        import tempfile
        folder=tempfile.TemporaryDirectory()
        manager=Manager(Path(folder.name))
        from github_archive import context
        assert manager.vault.persistent and context().get_ca_certs()
        assert len(manager.catalog('both')['items'])>=124
        assert len(manager.official.listing())==9
        assert len(manager.official.browse('microsoft'))>=200
        print('Keychain framework, certificates and catalog OK',flush=True)
        if '--check-updates' in sys.argv:
            from updates import Updates, ROOT, VERSION
            assert (ROOT/'macos/update-public.pem').read_bytes().startswith(b'-----BEGIN PUBLIC KEY-----')
            checker=Updates(manager)
            checker.check()
            print('GitHub Releases check:',VERSION,checker.status()['latest'],flush=True)
        if '--check-clients' in sys.argv:
            from clients import CLIENTS, executable
            bin_dir=manager.home/'.local/bin'
            bin_dir.mkdir(parents=True, exist_ok=True)
            for _,binary,_ in CLIENTS.values():
                path=executable(Path.home(),binary)
                if path:
                    (bin_dir/binary).symlink_to(path)
            report=manager.diagnostics.check(dict(id='cursor-team-kit/fix-ci',revision=manager.revision))
            print('Desktop discovery:',[(c['host'],c['result']) for c in report['platforms']],flush=True)
            assert len(report['platforms'])==4 and any(d['name']=='gh' for d in report['deps'])
            card=next(c for c in report['platforms'] if c['host']=='claude')
            if card.get('ticket'):
                manager.diagnostics.repair(card['ticket'])
                assert (manager.home/'.claude/skills/fix-ci/SKILL.md').is_file()
                print('Desktop repair OK',flush=True)
    else:
        manager=Manager()
    bundle=Path(sys.executable).resolve().parents[2] if getattr(sys,'frozen',False) else None
    def restart():
        AppHelper.callAfter(lambda: AppHelper.callLater(0.6,app.terminate_,None))
    http=service(manager,0,bundle=bundle if not smoke else None,restart=restart)
    marker=None
    if bundle and len(sys.argv)>2 and sys.argv[1]=='--updated':
        if re.fullmatch(r'\.skillX-update-[a-zA-Z0-9_-]{8,64}',sys.argv[2]):
            stage=bundle.parent/sys.argv[2]
            if stage.is_dir() and not stage.is_symlink() and stage.stat().st_uid==os.getuid():
                marker=stage/'ready'
    origin='http://'+http.local

    def panel(mode,content):
        done=threading.Event()
        result={}
        def present():
            try:
                if mode=='github':
                    A.NSWorkspace.sharedWorkspace().openURL_(NSURL.URLWithString_(content))
                    result['ok']=True
                    return
                if mode in ('project','backup-open','lists-open','sync-folder'):
                    box=A.NSOpenPanel.openPanel()
                    box.setCanChooseFiles_(mode in ('backup-open','lists-open'))
                    box.setCanChooseDirectories_(mode in ('project','sync-folder'))
                    box.setAllowsMultipleSelection_(False)
                    if mode=='sync-folder':
                        box.setCanCreateDirectories_(True)
                        box.setMessage_('在云盘内选择 skillX 专用同步文件夹')
                else:
                    box=A.NSSavePanel.savePanel()
                    if mode=='lists-save':
                        box.setNameFieldStringValue_('skillX-lists.json')
                    elif mode=='backup-save':
                        import time
                        box.setNameFieldStringValue_(time.strftime('skillX-%Y%m%d-%H%M.skillx'))
                    else:
                        box.setNameFieldStringValue_('skillX.zip')
                if box.runModal()==A.NSModalResponseOK:
                    path=Path(str(box.URL().path()))
                    if content is not None:
                        if mode in ('backup-save','lists-save'):
                            import tempfile
                            with tempfile.NamedTemporaryFile(dir=path.parent,delete=False) as f:
                                tmp=Path(f.name)
                                f.write(content)
                            try:
                                tmp.replace(path)
                            finally:
                                tmp.unlink(missing_ok=True)
                        else:
                            path.write_bytes(content)
                    result['path']=str(path)
            finally:
                done.set()
        AppHelper.callAfter(present)
        done.wait()
        if not result:
            raise ValueError('已取消或无法访问所选位置')
        return result
    http.native=panel
    threading.Thread(target=http.serve_forever,daemon=True).start()

    class Delegate(NSObject):
        def applicationShouldTerminateAfterLastWindowClosed_(self,application):
            return True

        def applicationDidFinishLaunching_(self,notification):
            frame=A.NSMakeRect(0,0,1250,800)
            win=A.NSWindow.alloc().initWithContentRect_styleMask_backing_defer_(frame,15,A.NSBackingStoreBuffered,False)
            self.window=win
            win.setTitle_('skillX')
            win.setReleasedWhenClosed_(False)
            win.setMinSize_(A.NSMakeSize(850,580))
            win.setFrameAutosaveName_('skillX.main')
            win.center()
            cfg=W.WKWebViewConfiguration.new()
            cfg.setWebsiteDataStore_(W.WKWebsiteDataStore.nonPersistentDataStore())
            self.view=W.WKWebView.alloc().initWithFrame_configuration_(frame,cfg)
            win.setContentView_(self.view)
            win.makeKeyAndOrderFront_(None)
            app.activateIgnoringOtherApps_(True)
            self.view.loadRequest_(NSURLRequest.requestWithURL_(NSURL.URLWithString_(origin+'/#'+http.token)))
            if smoke or marker:
                self.attempts=0
                AppHelper.callLater(2,self.check)
            if '--upgrade-restored' in sys.argv and not smoke:
                alert=A.NSAlert.new()
                alert.setMessageText_('新版未能启动，已保留原版本')
                alert.setInformativeText_('请重新检查更新，或从 GitHub 下载并手动安装。')
                alert.runModal()

        def applicationShouldTerminate_(self,application):
            if http.updates.phase in ('verifying','preparing','downloading'):
                return A.NSTerminateCancel
            return A.NSTerminateNow

        def checkUpdates_(self,sender):
            self.view.evaluateJavaScript_completionHandler_("window.dispatchEvent(new Event('check-updates'))",None)

        @objc.python_method
        def check(self):
            def finish(result,error):
                ok=bool(result) and not error
                self.attempts+=1
                if not ok and self.attempts < 14:
                    AppHelper.callLater(1,self.check)
                    return
                if ok and marker:
                    marker.touch(exist_ok=False)
                if smoke:
                    print('skillX WebKit smoke:',ok,flush=True)
                    app.terminate_(None)
                elif not ok:
                    app.terminate_(None)
            self.view.evaluateJavaScript_completionHandler_(
                "document.querySelector('.updateButton')!==null && document.querySelector('.brand')!==null && document.querySelector('.content .heading')!==null && document.body.textContent.includes('认证管理') && document.body.textContent.includes('官方来源') && document.body.textContent.includes('兼容性检测') && document.body.textContent.includes('备份与迁移') && document.querySelector('.cloudButton')!==null && document.body.textContent.includes('下载清单') && !!window.crypto.subtle",finish)

    bar=A.NSMenu.new()
    for name,actions in [('skillX',[('关于 skillX','orderFrontStandardAboutPanel:',''),('检查更新…','checkUpdates:',''),('隐藏 skillX','hide:','h'),('退出 skillX','terminate:','q')]),
                         ('编辑',[('撤销','undo:','z'),('剪切','cut:','x'),('拷贝','copy:','c'),('粘贴','paste:','v'),('全选','selectAll:','a')]),
                         ('窗口',[('最小化','performMiniaturize:','m'),('关闭','performClose:','w')])]:
        menu=A.NSMenu.alloc().initWithTitle_(name)
        item=A.NSMenuItem.new()
        bar.addItem_(item)
        item.setSubmenu_(menu)
        for label,selector,key in actions:
            menu.addItemWithTitle_action_keyEquivalent_(label,selector,key)
    app.setMainMenu_(bar)
    delegate=Delegate.new()
    app.setDelegate_(delegate)
    app.run()


if __name__=='__main__':
    if len(sys.argv)==3 and sys.argv[1]=='--mcp-bridge':
        from transport import relay
        raise SystemExit(relay(sys.argv[2]))
    run()
