/* Installed apps and games saved on a USB drive, for when the internet fails (owner request 2026-11-19).
 *
 * Saving: an installed (store) app opened while online is remembered; when a USB drive is plugged in, My PC first makes the
 * app's folder <drive>/MyPC/Apps/<id>/ (owner request 2026-12-01: was MyPC/apps; copies there are moved over once per drive,
 * migrate(); the app's own data folder MyPC/Data/<id> is js/core/app-data.js), then downloads the app into a folder of its own version <id>/<key>/ (key = version +
 * the GitHub tree, so a change published under the same version is noticed), and only when EVERY file is there it writes
 * <id>/saved.json pointing at it and removes the older copy. A half-saved copy is never used. A newer version in the store
 * (desktop start, or the next opening) saves the new copy the same way; the old one stays usable until then.
 *   Which files: the app's GitHub repository (api.github.com tree, one request per version) minus tools / tests / docs...,
 *   or exactly the paths in "offline" of its mypc-app.json (["index.html", "dist/", "assets/"]); "offline": false = never
 *   saved. Not on GitHub Pages: the entry page and what it links. The SDK <script> is pointed at a copy saved with the app.
 *   Big files in 4 MB Range pieces (1 MB with a pause while a game runs), a stopped download goes on from the file's size,
 *   files the older copy already has (same git sha) are copied on the drive instead of downloaded.
 * Opening (game-host.js): ONLINE ALWAYS WINS. The saved copy is used only when the store did not answer AND a live request
 *   to the app's own site failed just now (AppUsb.pick), or when the online page did not answer at all and the same check
 *   fails (GameHost.fail). It opens as file://.../<key>/<entry>?mypc_usb=<depth> in a frame WITHOUT allow-same-origin (on the
 *   TV every file:// page would otherwise share My PC's storage); the SDK (API 23) then serves the app's fetch() from the
 *   drive (MyPC.usb copy bridge 'usbfile') and gives it a memory localStorage.
 *
 * Big apps and games (owner request 2026-12-01): "zip": true in mypc-app.json = the whole app comes as ONE zip, the asset
 *   mypc-app.zip of the GitHub release v<version> (made by sdk/zip/mypc-zip.yml in the app's repository), or "zip": "<address>";
 *   downloaded to <id>/<key>.zip, unpacked into <id>/<key>/ (js/core/app-zip.js), then the pages and saved.json as always.
 *   No release / no zip for that version = saved file by file as before.
 * Fast updates of "zip": true apps (owner request 2026-12-02, GUIDE section 28): the same release also has mypc-files.json (every
 *   file's path, git sha, size) and mypc-patch-<old tree>.zip per recent version (only the files changed since it). An update builds
 *   the new copy from the installed one: the unchanged files are copied on the drive, the patch is unpacked over them (or, without
 *   a patch for this version, the changed files are downloaded one by one from raw.githubusercontent.com at the release's commit),
 *   files no longer in the app are simply not carried over, every file is checked (there, right size), and the new file list is
 *   saved with the copy (<key>/__mypc/files.json) for the next update. Anything off = the whole zip, as before. "delta": false = never.
 *   The steps (plan / step / sp / sx) are shown on the start screen while the person waits (stepsView, main.js).
 *
 *   AppUsb.supported() / on() / setOn(v)            TV-wide switch arc_dev_appusb_on (default on), Control Panel > System
 *   AppUsb.init({ game })                             both pages (one tab runs it: lease)
 *   AppUsb.want({ id, name, url, entry, version })    an app opened online: save / update it when a drive is there
 *   AppUsb.refresh(apps)                              the store list: saved apps with a newer version are updated
 *   AppUsb.pick({ id, entry }, cb(copy|null))         the saved copy, only when the app's own site does not answer now
 *   AppUsb.find(id, cb(copy|null))                    the complete copy on a plugged drive { dir, entry, uri, v, depth, drive }
 *   AppUsb.readFile(copy, rel, cb(err, ArrayBuffer))  a file of a saved copy (the SDK's fetch() from the USB copy)
 *   AppUsb.list() -> [{ id, name, state, v, done, total, err, drive }]; onChange(fn) */
