/* CansionOffice: File-menu "云保存" (save to 红果云盘 / dufs WebDAV).
 * Injected into the editor pages at packaging time (see
 * build/.docker/desktop-composer.bake.Dockerfile). No credentials are
 * baked in: the user enters them once, they are kept in this profile's
 * localStorage, and the native shell performs the authenticated PUT
 * (command "cansion:cloudsave") so there is no CORS/mixed-content issue.
 */
(function () {
    'use strict';
    if (window.__cansionCloudSave) return;
    window.__cansionCloudSave = true;

    var LS_KEY = 'cansion-cloudsave-v1';

    function toast(msg, ms) {
        var el = document.getElementById('cansion-toast');
        if (!el) {
            el = document.createElement('div');
            el.id = 'cansion-toast';
            el.style.cssText = 'position:fixed;right:18px;bottom:18px;z-index:100000;' +
                'background:#1f6f5b;color:#fff;padding:10px 16px;border-radius:8px;' +
                'font:14px/1.5 sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3);max-width:420px';
            document.body.appendChild(el);
        }
        el.textContent = msg;
        el.style.display = 'block';
        clearTimeout(el._t);
        el._t = setTimeout(function () { el.style.display = 'none'; }, ms || 6000);
    }

    function loadCfg() {
        try { return JSON.parse(localStorage.getItem(LS_KEY) || 'null'); } catch (e) { return null; }
    }

    function askCfg(cb) {
        var old = loadCfg() || {};
        var wrap = document.createElement('div');
        wrap.style.cssText = 'position:fixed;inset:0;z-index:100001;background:rgba(0,0,0,.45);' +
            'display:flex;align-items:center;justify-content:center;font:14px sans-serif';
        wrap.innerHTML =
            '<div style="background:#fff;color:#222;border-radius:10px;padding:20px 22px;width:340px">' +
            '<div style="font-size:16px;font-weight:600;margin-bottom:12px">红果云盘账号</div>' +
            '<label>用户名<br><input id="cs-user" style="width:100%;margin:4px 0 10px;padding:6px"></label>' +
            '<label>密码<br><input id="cs-pass" type="password" style="width:100%;margin:4px 0 10px;padding:6px"></label>' +
            '<label>保存到云盘文件夹（/ 表示根目录）<br><input id="cs-dir" style="width:100%;margin:4px 0 14px;padding:6px"></label>' +
            '<div style="text-align:right"><button id="cs-cancel" style="margin-right:8px;padding:6px 14px">取消</button>' +
            '<button id="cs-ok" style="padding:6px 14px;background:#1f6f5b;color:#fff;border:0;border-radius:4px">保存并上传</button></div></div>';
        document.body.appendChild(wrap);
        wrap.querySelector('#cs-user').value = old.user || 'admin';
        wrap.querySelector('#cs-pass').value = old.pass || '';
        wrap.querySelector('#cs-dir').value = old.dir || '/';
        wrap.querySelector('#cs-cancel').onclick = function () { wrap.remove(); };
        wrap.querySelector('#cs-ok').onclick = function () {
            var cfg = {
                user: wrap.querySelector('#cs-user').value.trim(),
                pass: wrap.querySelector('#cs-pass').value,
                dir: wrap.querySelector('#cs-dir').value.trim() || '/'
            };
            if (!cfg.user || !cfg.pass) { toast('请填写云盘用户名和密码'); return; }
            try { localStorage.setItem(LS_KEY, JSON.stringify(cfg)); } catch (e) {}
            wrap.remove();
            cb(cfg);
        };
    }

    function editorApi() {
        var app = window.DE || window.SSE || window.PE || window.PDFE || window.VE;
        try { return app && app.getController('Main').api; } catch (e) { return null; }
    }

    function localPath() {
        var url = '';
        try { url = (window.AscCommon && AscCommon.g_oDocumentUrls.documentUrl) || ''; } catch (e) {}
        if (!url) return '';
        url = url.replace(/^file:\/\//, '');
        try { url = decodeURIComponent(url); } catch (e) {}
        // file:///C:/... -> C:/... ; keep POSIX paths as-is
        if (/^\/[A-Za-z]:\//.test(url)) url = url.slice(1);
        return url;
    }

    function doUpload(cfg) {
        var path = localPath();
        if (!path || !/\.[A-Za-z0-9]+$/.test(path)) {
            toast('当前文件还没有本地路径，请先用「另存为」存到本地，再点云保存。', 9000);
            return;
        }
        toast('正在上传到红果云盘…', 30000);
        window.AscDesktopEditor.execCommand('cansion:cloudsave', JSON.stringify({
            path: path, user: cfg.user, pass: cfg.pass, dir: cfg.dir || '/'
        }));
    }

    function cloudSave() {
        var cfg = loadCfg();
        var proceed = function (c) {
            var api = editorApi();
            var modified = false;
            try { modified = !!(api && api.isDocumentModified); } catch (e) {}
            if (api && modified && api.asc_Save) {
                toast('先保存本地文件…', 30000);
                api.asc_Save();
                var waited = 0;
                var timer = setInterval(function () {
                    waited += 500;
                    var still = false;
                    try { still = !!api.isDocumentModified; } catch (e) {}
                    if (!still || waited >= 20000) {
                        clearInterval(timer);
                        doUpload(c);
                    }
                }, 500);
            } else {
                doUpload(c);
            }
        };
        if (cfg && cfg.user && cfg.pass) proceed(cfg);
        else askCfg(proceed);
    }

    // Native result comes back through on_native_message; wrap whatever
    // handler the editor installs (it may be assigned after we load).
    function hookNative() {
        var cur = window.on_native_message;
        if (cur && cur.__cansionWrapped) return;
        var wrapped = function (cmd, param) {
            if (cmd === 'cansion:cloudsave:result') {
                var r = {};
                try { r = JSON.parse(param); } catch (e) {}
                if (r.ok) toast('已云保存到红果云盘：' + (r.name || ''), 8000);
                else {
                    toast('云保存失败：' + (r.error || '未知错误') + '（如密码已改，清除后重试）', 12000);
                    if (r.status === 401) { try { localStorage.removeItem(LS_KEY); } catch (e) {} }
                }
                return;
            }
            if (cur) return cur.apply(this, arguments);
        };
        wrapped.__cansionWrapped = true;
        window.on_native_message = wrapped;
    }
    setInterval(hookNative, 1000);
    hookNative();

    // Insert the menu item after Save/Save-as in the File menu, whenever
    // the (lazily rendered) menu exists. Clone an existing item so the
    // styling/icon/caption markup matches the current theme.
    function ensureMenuItem() {
        var panel = document.getElementById('file-menu-panel');
        if (!panel || document.getElementById('fm-btn-cansion-cloudsave')) return;
        var anchor = panel.querySelector('#fm-btn-save-desktop') ||
                     panel.querySelector('#fm-btn-save') ||
                     panel.querySelector('#fm-btn-download');
        if (!anchor) return;
        var li = anchor.cloneNode(true);
        li.id = 'fm-btn-cansion-cloudsave';
        li.removeAttribute('data-layout-name');
        li.classList.remove('active');
        li.style.display = '';
        var caption = li.querySelector('.caption, span:not(.menu__icon), a');
        // MenuItem markup: <a><span class="menu__icon ..."/><span>Caption</span></a>
        var spans = li.querySelectorAll('span');
        var done = false;
        for (var i = 0; i < spans.length; i++) {
            if (!spans[i].classList.contains('menu__icon') && spans[i].textContent.trim()) {
                spans[i].textContent = '云保存到红果云盘';
                done = true;
            }
        }
        if (!done) li.textContent = '云保存到红果云盘';
        li.addEventListener('click', function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            cloudSave();
        }, true);
        anchor.parentNode.insertBefore(li, anchor.nextSibling);
    }
    setInterval(ensureMenuItem, 800);
    if (window.MutationObserver) {
        new MutationObserver(ensureMenuItem).observe(document.documentElement,
            { childList: true, subtree: true });
    }
})();