var AppUsb = (function () {
    'use strict';

    var KEY = 'arc_dev_appusb', ON = 'arc_dev_appusb_on', LEASE = 'arc_dev_appusb_lease';
    var ROOT = 'MyPC/Apps', OLD_ROOT = 'MyPC/apps', SAVED = 'saved.json', SDK_DIR = '__mypc';
    var PIECE = 4 * 1024 * 1024, PIECE_GAME = 1024 * 1024, MAX_BYTES = 1024 * 1024 * 1024, MAX_FILES = 4000;
    var FILES_NAME = 'mypc-files.json', FILES = 'files.json', FAST_FILES = 300;
    // codes that mean "try again later" (never the whole zip instead)
    var SOFT = { network: 1, limit: 1, nousb: 1, gone: 1, offline: 1, stopped: 1, full: 1 };
    var RECHECK = 24 * 3600000, PROBE_MS = 4000, GET_MS = 30 * 60000, STALL_MS = 60000, RETRY = 10 * 60000;
    // never saved unless "offline" lists them: tools, tests, docs, sources of data, dot files, notes
    var SKIP = /^(node_modules|tests?|tools|docs|scripts|raw|bot_log|android[^/]*|\.github)\/|(^|\/)\.[^/]*$|(^|\/)\.[^/]*\/|\.(md|ps1|sh|bat|mjs)$|^(package(-lock)?\.json|LICENSE[^/]*|Makefile)$/i;
    var SDK_RE = /(<script[^>]+src=["'])(?:https?:)?\/\/(?:imad-os\.github\.io\/g|pc\.geekspro\.us)\/sdk\/mypc-sdk\.js[^"']*(["'])/gi;

    var st = null, fns = [], started = false, gamePage = false, run = null, wakeT = 0, leaseT = 0, found = {}, moved = {};
    var tab = (function () {
        var t = '';
        try { t = sessionStorage.getItem('mypc_au_tab') || ''; } catch (e) {}
        if (!t) { t = Math.random().toString(36).slice(2, 10); try { sessionStorage.setItem('mypc_au_tab', t); } catch (e2) {} }
        return t;
    })();

    function err(code, message) { return { code: code, message: message || code }; }
    function later(fn) { setTimeout(fn, 0); }
    function lsGet(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } }
    function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
    function load() { if (!st) { st = lsGet(KEY); if (!st || typeof st !== 'object' || !st.apps) st = { apps: {} }; } return st; }
    function save() { lsSet(KEY, load()); for (var i = 0; i < fns.length; i++) { try { fns[i](); } catch (e) {} } }

    function supported() { return typeof UsbFs !== 'undefined' && UsbFs.supported(); }
    function on() { var v = lsGet(ON); return v !== false; }
    function setOn(v) { lsSet(ON, !!v); if (v) kick(2000); else stop(); save(); }
    function online() { return typeof NetMode === 'undefined' || NetMode.mode() === 'online'; }
    function safeId(id) { return UsbFs.safeName(String(id).replace(/^app-/, '')); }
    function safePath(p) { return String(p).split('/').filter(Boolean).map(UsbFs.safeName).join('/'); }
    function enc(s) { return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : new Uint8Array(unescape(encodeURIComponent(s)).split('').map(function (c) { return c.charCodeAt(0); })); }
    function dec(u8) { try { return new TextDecoder('utf-8').decode(u8); } catch (e) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); try { return decodeURIComponent(escape(s)); } catch (x) { return s; } } }

    /* ---------------- web requests (no CORS on the TV; GitHub Pages and api.github.com allow it in a browser) ---------------- */
    // cb(err, data, status): type 'text' | 'json' | 'arraybuffer'; range [from, to] or null
    // two limits (owner 2026-11-28: "it was progressing, then it said timeout"): STALL_MS with no byte arriving, GET_MS in all
    // (owner 2026-12-02, bigger games: 60 s with no byte (was 20), 30 min per request (was 10), a piece tried 6 times (was 3)).
    // While bytes arrive, `onBytes(loaded)` (the piece being downloaded) moves the progress bar.
    var onBytes = null;
    function get(url, type, range, cb) {
        var x = new XMLHttpRequest(), done = false, stall = 0, tick = onBytes;
        function end(e, d, s) { if (done) return; done = true; clearTimeout(stall); cb(e, d, s, x); }
        function alive() { clearTimeout(stall); stall = setTimeout(function () { try { x.abort(); } catch (e) {} end(err('network', 'Stalled ' + Math.round(STALL_MS / 1000) + ' s: ' + url)); }, STALL_MS); }
        try {
            x.open('GET', url, true);
            x.responseType = type === 'arraybuffer' ? 'arraybuffer' : 'text';
            x.timeout = GET_MS;
            x.onprogress = function (ev) { alive(); if (tick) { try { tick(ev.loaded || 0); } catch (e) {} } };
            alive();
            if (range) x.setRequestHeader('Range', 'bytes=' + range[0] + '-' + range[1]);
            x.onload = function () {
                var s = x.status;
                if (s === 0 && !/^file:/.test(url)) return end(err('network'));
                if (s && (s < 200 || s >= 300)) return end(err(s === 404 ? 'missing' : s === 403 || s === 429 ? 'limit' : 'http', 'HTTP ' + s + ' ' + url));
                if (type === 'json') { try { return end(null, JSON.parse(x.responseText), s); } catch (e) { return end(err('bad', 'Not JSON: ' + url)); } }
                end(null, type === 'arraybuffer' ? x.response : x.responseText, s);
            };
            x.onerror = function () { end(err('network', 'No answer: ' + url)); };
            x.ontimeout = function () { end(err('network', 'Too slow: ' + url)); };
            x.send();
        } catch (e) { later(function () { end(err('network', String(e && e.message || e))); }); }
    }
    // the app's own site answers right now (opaque answers count; a refused / failed / timed out request does not)
    function probe(url, cb) {
        var done = false, ctl = null, t;
        function end(ok) { if (done) return; done = true; clearTimeout(t); try { if (ctl && !ok) ctl.abort(); } catch (e) {} cb(ok); }
        t = setTimeout(function () { end(false); }, PROBE_MS);
        try {
            ctl = typeof AbortController === 'function' ? new AbortController() : null;
            fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 'mypc_probe=' + Date.now(), { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: ctl ? ctl.signal : undefined })
                .then(function () { end(true); }, function () { end(false); });
        } catch (e) { end(false); }
    }

    /* ---------------- USB helpers ---------------- */
    function readAll(p, cb) {
        UsbFs.stat(p, function (e, s) {
            if (e || !s.exists || s.dir) return cb(e || err('gone'));
            if (!s.size) return cb(null, new Uint8Array(0));
            UsbFs.read(p, 0, s.size, cb);
        });
    }
    function writeAll(p, u8, cb) {
        UsbFs.writer(p, false, function (e, w) {
            if (e) return cb(e);
            w.write(u8, function (e2) { w.close(function () { cb(e2 || null); }); });
        });
    }
    function rmdir(p, cb) {
        var fs = typeof tizen !== 'undefined' && tizen.filesystem;
        cb = cb || function () {};
        if (!UsbFs.inside(p) || p.split('/').length < 8) return later(function () { cb(err('bad-request')); });     // only <drive>/MyPC/Apps/<id>/<key>
        try {
            if (fs.deleteDirectory) return fs.deleteDirectory(p, true, function () { cb(null); }, function (x) { cb(err('io', String(x && x.message || x))); });
            fs.resolve(UsbFs.parent(p), function (d) { d.deleteDirectory(p, true, function () { cb(null); }, function (x) { cb(err('io', String(x && x.message || x))); }); }, function () { cb(err('gone')); }, 'rw');
        } catch (x) { later(function () { cb(err('io', String(x && x.message || x))); }); }
    }
    function copyOnDrive(a, b, cb) {
        var fs = typeof tizen !== 'undefined' && tizen.filesystem;
        if (!fs || !fs.copyFile) return later(function () { cb(err('unsupported')); });
        try { fs.copyFile(a, b, true, function () { cb(null); }, function (x) { cb(err('io', String(x && x.message || x))); }); }
        catch (x) { later(function () { cb(err('io', String(x && x.message || x))); }); }
    }
    function mkdirs(p, cb) { UsbFs.mkdir(p, cb); }
    function uri(p) {
        try { var fs = tizen.filesystem; if (fs && fs.toURI) return fs.toURI(p); } catch (e) {}
        return 'file://' + encodeURI(p);
    }

    /* ---------------- MyPC/apps -> MyPC/Apps (owner request 2026-12-01), once per drive and page ----------------
     * FAT32 / exFAT (most USB drives) do not tell apps from Apps: the folder is renamed in two steps (apps -> Apps-moving -> Apps).
     * A drive that has both (case-sensitive, e.g. ext4): each app folder only in apps is moved into Apps, then the empty apps goes.
     * Whatever fails, nothing is lost: find() and the saving still read a copy left in MyPC/apps. */
    var TMP = 'Apps-moving';
    function migrate(drivePath, cb) {
        var m = moved[drivePath];
        if (m === true) return later(cb);
        if (m) return m.push(cb);
        var waiting = moved[drivePath] = [cb], top = drivePath + '/MyPC';
        function done() { moved[drivePath] = true; waiting.forEach(function (f) { try { f(); } catch (e) {} }); }
        UsbFs.list(top, function (e, items) {
            if (e || !items) return done();
            var names = {};
            items.forEach(function (x) { if (x.dir) names[x.name] = 1; });
            if (names.Apps && !names.apps) return names[TMP] ? UsbFs.list(top + '/' + TMP, function (e1, l) { if (!e1 && l && !l.length) UsbFs.removeAny(top + '/' + TMP, done); else done(); }) : done();
            if (!names.Apps && !names.apps) return names[TMP] ? UsbFs.rename(top + '/' + TMP, 'Apps', function () { done(); }) : done();
            if (!names.Apps) {
                return UsbFs.rename(top + '/apps', TMP, function (e2) {
                    if (e2) { try { console.warn('[AppUsb] MyPC/apps not renamed: ' + (e2.message || e2.code)); } catch (x) {} return done(); }
                    UsbFs.rename(top + '/' + TMP, 'Apps', function () { found = {}; done(); });
                });
            }
            // both: the app folders only in MyPC/apps move into MyPC/Apps
            UsbFs.list(top + '/Apps', function (e3, have) {
                var in2 = {};
                (have || []).forEach(function (x) { in2[x.name] = 1; });
                UsbFs.list(top + '/apps', function (e4, old) {
                    var todo = (old || []).filter(function (x) { return x.dir && !in2[x.name]; }), i = 0;
                    (function nx() {
                        if (i >= todo.length) {
                            return UsbFs.list(top + '/apps', function (e5, left) { if (!e5 && left && !left.length) UsbFs.removeAny(top + '/apps', function () { found = {}; done(); }); else { found = {}; done(); } });
                        }
                        UsbFs.moveInto(todo[i++].path, top + '/Apps', function () { nx(); });
                    })();
                });
            });
        });
    }
    // the saved.json of an app on a drive: MyPC/Apps first, then a copy still in MyPC/apps. cb(saved | null, appDir)
    function readSavedOn(drivePath, id, cb) {
        migrate(drivePath, function () {
            var nd = drivePath + '/' + ROOT + '/' + safeId(id), od = drivePath + '/' + OLD_ROOT + '/' + safeId(id);
            readSaved(nd, function (s) {
                if (s) return cb(s, nd);
                // the same folder on a drive that does not tell apps from Apps: no second read
                UsbFs.stat(drivePath + '/' + OLD_ROOT, function (e, x) {
                    if (e || !x.exists) return cb(null, nd);
                    readSaved(od, function (s2) { cb(s2, s2 ? od : nd); });
                });
            });
        });
    }

    /* ---------------- the saved copy on a plugged drive ---------------- */
    function readSaved(appDir, cb) {
        readAll(appDir + '/' + SAVED, function (e, u8) {
            if (e) return cb(null);
            var s = null;
            try { s = JSON.parse(dec(u8)); } catch (x) {}
            cb(s && s.mypc === 1 && s.key && s.entry ? s : null);
        });
    }
    function find(id, cb) {
        var f = found[id];
        if (f && Date.now() - f.at < 5000) return later(function () { cb(f.copy); });
        if (!supported()) return later(function () { cb(null); });
        UsbFs.drives(function (e, ds) {
            ds = ds || [];
            var i = 0;
            (function next() {
                if (i >= ds.length) { found[id] = { at: Date.now(), copy: null }; return cb(null); }
                var d = ds[i++];
                readSavedOn(d.path, id, function (s, appDir) {
                    if (!s) return next();
                    var dir = appDir + '/' + s.key, entry = safePath(s.entry);
                    UsbFs.stat(dir + '/' + entry, function (e2, x) {
                        if (e2 || !x.exists) return next();
                        var copy = { id: id, dir: dir, entry: entry, depth: entry.split('/').length - 1, uri: uri(dir + '/' + entry), v: s.v || '', name: s.name || '', drive: d.name, drivePath: d.path, at: s.at || 0, bytes: +s.bytes || 0, zip: !!s.zip, n: +s.n || 0, how: s.how || '', pv: s.pv || '' };
                        found[id] = { at: Date.now(), copy: copy };
                        cb(copy);
                    });
                });
            })();
        });
    }
    // ONLINE ALWAYS WINS: a saved copy is given only when the app's own site does not answer right now
    function pick(app, cb) {
        if (!on() || !supported()) return later(function () { cb(null); });
        find(app.id, function (copy) {
            if (!copy) return cb(null);
            probe(app.entry, function (ok) { cb(ok ? null : copy); });
        });
    }
    function readFile(copy, rel, cb) {
        rel = String(rel || '').replace(/^\/+/, '').replace(/[?#].*$/, '');
        if (!copy || !rel || /(^|\/)\.\.?(\/|$)/.test(rel) || rel.length > 400) return later(function () { cb(err('bad-request')); });
        var p = copy.dir + '/' + safePath(rel);
        readAll(p, function (e, u8) {
            if (e) return cb(e.code === 'gone' ? err('missing') : e);
            cb(null, u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer);
        });
    }

    /* ---------------- the list of the app's files ---------------- */
    function wanted(paths, p) {
        for (var i = 0; i < paths.length; i++) {
            var w = String(paths[i] || '').replace(/^\.?\//, '');
            if (!w) continue;
            if (w.charAt(w.length - 1) === '/' ? p.indexOf(w) === 0 : p === w) return true;
        }
        return false;
    }
    // the files linked by an HTML page (not on GitHub Pages): scripts, styles, pictures, the icon
    function crawl(html) {
        var out = [], re = /(?:src|href)\s*=\s*["']([^"'#?]+)/gi, m;
        while ((m = re.exec(html))) {
            var u = m[1];
            if (/^([a-z]+:|\/\/|\/)/i.test(u) || /\.\.\//.test(u)) continue;
            out.push(u.replace(/^\.\//, ''));
        }
        return out;
    }
    // cb(err, { key, files: [{ p, size, sha }], entry }) for app rec { url, entry, v }
    function fileList(rec, cb) {
        var base = rec.url, entry = rec.entry.indexOf(base) === 0 ? rec.entry.slice(base.length).replace(/[?#].*$/, '') : 'index.html';
        get(base + 'mypc-app.json?mypc_v=' + encodeURIComponent(rec.v || ''), 'json', null, function (e, m) {
            if (e && e.code !== 'missing') return cb(e);
            m = m || {};
            if (m.offline === false) return cb(err('off', 'The app does not want to be saved ("offline": false).'));
            var only = Array.isArray(m.offline) ? m.offline : null;
            var gh = /^https:\/\/([a-z0-9-]+)\.github\.io\/([^/?#]*)/i.exec(base);
            function finish(files, key) {
                var seen = {}, list = [], bytes = 0;
                [entry, 'mypc-app.json'].concat(m.icon ? [String(m.icon)] : []).forEach(function (p) { if (!files.some(function (f) { return f.p === p; })) files.push({ p: p, size: -1, sha: '' }); });
                files.forEach(function (f) { if (!seen[f.p]) { seen[f.p] = 1; list.push(f); bytes += Math.max(0, f.size); } });
                if (list.length > MAX_FILES || bytes > MAX_BYTES) return cb(err('too-big', list.length + ' files, ' + Math.round(bytes / 1048576) + ' MB'));
                cb(null, { key: key, files: list, entry: entry, bytes: bytes });
            }
            var ver = 'v' + UsbFs.safeName(rec.v || '0').replace(/[^A-Za-z0-9._-]/g, '_');
            // "zip": true (owner request 2026-12-01): big apps ship the whole app in one zip of a GitHub release; no release
            // for this version (or no zip in it) = saved file by file as always
            if (m.zip && typeof AppZip !== 'undefined') {
                return zipSource(rec, m, gh, function (e4, z) {
                    if (e4) return cb(e4);
                    if (!z) { try { console.warn('[AppUsb] no zip for ' + (rec.v || '?') + ': saved file by file'); } catch (x) {} return byFiles(); }
                    cb(null, { key: ver + '-z' + z.tag, zip: z, files: [], entry: entry, bytes: z.size * 2, delta: m.delta !== false });
                });
            }
            byFiles();
            function byFiles() {
            if (gh) {
                var repo = gh[2] || gh[1] + '.github.io';
                return get('https://api.github.com/repos/' + gh[1] + '/' + repo + '/git/trees/HEAD?recursive=1', 'json', null, function (e2, tree) {
                    if (e2 || !tree || !Array.isArray(tree.tree)) return cb(e2 || err('bad', 'No file list from GitHub.'));
                    var files = [];
                    tree.tree.forEach(function (t) {
                        if (t.type !== 'blob' || typeof t.path !== 'string') return;
                        if (only ? !wanted(only, t.path) : SKIP.test(t.path)) return;
                        files.push({ p: t.path, size: +t.size || 0, sha: t.sha || '' });
                    });
                    finish(files, ver + '-' + String(tree.sha || '').slice(0, 7));
                });
            }
            get(base + entry + '?mypc_v=' + encodeURIComponent(rec.v || ''), 'text', null, function (e3, html) {
                if (e3) return cb(e3);
                var paths = crawl(html).concat(only ? only.filter(function (p) { return p && p.charAt(p.length - 1) !== '/'; }) : []);
                finish(paths.map(function (p) { return { p: p, size: -1, sha: '' }; }), ver);
            });
            }
        });
    }
    var ZIP_NAME = 'mypc-app.zip';
    // where the zip of this version is: cb(err, { url, size, tag } | null = none, save file by file)
    //   "zip": true            the asset mypc-app.zip of the release tagged v<version> (api.github.com, repository from the github.io
    //                          address or "repo": "owner/name"); made by sdk/zip/mypc-zip.yml in the app's repository
    //   "zip": "<address>"     that zip (absolute, or relative to the app's site, e.g. a zip GitHub Pages serves): its size from a
    //                          1 byte Range answer
    function zipSource(rec, m, gh, cb) {
        if (typeof m.zip === 'string') {
            var zu = /^https?:\/\//i.test(m.zip) ? m.zip : rec.url + m.zip.replace(/^\.?\//, '');
            return get(zu, 'arraybuffer', [0, 0], function (e, d, status, x) {
                if (e) return cb(e.code === 'missing' ? null : e);
                var cr = /\/(\d+)\s*$/.exec((x && x.getResponseHeader && x.getResponseHeader('Content-Range')) || '');
                var n = cr ? +cr[1] : status === 200 && d ? d.byteLength : 0;
                if (!n) return cb(null);
                cb(null, { url: zu, size: n, tag: 's' + n.toString(36) });
            });
        }
        var repo = typeof m.repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(m.repo) ? m.repo : gh ? gh[1] + '/' + (gh[2] || gh[1] + '.github.io') : '';
        if (!repo || !rec.v) return later(function () { cb(null); });
        get('https://api.github.com/repos/' + repo + '/releases/tags/' + encodeURIComponent('v' + rec.v), 'json', null, function (e, r) {
            if (e) return cb(e.code === 'missing' ? null : e);
            var all = (r && Array.isArray(r.assets) ? r.assets : []).filter(function (x) { return x && x.state !== 'starter' && x.browser_download_url; }), by = {};
            all.forEach(function (x) { by[x.name] = { url: x.browser_download_url, size: +x.size || 0 }; });
            var a = all.filter(function (x) { return x.name === ZIP_NAME; })[0];
            if (!a || !(a.size > 0)) return cb(null);
            // assets: the file list and the patches of fast updates (GUIDE section 28)
            cb(null, { url: a.browser_download_url, size: +a.size, tag: String(a.id || a.size).slice(-10), repo: repo, assets: by });
        });
    }

    /* ---------------- saving (one app at a time, one file at a time) ---------------- */
    function rec(id) { return load().apps[id]; }
    function has(id) { return !!load().apps[id]; }
    function size(id) { var r = load().apps[id]; return r && r.state === 'saved' ? +r.total || 0 : 0; }
    function set(id, o) { var r = load().apps[id] = load().apps[id] || {}; for (var k in o) r[k] = o[k]; save(); return r; }
    // everything Control Panel > Installed apps shows about the installed copy (no drive read): null = not installed on a drive
    function details(id) {
        var r = rec(id);
        if (!r) return null;
        return { v: r.sv || '', nv: r.nv || '', state: r.state || 'wait', drive: r.drive || '', bytes: r.state === 'saved' ? +r.total || 0 : 0, n: +r.n || 0,
                 ins: +r.ins || 0, upd: +r.upd || 0, how: r.how || '', zip: !!r.zip, pv: r.pv || '', err: r.err || '' };
    }
    function list() {
        var a = load().apps, out = [];
        for (var id in a) out.push({ id: id, name: a[id].name || id, state: a[id].state || 'wait', v: a[id].sv || '', want: a[id].v || '', done: a[id].done || 0, total: a[id].total || 0, err: a[id].err || '', drive: a[id].drive || '' });
        out.sort(function (x, y) { return x.name < y.name ? -1 : 1; });
        return out;
    }
    function nm(n) { return typeof n === 'string' ? n : n && typeof n === 'object' ? String(n.en || '') : ''; }
    function want(a) {
        if (a && !a.url && a.entry) a.url = String(a.entry).replace(/[?#].*$/, '').replace(/[^/]*$/, '');
        if (!a || !a.id || !a.url || !a.entry || !on() || !supported()) return;
        a.name = nm(a.name);
        var r = rec(a.id) || {};
        // App updates "Ask me" (owner 2026-11-28, js/core/app-live.js): an installed version is replaced only when the person says
        // Update (install()); a newer version is only noted (nv) until then
        if (!a.force && r.state === 'saved' && r.sv && a.version && a.version !== r.sv && typeof AppLive !== 'undefined' && AppLive.updMode() === 'ask') {
            if (r.nv !== a.version) set(a.id, { nv: a.version });
            return;
        }
        var due = r.sv !== (a.version || '') || r.state !== 'saved' || Date.now() - (r.checked || 0) > RECHECK || Date.now() < (r.checked || 0);
        set(a.id, { name: a.name || r.name || a.id, url: a.url, entry: a.entry, v: a.version || '', q: due ? 1 : 0 });
        if (due) kick(gamePage ? 20000 : 1500);
    }
    function refresh(apps) {
        if (!on() || !supported()) return;
        var a = load().apps, by = {}, i;
        for (i = 0; i < (apps || []).length; i++) by[apps[i].id] = apps[i];
        for (var id in a) {
            var s = by[id];
            if (s && s.version && s.version !== a[id].sv) want({ id: id, name: s.name, url: s.url || a[id].url, entry: s.entry || a[id].entry, version: s.version });
        }
    }

    function lease() {
        var l = lsGet(LEASE), now = Date.now();
        if (l && l.t !== tab && now - (+l.at || 0) < 15000) return false;
        lsSet(LEASE, { t: tab, at: now });
        return true;
    }
    function freeLease() { clearInterval(leaseT); leaseT = 0; var l = lsGet(LEASE); if (l && l.t === tab) { try { localStorage.removeItem(LEASE); } catch (e) {} } }
    function kick(ms) { clearTimeout(wakeT); wakeT = setTimeout(next, ms || 0); }
    function stop() { if (run) run.stop = true; }
    function next() {
        if (!started || run || !on() || !supported()) return;
        var a = load().apps, id = null;
        if (fastId && a[fastId] && a[fastId].q) id = fastId;
        else for (var k in a) if (a[k].q) { id = k; break; }
        if (!id) return freeLease();
        if (!online()) { set(id, { state: 'wait', err: 'offline' }); return kick(RETRY); }
        if (!lease()) return kick(15000);
        if (!leaseT) leaseT = setInterval(function () { if (run) lease(); }, 5000);
        go(id);
    }
    // an install the person is waiting for (the update screen): full speed even on the game page
    function slow() { return gamePage && !(run && run.fast); }
    function piece() { return slow() ? PIECE_GAME : PIECE; }
    function gap(fn) { setTimeout(fn, slow() ? 150 : 10); }

    function go(id) {
        var r = rec(id), job = run = { id: id, stop: false, fast: fastId === id };
        function end(e) {
            run = null;
            if (e) {
                var waitCodes = { network: 1, limit: 1, nousb: 1, gone: 1, offline: 1 };
                set(id, { state: waitCodes[e.code] ? 'wait' : 'error', err: e.code, msg: e.message || '', q: waitCodes[e.code] ? 1 : 0 });
                try { console.warn('[AppUsb] ' + id + ': ' + (e.message || e.code)); } catch (x) {}
                if (waitCodes[e.code]) return kick(e.code === 'nousb' ? 120000 : RETRY);
            }
            kick(1000);
        }
        set(id, { state: 'saving', err: '', done: 0, total: 0, plan: null, step: '', sp: 0, sx: null, tm: null });
        UsbFs.drives(function (e0, ds) {
            if (job.stop) return end(err('stopped'));
            if (!ds || !ds.length) return end(err('nousb'));
            // the drive that already has this app, else the one with the most room
            var i = 0, drive = null, old = null, oldDir = '';
            (function look() {
                if (i >= ds.length) { if (!drive) drive = ds.slice().sort(function (x, y) { return (y.free || 0) - (x.free || 0); })[0]; return migrate(drive.path, start); }
                var d = ds[i++];
                readSavedOn(d.path, id, function (s, dir) { if (s) { drive = d; old = s; oldDir = dir; return start(); } look(); });
            })();
            function start() {
                var appDir = drive.path + '/' + ROOT + '/' + safeId(id);
                // a copy still in MyPC/apps (it could not be moved): the new one goes in MyPC/Apps, its files copied from there,
                // then the old folder goes (no rollback to it)
                var legacy = old && oldDir && oldDir !== appDir;
                // the app's own folder first (owner: "make sure it creates the app folder first")
                mkdirs(appDir, function (e1) {
                    if (e1) return end(e1);
                    if (job.stop) return end(err('stopped'));
                    fileList({ url: r.url, entry: r.entry, v: r.v }, function (e2, fl) {
                        if (e2) return end(e2);
                        if (old && old.key === fl.key && !legacy) { set(id, { state: 'saved', sv: r.v, q: 0, checked: Date.now(), drive: drive.name, done: fl.bytes, total: fl.bytes }); return end(null); }
                        if (drive.free && fl.bytes + 20 * 1048576 > drive.free) return end(err('full'));
                        saveCopy(job, id, drive, appDir, fl, old ? { key: old.key, sha: old.sha, dir: oldDir, v: old.v || '' } : null, function (e3) {
                            if (e3) return end(e3);
                            var s = { mypc: 1, id: id, name: r.name, v: r.v, key: fl.key, entry: fl.entry, url: r.url, at: Date.now(), n: fl.files.length, bytes: fl.unpacked || fl.bytes, sha: {} };
                            if (fl.zip) s.zip = fl.zip.url;
                            if (fl.how) s.how = fl.how;
                            if (fl.tree) s.tree = fl.tree;
                            if (old && old.key !== fl.key && !legacy) { s.pv = old.v || ''; if (!fl.inPlace) s.prev = old.key; }
                            fl.files.forEach(function (f) { if (f.sha) s.sha[f.p] = f.sha; });
                            // switched to the new copy only now, when every file of it is on the drive
                            writeAll(appDir + '/' + SAVED, enc(JSON.stringify(s)), function (e4) {
                                if (e4) return end(e4);
                                delete found[id];
                                // the "update under way" mark goes before the copy is called saved
                                if (fl.mark) UsbFs.remove(fl.mark, function () { fin(); }); else fin();
                                function fin() {
                                // the version before stays as the way back (rollback); the one before that goes
                                if (legacy) UsbFs.removeAny(oldDir, function () {});
                                else if (old && old.prev && old.prev !== fl.key && old.prev !== old.key) rmdir(appDir + '/' + old.prev);
                                // when it was first installed and last updated, its file count (Control Panel > Installed apps)
                                var was = rec(id) || {}, upd = s.pv || (was.sv && was.sv !== r.v) ? s.at : (+was.upd || 0);
                                set(id, { state: 'saved', sv: r.v, nv: '', q: 0, checked: Date.now(), drive: drive.name, done: s.bytes, total: s.bytes, err: '', pv: s.pv || '', how: fl.how || '', n: s.n, ins: +was.ins || s.at, upd: upd, zip: !!s.zip });
                                if (typeof Notify !== 'undefined' && !job.fast) Notify.show({ id: 'appusb', kind: 'ok', silent: gamePage, text: t('auDone').replace('%s', r.name || id).replace('%d', drive.name) });
                                end(null);
                                }
                            });
                        });
                    });
                });
            }
        });
    }
    function t(k) { return typeof I18n !== 'undefined' ? I18n.t(k) : k; }

    function saveCopy(job, id, drive, appDir, fl, old, cb) {
        var dir = appDir + '/' + fl.key, files = fl.files, html = [], i = 0, done = 0, sd = 0, stot = 1;
        // overall bytes (Control Panel) and the running step's own share (the start screen's steps)
        // written to the drive's record at most every 250 ms (owner 2026-12-03: "a 1 MB patch still takes long": one localStorage
        // write + one start screen update per file was part of it)
        var lastSet = 0;
        function progress(n, stepOnly) {
            if (!stepOnly) done += n;
            sd += n;
            var now = Date.now();
            if (now - lastSet < 250 && sd < stot) return;
            lastSet = now;
            set(id, { done: Math.min(done, fl.bytes), total: fl.bytes, sp: Math.min(1, sd / stot) });
        }
        // how long each step took (ms), shown next to the ticked steps so a slow one can be told
        var tm = {}, stepName = '', stepAt = 0;
        function stopClock() { if (stepName) { tm[stepName] = (tm[stepName] || 0) + Date.now() - stepAt; stepName = ''; } }
        var meter = {
            plan: function (list, x) { var o = { plan: list.slice() }; if (x) o.sx = x; set(id, o); },
            x: function (o) { var r0 = rec(id), sx = (r0 && r0.sx) || {}; for (var k in o) sx[k] = o[k]; set(id, { sx: sx }); },
            begin: function (name, total) { stopClock(); stepName = name; stepAt = Date.now(); sd = 0; stot = total > 0 ? total : 1; lastSet = 0; set(id, { step: name, sp: 0, tm: tm }); },
            add: progress
        };
        // bytes of the piece on its way: the bar moves (and the start screen's no-progress limit starts again) while they come
        var lastTick = 0, cb0 = cb;
        cb = function (e) { onBytes = null; stopClock(); set(id, { tm: tm }); cb0(e); };
        onBytes = function (loaded) { var now = Date.now(); if (now - lastTick < 500) return; lastTick = now; set(id, { done: Math.min(fl.bytes, done + loaded), total: fl.bytes, sp: Math.min(1, (sd + loaded) / stot) }); };
        mkdirs(dir + '/' + SDK_DIR, function (e0) {
            if (e0) return cb(e0);
            if (fl.zip) return fromZip();
            meter.plan(['files', 'ready'], { n: files.length, cs: fl.bytes });
            meter.begin('files', fl.bytes);
            (function nextFile() {
                if (job.stop) return cb(err('stopped'));
                if (!online()) return cb(err('offline'));
                if (i >= files.length) return pages();
                var f = files[i++];
                if (/\.html?$/i.test(f.p)) { html.push(f); return nextFile(); }
                saveFile(job, rec(id).url, dir, f, old ? { dir: (old.dir || appDir) + '/' + old.key, sha: old.sha || {} } : null, progress, function (e) {
                    if (e) return cb(e);
                    gap(nextFile);
                });
            })();
            // "zip": true: an installed version is updated with only what changed (fast update, GUIDE section 28) when the release
            // has the file list; anything off = the whole zip, as before
            function fromZip() {
                if (fl.delta && old && old.key && fl.zip.assets && fl.zip.assets[FILES_NAME] && typeof AppZip !== 'undefined') {
                    return delta(job, dir, appDir, fl, old, meter, function (e, r) {
                        if (!e && r) { html = r.html; return pages(); }
                        if (e && SOFT[e.code]) return cb(e);                     // no internet, drive removed...: tried again later
                        try { console.warn('[AppUsb] fast update of ' + id + ' not used (' + (e ? e.message || e.code : '?') + '): the whole zip'); } catch (x) {}
                        done = 0; fl.bytes = fl.zip.size * 2;
                        wholeZip(true);
                    });
                }
                wholeZip();
            }
            // the zip: downloaded next to the copy (<id>/<key>.zip, Range pieces, goes on after a stop), unpacked into it, removed;
            // then the pages are read back from the drive and get the same changes as below
            function wholeZip(tried) {
                meter.x({ zs: fl.zip.size });
                meter.plan((tried ? ['check'] : []).concat(['zip', 'unpack', 'ready']));
                meter.begin('zip', fl.zip.size);
                if (tried) return mkdirs(dir + '/' + SDK_DIR, function (e0) { if (e0) return cb(e0); zipGo(); });
                zipGo();
            }
            function zipGo() {
                var zp = appDir + '/' + fl.key + '.zip';
                saveFile(job, '', appDir, { p: fl.key + '.zip', size: fl.zip.size, sha: '', url: fl.zip.url }, null, progress, function (e1) {
                    if (e1) return cb(e1);
                    if (job.stop) return cb(err('stopped'));
                    meter.begin('unpack', fl.zip.size);
                    AppZip.extract(zp, dir, { entry: fl.entry, stop: function () { return job.stop; }, gap: gap, progress: progress }, function (e2, r) {
                        if (e2) {
                            // a broken zip is downloaded again next time
                            if (e2.code === 'bad') { UsbFs.remove(zp, function () {}); rmdir(dir); }
                            return cb(e2);
                        }
                        UsbFs.remove(zp, function () {});
                        fl.files = r.files.map(function (f) { return { p: f.p, size: f.size, sha: '' }; });
                        fl.unpacked = r.bytes;
                        fl.how = 'zip';
                        html = fl.files.filter(function (f) { return /\.html?$/i.test(f.p); }).map(function (f) { return { p: f.p, size: 0, local: true }; });
                        keepList(dir, fl, r.files, pages);
                    });
                });
            }
            // the pages last: the SDK <script> pointed at the copy saved here, scripts / styles from other sites saved too
            function pages() {
                meter.begin('ready', html.length + 1);
                get(sdkUrl(), 'text', null, function (e, sdk) {
                    if (e) return cb(e);
                    writeAll(dir + '/' + SDK_DIR + '/mypc-sdk.js', enc(sdk), function (e1) {
                        if (e1) return cb(e1);
                        progress(1, true);
                        var k = 0, ext = 0;
                        (function nextPage() {
                            if (job.stop) return cb(err('stopped'));
                            if (k >= html.length) return cb(null);
                            var f = html[k++], up = new Array(f.p.split('/').length).join('../');
                            (f.local ? function (cb2) { readAll(dir + '/' + safePath(f.p), function (e, u8) { cb2(e, e ? '' : dec(u8)); }); }
                                     : function (cb2) { get(rec(id).url + f.p + '?mypc_v=' + encodeURIComponent(rec(id).v || ''), 'text', null, cb2); })(function (e2, text) {
                                if (e2) return cb(e2);
                                text = text.replace(SDK_RE, '$1' + up + SDK_DIR + '/mypc-sdk.js$2');
                                var outside = [], re = /<(script|link)\b[^>]*>/gi, m, u0;
                                while ((m = re.exec(text))) {
                                    u0 = /\b(?:src|href)\s*=\s*["']((?:https?:)?\/\/[^"']+)["']/i.exec(m[0]);
                                    if (u0 && !/mypc-sdk\.js/.test(u0[1]) && (m[1].toLowerCase() === 'script' || /\brel\s*=\s*["']?stylesheet/i.test(m[0])) && outside.indexOf(u0[1]) < 0) outside.push(u0[1]);
                                }
                                var j = 0;
                                (function nextExt() {
                                    if (j >= outside.length) {
                                        var u8 = enc(text);
                                        return mkdirs(UsbFs.parent(dir + '/' + safePath(f.p)), function () {
                                            writeAll(dir + '/' + safePath(f.p), u8, function (e3) { if (e3) return cb(e3); done += Math.max(0, f.size); progress(1, true); gap(nextPage); });
                                        });
                                    }
                                    var u = outside[j++], name = 'ext' + (++ext) + (/\.css(\?|$)/i.test(u) ? '.css' : '.js');
                                    get(/^\/\//.test(u) ? 'https:' + u : u, 'text', null, function (e4, body) {
                                        if (e4) return nextExt();          // that site does not answer now: left as it was
                                        writeAll(dir + '/' + SDK_DIR + '/' + name, enc(body), function (e5) {
                                            if (!e5) text = text.split(u).join(up + SDK_DIR + '/' + name);
                                            nextExt();
                                        });
                                    });
                                })();
                            });
                        })();
                    });
                });
            }
        });
    }
    /* ---------------- fast updates (owner request 2026-12-02, GUIDE section 28) ---------------- */
    function getList(url, cb) {
        get(url, 'json', null, function (e, j) {
            if (e) return cb(e);
            if (!j || j.mypc !== 1 || !j.tree || !j.files || typeof j.files !== 'object') return cb(err('bad', 'Not a file list: ' + url));
            cb(null, j);
        });
    }
    // the whole zip just unpacked: its file list saved with the copy, only when it is the list of exactly these files
    function keepList(dir, fl, unpacked, cb) {
        var a = fl.zip.assets && fl.zip.assets[FILES_NAME];
        if (!a) return cb();
        getList(a.url, function (e, j) {
            if (e) return cb();
            var by = {};
            unpacked.forEach(function (f) { by[f.p] = f.size; });
            var ps = Object.keys(j.files);
            if (ps.length !== unpacked.length || ps.some(function (p) { return by[p] !== +j.files[p][1]; })) {
                try { console.warn('[AppUsb] the file list does not match the zip: not kept'); } catch (x) {}
                return cb();
            }
            fl.tree = j.tree;
            writeAll(dir + '/' + SDK_DIR + '/' + FILES, enc(JSON.stringify(j)), function () { cb(); });
        });
    }
    // the file list of the installed copy: saved with it, else the one of its release on GitHub (a copy saved before fast updates)
    function installedList(fl, old, cb) {
        readAll(old.dir + '/' + old.key + '/' + SDK_DIR + '/' + FILES, function (e, u8) {
            var j = null;
            if (!e) { try { j = JSON.parse(dec(u8)); } catch (x) {} }
            if (j && j.mypc === 1 && j.tree && j.files) return cb(j);
            if (!fl.zip.repo || !old.v) return cb(null);
            get('https://api.github.com/repos/' + fl.zip.repo + '/releases/tags/' + encodeURIComponent('v' + old.v), 'json', null, function (e2, r) {
                var a = !e2 && r && Array.isArray(r.assets) && r.assets.filter(function (x) { return x && x.name === FILES_NAME && x.browser_download_url; })[0];
                if (!a) return cb(null);
                getList(a.browser_download_url, function (e3, j3) { cb(e3 ? null : j3); });
            });
        });
    }
    // the new copy <dir> from the installed one: check -> copy the unchanged files on the drive -> the patch (download + unpack)
    // or the changed files one by one -> check every file -> its file list saved. cb(err) = the whole zip instead (or later, SOFT)
    // the new copy <dir> made IN PLACE from the installed one (owner 2026-12-03: "even a 1 MB patch takes long; the 2nd and 3rd
    // steps are the slowest": copying ~2000 unchanged files on the drive, one by one, was most of it). Now: check -> the installed
    // copy's folder is renamed to the new version (one call, nothing copied) -> the patch unpacked over it (or the changed files one
    // by one) -> the files no longer in the app removed -> the changed files checked -> its file list saved. updating.json (next to
    // saved.json) notes the rename until saved.json switches, so a stopped update goes on in the same folder. The version before is
    // not kept for a rollback any more (its files ARE the new copy). cb(err) = the whole zip instead (or later, SOFT)
    var UPD = 'updating.json';
    function delta(job, dir, appDir, fl, old, meter, cb) {
        var oldDir = old.dir + '/' + old.key, made = {}, mark = appDir + '/' + UPD;
        meter.plan(['check'], { o: old.v || '' });
        meter.begin('check', 1);
        if (old.dir !== appDir) return later(function () { cb(err('missing', 'The installed copy is in an older folder')); });
        readAll(mark, function (e0, mu8) {
            var m = null;
            if (!e0) { try { m = JSON.parse(dec(mu8)); } catch (x) {} }
            // a stopped update of this same version: its folder already carries the new name
            var resumed = !!(m && m.from === old.key && m.to === fl.key);
            getList(fl.zip.assets[FILES_NAME].url, function (e, nw) {
                if (e) return cb(e);
                installedList(fl, { dir: old.dir, key: resumed ? fl.key : old.key, v: old.v }, function (inst) {
                    if (job.stop) return cb(err('stopped'));
                    if (!inst) return cb(err('missing', 'No file list of the installed version'));
                    plan(nw, inst, resumed);
                });
            });
        });
        function plan(nw, inst, resumed) {
            var keep = 0, change = [], keepB = 0, changeB = 0, gone = [], p;
            for (p in nw.files) {
                var f = nw.files[p], o = inst.files[p];
                if (!Array.isArray(f) || !p || p.length > 400 || /(^|\/)\.\.?(\/|$)/.test(p)) return cb(err('bad', 'Bad name in the file list: ' + p));
                if (o && o[0] === f[0]) { keep++; keepB += +f[1] || 0; } else { change.push(p); changeB += +f[1] || 0; }
            }
            for (p in inst.files) if (!nw.files[p] && !/(^|\/)\.\.?(\/|$)/.test(p)) gone.push(p);
            var pt = inst.tree !== nw.tree && nw.patches && nw.patches[inst.tree], pa = pt && pt.name && fl.zip.assets[pt.name];
            var how = !change.length ? 'copy' : pa ? 'patch'
                    : change.length <= FAST_FILES && changeB <= (keepB + changeB) / 2 && fl.zip.repo && /^[0-9a-f]{40}$/.test(nw.commit || '') ? 'files' : '';
            meter.x({ c: change.length, d: gone.length, k: keep, ps: pa ? pa.size : 0, n: change.length, cs: changeB });
            meter.add(1, true);
            if (!how) return cb(err('missing', change.length + ' files changed (' + changeB + ' bytes) and no patch from ' + inst.tree.slice(0, 7)));
            meter.plan(['check', 'copy'].concat(how === 'patch' ? ['patch', 'unzip'] : how === 'files' ? ['files'] : [], ['verify', 'ready']));
            fl.bytes = (pa ? pa.size * 2 : changeB) + 1;
            function dirOf(q, fn) {
                var d = UsbFs.parent(dir + '/' + safePath(q));
                if (made[d]) return fn(null);
                mkdirs(d, function (e1) { if (!e1) made[d] = 1; fn(e1); });
            }
            // 1. the unchanged files stay where they are: the installed copy's folder takes the new version's name
            meter.begin('copy', 1);
            if (resumed) return took();
            // the new version's folder made earlier holds only an empty __mypc: it goes, so the installed one can take its name
            rmdir(dir, function () {
                writeAll(mark, enc(JSON.stringify({ from: old.key, to: fl.key, at: Date.now() })), function (e1) {
                    if (e1) return cb(e1);
                    UsbFs.rename(oldDir, fl.key, function (e2) {
                        if (e2) { UsbFs.remove(mark, function () {}); return cb(SOFT[e2.code] ? e2 : err('missing', 'The installed copy could not take the new name (' + (e2.message || e2.code) + ')')); }
                        took();
                    });
                });
            });
            function took() {
                fl.inPlace = true; fl.mark = mark;
                meter.add(1, true);
                apply();
            }
            // 2. what changed
            function apply() {
                if (how === 'copy') return removeGone();
                if (how === 'files') {
                    var base = 'https://raw.githubusercontent.com/' + fl.zip.repo + '/' + nw.commit + '/' + (nw.dir ? String(nw.dir).split('/').filter(Boolean).map(encodeURIComponent).join('/') + '/' : ''), k = 0;
                    meter.begin('files', changeB);
                    return (function nf() {
                        if (job.stop) return cb(err('stopped'));
                        if (k >= change.length) return removeGone();
                        var q = change[k++];
                        dirOf(q, function (e1) {
                            if (e1) return cb(e1);
                            // the folder holds the OLD file under that name (same size possible: "1.1.0" -> "1.2.0"), so it goes first
                            UsbFs.remove(dir + '/' + safePath(q), function () {
                                saveFile(job, base, dir, { p: q, size: +nw.files[q][1] || 0, sha: '' }, null, meter.add, function (e3) { if (e3) return cb(e3); gap(nf); });
                            });
                        });
                    })();
                }
                var zp = appDir + '/' + fl.key + '.patch.zip';
                meter.begin('patch', pa.size);
                saveFile(job, '', appDir, { p: fl.key + '.patch.zip', size: pa.size, sha: '', url: pa.url }, null, meter.add, function (e4) {
                    if (e4) return cb(e4);
                    if (job.stop) return cb(err('stopped'));
                    meter.begin('unzip', pa.size);
                    AppZip.extract(zp, dir, { keepPrefix: true, stop: function () { return job.stop; }, gap: gap, progress: meter.add }, function (e5) {
                        if (e5 && e5.code === 'stopped') return cb(e5);
                        UsbFs.remove(zp, function () {});
                        if (e5) return cb(e5.code === 'bad' || e5.code === 'too-big' ? err('bad', 'Patch: ' + (e5.message || e5.code)) : e5);
                        readAll(dir + '/mypc-patch.json', function (e6, u8) {
                            var pj = null;
                            if (!e6) { try { pj = JSON.parse(dec(u8)); } catch (x) {} }
                            UsbFs.remove(dir + '/mypc-patch.json', function () {
                                if (!pj || pj.from !== inst.tree || pj.to !== nw.tree) return cb(err('bad', 'The patch is not the one for this version'));
                                removeGone();
                            });
                        });
                    });
                });
            }
            // 3. the files the new version no longer has go (a file already gone is fine)
            function removeGone() {
                var k = 0;
                (function nr() {
                    if (job.stop) return cb(err('stopped'));
                    if (k >= gone.length) return verify();
                    UsbFs.remove(dir + '/' + safePath(gone[k++]), function () { if (k % 25) later(nr); else gap(nr); });
                })();
            }
            // 4. the changed files there with their size (pages excepted: My PC changes them in the copy); the others were not touched
            function verify() {
                var k = 0;
                meter.begin('verify', change.length || 1);
                (function nv() {
                    if (job.stop) return cb(err('stopped'));
                    if (k >= change.length) return finish();
                    var q = change[k++], want = +nw.files[q][1] || 0;
                    UsbFs.stat(dir + '/' + safePath(q), function (e7, st) {
                        if (e7) return cb(e7);
                        if (!st.exists || st.dir) return cb(err('bad', 'Missing after the update: ' + q));
                        if (!/\.html?$/i.test(q) && st.size !== want) return cb(err('bad', 'Wrong size after the update: ' + q + ' (' + st.size + ', not ' + want + ')'));
                        meter.add(1, true);
                        later(nv);
                    });
                })();
            }
            function finish() {
                var all = 0;
                for (var q in nw.files) all += +nw.files[q][1] || 0;
                writeAll(dir + '/' + SDK_DIR + '/' + FILES, enc(JSON.stringify(nw)), function (e8) {
                    if (e8) return cb(e8);
                    fl.how = how; fl.tree = nw.tree; fl.unpacked = all;
                    fl.files = Object.keys(nw.files).map(function (q) { return { p: q, size: +nw.files[q][1] || 0, sha: '' }; });
                    cb(null, { html: fl.files.filter(function (f) { return /\.html?$/i.test(f.p); }).map(function (f) { return { p: f.p, size: 0, local: true }; }) });
                });
            }
        }
    }
    function sdkUrl() {
        var b = typeof AppBoot !== 'undefined' && AppBoot.base ? AppBoot.base() : '';
        return (b || '') + 'sdk/mypc-sdk.js?au=' + (typeof AppBoot !== 'undefined' && AppBoot.build ? AppBoot.build() : 0);
    }

    // one file: already there (same size) = kept; the older copy has it (same git sha) = copied on the drive; else downloaded
    // (whole when small, else Range pieces appended, going on from what is already written)
    function saveFile(job, base, dir, f, old, progress, cb) {
        var dest = dir + '/' + safePath(f.p), url = f.url || base + f.p.split('/').map(encodeURIComponent).join('/');
        UsbFs.stat(dest, function (e, s) {
            if (e) return cb(e);
            if (s.exists && !s.dir && f.size >= 0 && s.size === f.size) { progress(f.size); return cb(null); }
            mkdirs(UsbFs.parent(dest), function (e1) {
                if (e1) return cb(e1);
                if (old && f.sha && old.sha[f.p] === f.sha) {
                    return copyOnDrive(old.dir + '/' + safePath(f.p), dest, function (e2) {
                        if (!e2) return UsbFs.stat(dest, function (e3, s3) { if (!e3 && s3.size === f.size) { progress(f.size); return cb(null); } download(0); });
                        download(0);
                    });
                }
                download(s.exists && !s.dir && f.size > piece() && s.size < f.size ? s.size : 0);
            });
        });
        function download(at) {
            if (f.size < 0 || f.size <= piece()) {
                return get(url, 'arraybuffer', null, function (e, buf) {
                    if (e) return cb(e);
                    var u8 = new Uint8Array(buf);
                    if (f.size >= 0 && u8.length !== f.size) return cb(err('network', 'Wrong size: ' + f.p));
                    writeAll(dest, u8, function (e2) { if (e2) return cb(e2); progress(u8.length); cb(null); });
                });
            }
            UsbFs.writer(dest, at > 0, function (e, w) {
                if (e) return cb(e);
                if (at) progress(at);
                function close(e2) { w.close(function () { cb(e2 || null); }); }
                (function nextPiece() {
                    if (job.stop) return close(err('stopped'));
                    if (at >= f.size) return close(null);
                    var to = Math.min(f.size, at + piece()) - 1;
                    var tries = 0;
                    (function piece1() { get(url, 'arraybuffer', [at, to], function (e3, buf, status) {
                        if (e3 && e3.code === 'network' && ++tries < 7 && !job.stop) return setTimeout(piece1, Math.min(15000, 1500 * tries * tries));   // a weak line: the same piece again
                        if (e3) return close(e3);
                        if (status !== 206 && at > 0) return close(err('network', 'No Range answer: ' + f.p));
                        var u8 = new Uint8Array(buf);
                        if (status !== 206) { if (u8.length !== f.size) return close(err('network', 'Wrong size: ' + f.p)); }
                        else if (u8.length !== to - at + 1) return close(err('network', 'Short piece: ' + f.p));
                        w.write(u8, function (e4) {
                            if (e4) return close(e4);
                            at += u8.length; progress(u8.length);
                            gap(nextPiece);
                        });
                    }); })();
                })();
            });
        }
    }

    /* ---------------- install now (the "Update available" screen) ---------------- */
    var fastId = null;
    // the installed version on a USB drive: { v, drive, nv (a newer one noted) } or null
    function installed(id) {
        var r = rec(id);
        return r && r.sv && r.state !== 'saving' && r.state !== 'queued' ? { v: r.sv, drive: r.drive || '', nv: r.nv || '' } : null;
    }
    // a: { id, name, url, entry, version }; prog(0..1); cb(err | null). Without a USB drive cb('nousb') at once.
    function install(a, prog, cb) {
        if (!a || !a.id || !supported() || !on()) return later(function () { cb(err('nousb')); });
        UsbFs.drives(function (e0, ds) {
            if (!ds || !ds.length) return cb(err('nousb'));
            if (run && run.id !== a.id) run.stop = true;                 // the person waits for this one
            fastId = a.id;
            a.force = true;
            if (!a.url && a.entry) a.url = String(a.entry).replace(/[?#].*$/, '').replace(/[^/]*$/, '');
            set(a.id, { name: nm(a.name) || a.id, url: a.url, entry: a.entry, v: a.version || '', q: 1, state: 'queued', err: '', done: 0, total: 0 });
            var finished = false;
            function watch() {
                var r = rec(a.id);
                if (finished || !r) return;
                if (r.plan && r.plan.length && r.step) prog(Math.min(0.99, r.sp || 0), { plan: r.plan, step: r.step, sx: r.sx || {}, tm: r.tm || {} });
                else if (r.total) prog(Math.min(0.99, r.done / r.total));
                if (r.state === 'saved' && r.sv === (a.version || '')) { finished = true; fastId = null; fns = fns.filter(function (f) { return f !== watch; }); prog(1); cb(null); }
                else if (r.state === 'error' || r.state === 'wait') { finished = true; fastId = null; fns = fns.filter(function (f) { return f !== watch; }); cb(err(r.err || 'error')); }
            }
            fns.push(watch);
            (function waitFree() { if (run && run.id !== a.id) return setTimeout(waitFree, 200); kick(0); })();
        });
    }

    // the steps of an install for the start screen: { now: text of the running step, list: [{ text, state: done | now | todo }] }
    function size1(n) { n = +n || 0; return n < 1048576 ? Math.max(1, Math.round(n / 1024)) + ' KB' : (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + ' MB'; }
    function stepText(name, x, fin) {
        x = x || {};
        var k = name === 'check' && fin && x.c !== undefined ? 'auStep_checked' : 'auStep_' + name;
        return t(k).replace('%o', x.o || '?').replace('%c', x.c || 0).replace('%d', x.d || 0).replace('%k', x.k || 0).replace('%n', x.n || 0)
            .replace('%s', size1(name === 'patch' ? x.ps : name === 'zip' ? x.zs : x.cs));
    }
    function secs(ms) { return ms < 10000 ? (ms / 1000).toFixed(1) + ' s' : ms < 120000 ? Math.round(ms / 1000) + ' s' : Math.floor(ms / 60000) + ' min ' + Math.round(ms % 60000 / 1000) + ' s'; }
    function stepsView(st, allDone) {
        if (!st || !st.plan) return null;
        var cur = st.plan.indexOf(st.step), list = st.plan.map(function (n, i) {
            var state = allDone || i < cur ? 'done' : i === cur ? 'now' : 'todo';
            var ms = state === 'done' && st.tm ? st.tm[n] : 0;
            return { name: n, text: stepText(n, st.sx, state === 'done') + (ms >= 50 ? ' · ' + secs(ms) : ''), state: state, ms: ms || 0 };
        });
        return { now: cur >= 0 ? list[cur].text : '', n: cur + 1, of: list.length, list: list };
    }

    function init(o) {
        gamePage = !!(o && o.game);
        if (started) return;
        started = true;
        if (!supported()) return;
        try { tizen.filesystem.addStorageStateChangeListener(function () { found = {}; moved = {}; kick(3000); }); } catch (e) {}
        if (typeof NetMode !== 'undefined' && NetMode.onChange) NetMode.onChange(function (i) { if (i.mode === 'online') kick(5000); else stop(); });
        // the game page: not while the app is still loading
        kick(gamePage ? 30000 : 8000);
    }
    function remove(id, cb) {
        cb = cb || function () {};
        find(id, function (copy) {
            delete load().apps[id]; save(); delete found[id];
            if (!copy) return cb(null);
            UsbFs.remove(UsbFs.parent(copy.dir) + '/' + SAVED, function () { rmdir(copy.dir, cb); });
        });
    }

    // an installed copy that did not start on this TV (GameHost.usbToOnline): that version opens online until a newer one is
    // installed or the person picks "Opens from: USB" again. TV-wide arc_dev_appusb_fail { <id>: { v, why, at } }
    var FAIL = 'arc_dev_appusb_fail';
    function failed(id, v) {
        var all = lsGet(FAIL) || {}, f, k;
        // noted before build 196 (file:// pages, which the TV never ran): forgotten, the new way is tried
        for (k in all) if (!all[k] || !(all[k].b >= 196)) delete all[k];
        f = all[id];
        if (f && (!v || f.v === v)) return true;
        // two apps whose page never ran from the drive: this TV does not open USB pages at all, every app opens online
        return Object.keys(all).filter(function (k) { return all[k] && all[k].why === 'silent'; }).length >= 2;
    }
    function setFailed(id, v, why) { var f = lsGet(FAIL) || {}; f[id] = { v: String(v || ''), why: String(why || ''), at: Date.now(), b: typeof AppBoot !== 'undefined' && AppBoot.build ? +AppBoot.build() || 196 : 196 }; lsSet(FAIL, f); }
    function clearFailed(id) { if (!id) { try { localStorage.removeItem(FAIL); } catch (e) {} return; } var f = lsGet(FAIL) || {}; if (f[id]) { delete f[id]; lsSet(FAIL, f); } }

    return { failed: failed, setFailed: setFailed, clearFailed: clearFailed, supported: supported, on: on, setOn: setOn, init: init, want: want, refresh: refresh, has: has, size: size, installed: installed, install: install, pick: pick, find: find, readFile: readFile,
             list: list, details: details, remove: remove, onChange: function (fn) { fns.push(fn); }, offChange: function (fn) { fns = fns.filter(function (f) { return f !== fn; }); },
             probe: probe, migrate: migrate, stepsView: stepsView, lastSteps: function (id) { var r = rec(id); return r && r.plan ? { plan: r.plan, step: r.step, sx: r.sx || {}, tm: r.tm || {} } : null; }, ROOT: ROOT, now: function () { kick(0); }, _state: function () { return { run: run && run.id, st: load() }; } };
})();
if (typeof module !== 'undefined') module.exports = AppUsb;
