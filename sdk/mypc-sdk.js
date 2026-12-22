/* My PC SDK v1: makes a web game or app run inside My PC (Samsung TV / browser).
 * Guide: https://imad-os.github.io/g/sdk/GUIDE.md
 *
 * Include it, then call MyPC.init() once:
 *
 *   <script src="https://imad-os.github.io/g/sdk/mypc-sdk.js"></script>
 *   MyPC.init({
 *       onInit:    function (info) { ...load assets, MyPC.progress(0..1)...; MyPC.ready(); },
 *       onStart:   function () { ...start the loop... },
 *       onPause:   function () { ...stop the loop, mute... },
 *       onResume:  function () { ...restart the loop... },
 *       onDestroy: function () { ...stop everything, close the AudioContext... },
 *       onSave:    function (why) { ...MyPC.save(...) now; may return a Promise... },  // API 29: Quit ('quit') / background; API 30: 'pause'
 *       onInput:   function (action, pressed, repeat, dev) { ... },  // optional
 *       onMenu:    function (id) { ... }                            // optional, see setMenu()
 *   });
 *
 * Inside My PC the app runs in a sandboxed iframe on its own origin. My PC owns the remote: it
 * sends input actions, opens the pause menu on Back and closes the app. Opened directly in a
 * browser ("standalone"), the SDK plays the host itself: keyboard input, localStorage saves,
 * Esc / P = pause, so the app can be developed and tested anywhere.
 *
 * Input actions: left right up down jump run confirm cancel pause menu
 *   Every controller button, trigger and stick: MyPC.gamepad (API 9). Game controllers come first: use all of them.
 * Web requests without CORS limits, AI services and the microphone: MyPC.net, MyPC.ai, MyPC.mic (API 10).
 * Speech to text (the player speaks, the app gets the words): MyPC.stt (API 24).
 * MyMusic for games: the profile's playlists and favourite radio stations, played under the app, JSON only: MyPC.music (API 27).
 * Errors (uncaught, failed files, MyPC.fail, MyPC.report(error, data)) are saved by My PC for the App Store Manager (API 11).
 * Push notifications: MyPC.notify.request() / status(), MyPC.launch (the notification that opened the app) (API 12).
 * Google Drive of the profile (one sign-in in My PC, no token in the app): MyPC.drive (API 14).
 * Paused under My PC's menu the app gets no key, no gamepad, its media pause (and with no onPause its frames wait) (API 15).
 * The TV's USB drives (MyPC.usb) and copies between Google Drive and USB drives done by My PC (MyPC.copy) (API 16, TV only).
 * The TV's own video player (MyPC.video), the remote's Back for the app's own screens (MyPC.back), CH + / CH - and the
 *   media keys (MyPC.init({ keys: ['channel', 'media'] })), My PC's on-screen keyboard (MyPC.text.keyboard) (API 17).
 * Which controller each pad is (brand, model, layout) and the name printed on each of its buttons: MyPC.gamepad.label(i, dev) (API 20).
 * The copy My PC saved on a USB drive for when the internet fails (MyPC.offline true): fetch() of the app's own files is served
 *   from the drive and localStorage is kept in memory (API 23). Use fetch (not XMLHttpRequest) for your files.
 *   'menu' = gamepad Start or Select pressed alone; only sent to apps that init with { ownMenu: true }.
 *   Only the TV remote's Back, or holding Start + Select together 1 s, opens My PC's menu; Esc / Backspace are 'cancel'.
 * Written in ES5 so it loads anywhere; My PC itself supports Samsung TVs from 2024 (Tizen 8+).
 */
var MyPC = (function () {
    'use strict';

    var VERSION = 1, API = 31, HELLO_WAIT = 1200;
    var handlers = {}, info = null, data = {}, started = false, destroyed = false, isReady = false;
    var hosted = false, hostWin = null, hostOrigin = '*', helloTimer = 0;
    var down = {};                       // action -> number of keys / buttons holding it
    var menuItems = [];
    var standalonePaused = false, uiBlock = false, ownBack = false, quitting = false;
    // Edge on an Xbox: the controller is for the page, not for the mouse pointer (the property exists only there; GUIDE section 5)
    try { if (typeof navigator !== 'undefined' && 'gamepadInputEmulation' in navigator) navigator.gamepadInputEmulation = 'gamepad'; } catch (eXb) {}

    /* ---------------- the copy saved on a USB drive (API 23) ----------------
     * My PC saves installed apps on a plugged USB drive and opens that copy ONLY when the internet does not work, as
     * file://<drive>/MyPC/apps/<id>/<version>/<entry>?mypc_usb=<levels of the entry + 1>, in a frame with no origin of its own
     * (on the TV every file:// page could otherwise share My PC's storage). Here, as soon as this file runs (include it first):
     *  - fetch() of the app's own files: read from the drive (the page itself if the TV allows it, else through My PC);
     *  - localStorage / sessionStorage refused to a page with no origin: a memory copy (keep saves in MyPC.save). */
    // build 196: My PC builds the copy's page itself (js/core/usb-page.js, srcdoc: the TV runs no file:// page in a frame);
    // its first script (window.MYPC_USB) already serves the app's files, so nothing more is done here
    var usbCopy = typeof location !== 'undefined' && (/[?&]mypc_usb=\d/.test(location.search) || !!(typeof window !== 'undefined' && window.MYPC_USB)), usbReqs = {}, usbRid = 0;
    var MIME = { js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', css: 'text/css', html: 'text/html', htm: 'text/html', txt: 'text/plain', svg: 'image/svg+xml',
                 png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4',
                 mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm', glb: 'model/gltf-binary', gltf: 'model/gltf+json', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf' };
    function memStorage() {
        var d = {};
        return { getItem: function (k) { k = String(k); return Object.prototype.hasOwnProperty.call(d, k) ? d[k] : null; }, setItem: function (k, v) { d[String(k)] = String(v); },
                 removeItem: function (k) { delete d[String(k)]; }, clear: function () { d = {}; }, key: function (i) { return Object.keys(d)[i] || null; },
                 get length() { return Object.keys(d).length; } };
    }
    function usbShims() {
        ['localStorage', 'sessionStorage'].forEach(function (n) {
            try { window[n].getItem('mypc'); } catch (e) { try { Object.defineProperty(window, n, { value: memStorage(), configurable: true }); } catch (x) {} }
        });
        var nativeFetch = window.fetch, depth = +(/[?&]mypc_usb=(\d+)/.exec(location.search) || [0, 1])[1];
        var root = location.href.replace(/[?#].*$/, '').replace(/[^\/]*$/, '');
        for (var i = 1; i < depth; i++) root = root.replace(/[^\/]*\/$/, '');
        if (typeof nativeFetch !== 'function' || typeof Promise === 'undefined') return;
        function viaPage(url) {
            return new Promise(function (ok, no) {
                var x = new XMLHttpRequest();
                try { x.open('GET', url, true); x.responseType = 'arraybuffer'; } catch (e) { return no(e); }
                x.onload = function () { if ((x.status === 0 || x.status === 200) && x.response && x.response.byteLength) ok({ b: x.response, s: 200 }); else no(new Error('no file')); };
                x.onerror = function () { no(new Error('no file')); };
                try { x.send(); } catch (e2) { no(e2); }
            });
        }
        function viaHost(rel) {
            return new Promise(function (ok, no) {
                var rid = ++usbRid, t = setTimeout(function () { delete usbReqs[rid]; no(new TypeError('Failed to fetch')); }, 30000);
                usbReqs[rid] = function (d) { clearTimeout(t); if (d.b) ok({ b: d.b, s: 200 }); else if (d.error === 'missing') ok({ b: null, s: 404 }); else no(new TypeError('Failed to fetch')); };
                try { (hostWin || window.parent).postMessage({ mypc: VERSION, type: 'usbfile', data: { rid: rid, p: rel } }, '*'); } catch (e) { no(e); }
            });
        }
        window.fetch = function (input, init) {
            var url = typeof input === 'string' ? input : input && input.url, abs = '', args = arguments;
            try { abs = new URL(String(url), location.href).href; } catch (e) {}
            if (!abs || abs.indexOf(root) !== 0 || (init && init.method && !/^(GET|HEAD)$/i.test(init.method))) return nativeFetch.apply(window, args);
            var rel = abs.slice(root.length).replace(/[?#].*$/, '');
            try { rel = decodeURIComponent(rel); } catch (e2) {}
            var ext = (/\.([a-z0-9]+)$/i.exec(rel) || [0, ''])[1].toLowerCase();
            return viaPage(abs).then(null, function () { return viaHost(rel); }).then(function (r) {
                return new Response(r.b, { status: r.s, statusText: r.s === 200 ? 'OK' : 'Not Found', headers: { 'Content-Type': MIME[ext] || 'application/octet-stream' } });
            });
        };
    }
    if (usbCopy && !(window.MYPC_USB && window.MYPC_USB.shim)) { try { usbShims(); } catch (e) {} }

    function call(name) {
        var f = handlers[name];
        if (typeof f !== 'function') return;
        try { return f.apply(null, Array.prototype.slice.call(arguments, 1)); }
        catch (e) { try { console.error('[MyPC] ' + name + ': ' + (e && e.stack || e)); } catch (e2) {} report(e, null, 'handler', name); }
    }

    function post(type, d) {
        if (!hosted || !hostWin) return;
        try { hostWin.postMessage({ mypc: VERSION, type: type, data: d === undefined ? null : d }, hostOrigin); } catch (e) {}
    }

    /* ---------------- freeze: while My PC's menu (or one of its screens) is over the app (API 15) ----------------
     * The app must not see any button while it is paused (owner rule). Between 'pause' and 'resume':
     *  - keys pressed inside the frame never reach the app's own listeners (a capture listener on window, added as
     *    soon as this file runs: include the SDK first); My PC still gets them, so Back resumes;
     *  - navigator.getGamepads() returns no pads, so a game that reads the pads itself sees none;
     *  - <audio> / <video> that were playing are paused and played again on resume;
     *  - an app with NO onPause handler (it cannot stop itself) is held still: its requestAnimationFrame callbacks
     *    wait and run on resume (like a hidden browser tab), its AudioContexts are suspended and resumed.
     * Apps with onPause stop their own loop and sound there (required, section 4 of the guide). */
    var frozen = false, frozenMedia = [], frozenCtx = [], heldRaf = [], media = [], ctxs = [];
    /* The player's settings reach navigator.getGamepads() too (API 21, owner request 2026-11-12):
     *  - My PC's menu > App settings > "Read the controllers directly" = Blocked (the default, owner 2026-11-13): no pads at all (the app only gets
     *    them through onInput / MyPC.gamepad, which My PC sends);
     *  - Control Panel > Gaming > Map the buttons (or the A <-> B swap): the pads come with their buttons in that order, so
     *    buttons[0] is the button the player made A. Same objects every call (no allocation per frame). */
    var padDirect = !framed(), padMaps = {}, padWrap = {};
    function mappedPads(list) {
        var out = list, i, p, m, w, j, n;
        for (i = 0; list && i < list.length; i++) {
            p = list[i]; m = p && padMaps[p.index];
            if (!m) continue;
            if (out === list) out = Array.prototype.slice.call(list);
            w = padWrap[p.index] || (padWrap[p.index] = { id: '', index: p.index, connected: true, mapping: '', timestamp: 0, axes: null, buttons: [], vibrationActuator: null, hapticActuators: null });
            w.id = p.id; w.connected = p.connected; w.mapping = p.mapping; w.timestamp = p.timestamp; w.axes = p.axes;
            w.vibrationActuator = p.vibrationActuator || null; w.hapticActuators = p.hapticActuators || null;
            n = p.buttons.length; w.buttons.length = n;
            for (j = 0; j < n; j++) w.buttons[j] = p.buttons[j < m.length && m[j] < n ? m[j] : j];
            out[i] = w;
        }
        return out;
    }
    function freezeKey(e) {
        if (!frozen) return;
        e.stopImmediatePropagation();
        if (e.type !== 'keypress') forwardKey(e, e.type === 'keydown');     // My PC still gets Back, OK, arrows for its menu
        e.preventDefault();
    }
    if (framed()) {
        try {
            window.addEventListener('keydown', freezeKey, true);
            window.addEventListener('keyup', freezeKey, true);
            window.addEventListener('keypress', freezeKey, true);
        } catch (e) {}
        try {
            var realPads = navigator.getGamepads;
            if (typeof realPads === 'function') {
                Object.defineProperty(navigator, 'getGamepads', { configurable: true, writable: true, value: function () {
                    if (frozen || !padDirect) return [null, null, null, null];
                    return mappedPads(realPads.apply(navigator, arguments));
                } });
            }
        } catch (e) {}
        try {
            var realRaf = window.requestAnimationFrame, realCaf = window.cancelAnimationFrame;
            if (typeof realRaf === 'function') {
                window.requestAnimationFrame = function (cb) {
                    var id = realRaf.call(window, function (t) {
                        if (frozen && !handlers.onPause) { heldRaf.push({ id: id, cb: cb }); return; }
                        cb(t);
                    });
                    return id;
                };
                window.cancelAnimationFrame = function (id) {
                    for (var i = heldRaf.length - 1; i >= 0; i--) if (heldRaf[i].id === id) heldRaf.splice(i, 1);
                    return realCaf.call(window, id);
                };
            }
        } catch (e) {}
        try {
            var realPlay = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function () {
                if (media.indexOf(this) < 0) {
                    for (var i = media.length - 1; i >= 0 && media.length >= 32; i--) if (media[i].paused) media.splice(i, 1);   // forget old stopped ones
                    if (media.length < 64) media.push(this);
                }
                return realPlay.apply(this, arguments);
            };
        } catch (e) {}
        try {
            ['AudioContext', 'webkitAudioContext'].forEach(function (n) {
                var Real = window[n];
                if (typeof Real !== 'function' || typeof Reflect === 'undefined') return;
                var Wrapped = function () {
                    var p = Object.getPrototypeOf(this), c = Reflect.construct(Real, Array.prototype.slice.call(arguments), p && p.constructor !== Wrapped && typeof p.constructor === 'function' ? p.constructor : Real);
                    for (var i = ctxs.length - 1; i >= 0; i--) if (ctxs[i].state === 'closed') ctxs.splice(i, 1);
                    ctxs.push(c);
                    return c;
                };
                Wrapped.prototype = Real.prototype;
                try { Object.setPrototypeOf(Wrapped, Real); } catch (e) {}
                window[n] = Wrapped;
            });
        } catch (e) {}
    }
    function freeze() {
        if (frozen) return;
        frozen = true;
        var i;
        for (i = 0; i < media.length; i++) if (!media[i].paused && !media[i].ended) { try { media[i].pause(); frozenMedia.push(media[i]); } catch (e) {} }
        if (!handlers.onPause) for (i = 0; i < ctxs.length; i++) if (ctxs[i].state === 'running') { try { ctxs[i].suspend(); frozenCtx.push(ctxs[i]); } catch (e) {} }
    }
    function thaw(after) {
        if (!frozen) { if (after) after(); return; }
        frozen = false;
        if (after) after();                                  // onResume first: the app restarts what it stopped itself
        var m = frozenMedia, c = frozenCtx, r = heldRaf, i;
        frozenMedia = []; frozenCtx = []; heldRaf = [];
        for (i = 0; i < m.length; i++) if (m[i].paused) { try { var p = m[i].play(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
        for (i = 0; i < c.length; i++) if (c[i].state === 'suspended') { try { c[i].resume(); } catch (e) {} }
        for (i = 0; i < r.length; i++) window.requestAnimationFrame(r[i].cb);
    }

    /* ---------------- error reports (API 11): My PC saves them for the App Store Manager (Errors page) ----------------
     * Uncaught errors, unhandled promise rejections, files that fail to load (script, image, audio...), errors thrown
     * by the handlers given to MyPC.init, MyPC.fail and MyPC.report. Listening starts as soon as this file runs, before
     * MyPC.init: include the SDK first. Each distinct error is sent once; repeats are only counted (every 3 s), at most
     * 20 distinct per page. Standalone (no My PC around) they only go to the console. */
    var errSeen = {}, errKeys = 0, errWait = [], errTimer = 0, ERR_MAX = 20;
    function framed() { try { return window.parent && window.parent !== window; } catch (e) { return true; } }
    function errTarget() {
        if (hosted && hostWin && info && !info.standalone) return hostOrigin;
        try { var a = location.ancestorOrigins; if (a && a.length && !info) return a[0]; } catch (e) {}
        return null;       // not known yet: kept until My PC answers (or dropped if it never does)
    }
    function errPost(m) {
        var to = errTarget();
        if (!to) { if (!info && errWait.length < ERR_MAX) errWait.push(m); return; }
        try { window.parent.postMessage({ mypc: VERSION, type: 'err', data: m }, to); } catch (e) {}
    }
    function errFlushWait() { var l = errWait; errWait = []; for (var i = 0; i < l.length; i++) errPost(l[i]); }
    function errRepeats() {
        errTimer = 0;
        for (var k in errSeen) if (errSeen[k].more) { var m = errSeen[k].m, r = { kind: m.kind, msg: m.msg, src: m.src, stack: '', n: errSeen[k].more, sdk: API }; errSeen[k].more = 0; errPost(r); }
    }
    function sendErr(kind, msg, stack, src) {
        msg = String(msg === undefined || msg === null || msg === '' ? '(no message)' : msg).slice(0, 300);
        src = String(src || '').slice(0, 200);
        if (!framed() || (info && info.standalone)) return;                          // standalone: the console has it
        var key = kind + '|' + msg + '|' + src, s = errSeen[key];
        if (s) { s.more++; if (!errTimer) errTimer = setTimeout(errRepeats, 3000); return; }
        if (errKeys >= ERR_MAX) return;
        errKeys++;
        var m = { kind: kind, msg: msg, stack: String(stack || '').slice(0, 1500), src: src, n: 1, sdk: API };
        errSeen[key] = { m: m, more: 0 };
        errPost(m);
    }
    function short(u) { return String(u || '').replace(/^https?:\/\/[^\/]+/, '').replace(/[?#].*$/, ''); }
    // MyPC.report(error, data): data is any small JSON value (what the app was doing), kept with the report
    function report(e, data, kind, where) {
        var msg = e && e.message !== undefined ? e.message : e, extra = '';
        if (data !== undefined && data !== null) { try { extra = ' | ' + JSON.stringify(data); } catch (x) { extra = ' | ' + String(data); } }
        sendErr(kind || 'report', (where ? where + ': ' : '') + String(msg) + extra.slice(0, 200), e && e.stack, '');
    }
    try {
        window.addEventListener('error', function (e) {
            var t = e.target;
            if (t && t !== window && t.tagName) { sendErr('resource', 'Could not load ' + String(t.tagName).toLowerCase() + ' ' + short(t.src || t.href || t.currentSrc), '', short(t.src || t.href)); return; }
            sendErr('error', e.message || (e.error && e.error.message), e.error && e.error.stack, e.filename ? short(e.filename) + ':' + e.lineno + ':' + e.colno : '');
        }, true);                                                                    // capture: also files that fail to load
        window.addEventListener('unhandledrejection', function (e) {
            var r = e.reason;
            sendErr('rejection', 'Unhandled promise: ' + (r && r.message !== undefined ? r.message : String(r)), r && r.stack, '');
        });
    } catch (e) {}

    /* ---------------- input state ---------------- */

    function setInput(action, pressed, repeat, dev) {
        if (!repeat) down[action] = Math.max(0, (down[action] || 0) + (pressed ? 1 : -1));
        var r = call('onInput', action, pressed, !!repeat, dev || 'keys');
        // API 18: the remote's Back reaches the app as 'cancel'; onInput returning false (or no onInput at all) = nothing
        // left to close here (the app's first screen): My PC shows its own menu
        if (hosted && action === 'cancel' && pressed && !repeat && (r === false || typeof handlers.onInput !== 'function')) post('unhandled', { action: 'cancel' });
    }
    function releaseAll() { for (var a in down) if (down[a] > 0) { down[a] = 0; call('onInput', a, false, false, 'keys'); } }

    /* ---------------- messages from My PC ---------------- */

    function onMessage(e) {
        var m = e.data;
        if (!m || m.mypc !== VERSION || typeof m.type !== 'string') return;
        if (hosted && e.source !== hostWin) return;
        if (!hosted && usbCopy && e.source !== window.parent) return;
        var d = m.data || {};
        switch (m.type) {
            case 'init':
                if (info) return;
                clearTimeout(helloTimer);
                hosted = true; hostWin = e.source; hostOrigin = e.origin && e.origin !== 'null' ? e.origin : '*';
                data = d.data || {};
                pub.app_config = plainObject(d.config) ? d.config : {};
                pub.launch = plainObject(d.launch) ? d.launch : null;
                info = { standalone: false, lang: d.lang || 'en', rtl: !!d.rtl, volume: d.volume || { music: 0.7, sfx: 0.8 },
                         profile: d.profile || { id: 'p1', name: '' }, quality: d.quality || { tier: 'mid' }, app: d.app || {}, bridges: d.bridges || null, notify: d.notify || 0 };
                stt._init(d.stt);
                if (info.rtl) document.documentElement.setAttribute('dir', 'rtl');
                document.documentElement.setAttribute('lang', info.lang);
                multiplayer._enable(d.mp === 1 ? 'shell' : 'none');       // false on an older My PC: apps hide the multiplayer feature
                errFlushWait();
                call('onInit', info);
                text._start();
                break;
            case 'start': if (!started) { started = true; call('onStart'); } break;
            case 'pause': releaseAll(); gamepad._release(); call('onPause'); freeze(); break;
            case 'resume': thaw(function () { call('onResume'); }); break;
            case 'quit': saveThen(d && +d.wait > 0 ? Math.min(+d.wait, 10000) : 2700, 'quit', function () { post('bye'); }); break;
            case 'flush': saveThen(0, d && d.why === 'pause' ? 'pause' : 'background', null); break;
            case 'destroy': destroyNow(); break;
            case 'input': setInput(d.action, !!d.pressed, d.repeat, d.dev); break;
            case 'menu': call('onMenu', d.id); break;
            case 'volume': if (info) { info.volume = d; call('onVolume', d); } break;
            case 'mp': multiplayer._message(d); break;
            case 'pad': pad._message(d); break;
            case 'ble-event': bluetooth._message(d); break;
            case 'sensors': sensors._message(d); break;
            case 'gp': gamepad._message(d); break;
            case 'btn': if (d && typeof d.n === 'string') buttons._emit(d.n, !!d.d, !!d.r, typeof d.l === 'string' ? d.l : ''); break;
            case 'net': net._message(d); break;
            case 'ai': ai._message(d); break;
            case 'mic': mic._message(d); break;
            case 'stt': stt._message(d); break;
            case 'notify': notify._message(d); break;
            case 'launch': if (plainObject(d)) { pub.launch = d; call('onLaunch', d); } break;
            case 'text': text._message(d); break;
            case 'drive': drive._message(d); break;
            case 'usb': usb._message(d); break;
            case 'files': files._message(d); break;
            case 'copy': copy._message(d); break;
            case 'open': openApp._message(d); break;
            case 'music': music._message(d); break;
            case 'video': video._message(d); break;
            case 'kb': kb._message(d); break;
            case 'bug': bug._message(d); break;
            case 'usbfile': if (d && usbReqs[d.rid]) { var f = usbReqs[d.rid]; delete usbReqs[d.rid]; f(d); } break;
        }
    }

    /* ---------------- standalone (opened directly in a browser) ---------------- */

    var KEYS = { 37: ['left'], 38: ['up'], 39: ['right'], 40: ['down'], 13: ['confirm', 'jump'], 32: ['jump', 'confirm'], 90: ['jump'],
                 16: ['run'], 88: ['run'], 27: ['cancel'], 8: ['cancel'], 80: ['pause'] };
    var held = {};

    function standaloneKey(e, isDown) {
        if (uiBlock) return;                 // a multiplayer screen is open (standalone)
        // typing in the app's own text field: Backspace deletes, P is a letter (no cancel, no pause); Esc still pauses
        var t = e.target, tag = t && t.tagName;
        if ((tag === 'TEXTAREA' || (t && t.isContentEditable) || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/i.test(t.type || ''))) && e.keyCode !== 27) return;
        var acts = KEYS[e.keyCode];
        if (!acts) return;
        e.preventDefault();
        if (isDown && e.keyCode === 27 && ownBack && !standalonePaused && !e.repeat) { setInput('cancel', true, false, 'keys'); setInput('cancel', false, false, 'keys'); return; }   // MyPC.back(true)
        if (isDown && (e.keyCode === 27 || e.keyCode === 80) && !e.repeat) { togglePause(); return; }
        if (e.keyCode === 27) return;
        if (standalonePaused) return;
        if (isDown && held[e.keyCode]) { for (var i = 0; i < acts.length; i++) if (/left|right|up|down/.test(acts[i])) setInput(acts[i], true, true, 'keys'); return; }
        if (!isDown && !held[e.keyCode]) return;
        held[e.keyCode] = isDown;
        for (var j = 0; j < acts.length; j++) setInput(acts[j], isDown, false, 'keys');
    }
    function togglePause() {
        if (!started) return;
        standalonePaused = !standalonePaused;
        if (standalonePaused) { held = {}; releaseAll(); gamepad._release(); call('onPause'); } else call('onResume');
    }

    /* Quit in My PC's menu (API 29, build 213): the app saves BEFORE its page is closed. onSave(why) runs (it may return a Promise:
     * My PC waits for it, up to `wait` ms), then the page's own 'pagehide' and 'beforeunload' listeners (games made for a browser
     * save there), then onDestroy, then My PC is told it can close ('bye'). MyPC.save / localStorage / MyPC.files writes made meanwhile arrive first.
     * why = 'quit' | 'background' (My PC went to the background: the TV may close it; nothing is closed and no 'bye') | 'pause' (API 30:
     * My PC's menu opened over the app; a player account's progress is then uploaded so another device goes on from here). */
    function destroyNow() {
        if (destroyed) return;
        destroyed = true; frozen = false; heldRaf = []; frozenMedia = []; frozenCtx = []; releaseAll(); gamepad._stop(); mic._stop(); stt._stop();
        call('onDestroy');
    }
    function saveThen(wait, why, then) {
        if (destroyed || (why === 'quit' && quitting)) return;
        if (why === 'quit') quitting = true;
        var r, done = false;
        // Quit: then the page's own listeners and onDestroy (games that save there keep their progress too), then 'bye'
        function end() { if (done) return; done = true; if (why === 'quit') { pageEvents(); destroyNow(); } if (then) then(); }
        r = call('onSave', why);
        if (r && typeof r.then === 'function' && then) { r.then(end, end); setTimeout(end, wait); }
        else end();
    }
    function pageEvents() {
        ['pagehide', 'beforeunload'].forEach(function (n) {
            var ev;
            try { ev = n === 'pagehide' && typeof PageTransitionEvent === 'function' ? new PageTransitionEvent(n, { persisted: false }) : new Event(n, { cancelable: n === 'beforeunload' }); } catch (e) { return; }
            try { window.dispatchEvent(ev); } catch (e2) {}
        });
    }

    function goStandalone() {
        if (info) return;
        hosted = false;
        var lang = (navigator.language || 'en').slice(0, 2);
        info = { standalone: true, lang: lang, rtl: lang === 'ar', volume: { music: 0.7, sfx: 0.8 }, profile: { id: 'local', name: '' }, quality: { tier: 'high' }, app: {} };
        errWait = [];
        try { data = JSON.parse(localStorage.getItem('mypc_' + location.pathname) || '{}') || {}; } catch (e) { data = {}; }
        try { var m = /[?&]app_config=([^&#]*)/.exec(location.search); var c = m && JSON.parse(decodeURIComponent(m[1])); pub.app_config = plainObject(c) ? c : {}; } catch (e) { pub.app_config = {}; }
        document.addEventListener('keydown', function (e) { standaloneKey(e, true); });
        document.addEventListener('keyup', function (e) { standaloneKey(e, false); });
        window.addEventListener('blur', function () { held = {}; releaseAll(); });
        multiplayer._enable('local');
        call('onInit', info);
        gamepad._standalone();
        if (handlers.pad) pad.init(plainObject(handlers.pad) ? handlers.pad : {});       // MyPC.init({ pad: true }): the pad on a phone, standalone
    }

    /* ---------------- API ---------------- */

    function init(h) {
        if (handlers.__init) return;
        handlers = h || {};
        handlers.__init = true;
        window.addEventListener('message', onMessage);
        if (window.parent && window.parent !== window) {
            // in a frame: say hello to My PC (it answers with "init"); keys pressed while the frame
            // has focus (mouse click on a PC) are forwarded so the host still gets Back, arrows...
            hosted = true; hostWin = window.parent;
            var keys = Array.isArray(handlers.keys) ? handlers.keys.filter(function (k) { return k === 'channel' || k === 'media' || k === 'buttons'; }) : [];
            // MyPC.init({ uses: ['photos', 'videos', 'music'] }) (API 26): the built-in apps MyPC.open shows files in, got ready by My PC now
            var uses = Array.isArray(handlers.uses) ? handlers.uses.slice(0, 8).map(String) : null;
            post('hello', { sdk: VERSION, sdkApi: API, title: document.title, ownMenu: handlers.ownMenu === true, pad: handlers.pad === undefined ? null : handlers.pad, keys: keys, uses: uses });
            document.addEventListener('keydown', function (e) { forwardKey(e, true); });
            document.addEventListener('keyup', function (e) { forwardKey(e, false); });
            helloTimer = setTimeout(goStandalone, HELLO_WAIT);   // framed by something that is not My PC
        } else goStandalone();
    }

    function forwardKey(e, isDown) {
        if (!hosted || !info) return;
        // only a real key of the person (owner report 2026-11-29, build 197: "one press is detected as two and B opens My PC's menu"):
        // a game that turns My PC's actions into keyboard events of its own (dispatchEvent) must never get them back from My PC as
        // new presses (every press came twice, or looped; a made-up Back key became My PC's Back and opened its menu)
        if (e.isTrusted === false) return;
        // typing in the app's own text field: keys stay in the field (Esc / the TV's Back still reach My PC)
        var t = e.target, tag = t && t.tagName;
        if ((tag === 'TEXTAREA' || (t && t.isContentEditable) || (tag === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/i.test(t.type || ''))) && e.keyCode !== 27 && e.keyCode !== 10009) return;
        if (KEYS[e.keyCode] || e.keyCode === 10009 || e.keyCode >= 400) { e.preventDefault(); post('key', { keyCode: e.keyCode, down: isDown, repeat: !!e.repeat }); }
    }

    function ready() {
        if (isReady) return;
        isReady = true;
        if (hosted) { post('progress', { p: 1 }); post('ready'); }
        else if (!started) { started = true; call('onStart'); }
    }

    function save(key, value) {
        data[key] = value;
        if (hosted) post('save', { key: String(key), value: value });
        else try { localStorage.setItem('mypc_' + location.pathname, JSON.stringify(data)); } catch (e) {}
    }

    /* ---------------- multiplayer ----------------
     * MyPC.multiplayer.host({ max }) / join(): in My PC the SHELL owns the whole flow (its own screens, the accept dialog,
     * rooms, the connection) and relays peers over postMessage ('mp'). Standalone (the page opened in a browser) the same
     * flow runs here with minimal DOM screens, and two tabs of the same browser find each other (BroadcastChannel +
     * localStorage). The room / offer / answer layer below is internal: apps only ever see peers. */
    /* netlink:begin (identical in js/core/netlink.js and sdk/mypc-sdk.js; tests compare them) */
    var NetLink = (function () {
        'use strict';
        var MAX_MSG = 4096, TX_PER_S = 100, RX_PER_S = 200, CONNECT_MS = 15000, SILENCE_MS = 5000;

        function b64(buf) { var b = new Uint8Array(buf), s = '', i; for (i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); }
        function unb64(str) { var s = atob(str), b = new Uint8Array(s.length), i; for (i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; }
        // an SDP -> a short opaque string (deflate + base64 when the browser can; same-LAN host candidates only)
        function pack(desc) {
            var json = JSON.stringify({ t: desc.type, s: desc.sdp });
            if (typeof CompressionStream === 'function') {
                var cs = new CompressionStream('deflate'), w = cs.writable.getWriter();
                w.write(new TextEncoder().encode(json)); w.close();
                return new Response(cs.readable).arrayBuffer().then(function (buf) { return 'z' + b64(buf); });
            }
            return Promise.resolve('r' + btoa(unescape(encodeURIComponent(json))));
        }
        function unpack(str) {                                 // a broken string = a rejected promise, never a throw (the host's pc is closed)
            return Promise.resolve().then(function () {
                str = String(str || '');
                function parse(json) { var o = JSON.parse(json); return { type: o.t, sdp: o.s }; }
                if (str.charAt(0) === 'z') {
                    var ds = new DecompressionStream('deflate'), w = ds.writable.getWriter();
                    w.write(unb64(str.slice(1))).catch(function () {}); w.close().catch(function () {});
                    return new Response(ds.readable).arrayBuffer().then(function (buf) { return parse(new TextDecoder().decode(buf)); });
                }
                return parse(decodeURIComponent(escape(atob(str.slice(1)))));
            });
        }
        function gathered(pc) {                                // complete SDP: wait for every candidate (at most 5 s)
            return new Promise(function (resolve) {
                if (pc.iceGatheringState === 'complete') return resolve();
                var t = setTimeout(done, 5000);
                function chk() { if (pc.iceGatheringState === 'complete') done(); }
                function done() { pc.removeEventListener('icegatheringstatechange', chk); clearTimeout(t); resolve(); }
                pc.addEventListener('icegatheringstatechange', chk);
            });
        }
        var live = [];                                           // the ping of every open link (pump)
        function newPC() { return new RTCPeerConnection({ iceServers: [] }); }

        // { send(msg) -> boolean, onMessage(fn), onClose(fn), close() }. Messages: any JSON value, 4 KB at most, ordered and reliable;
        // at most 100 per second each way (more are dropped). A ping every second; closed after 5 s of silence.
        // NetLink.pump() runs every open link's ping now: a page whose timers are slowed (the Android app, screen off) calls it.
        function makeConn(pc, dc) {
            var msgH = null, closeH = null, buf = [], closed = false, why = '', last = Date.now(), ping = 0, tx = [], rx = [], sentAt = 0;
            function over(list, max) {
                var t = Date.now(), i = 0;
                while (i < list.length && t - list[i] > 1000) i++;
                if (i) list.splice(0, i);
                if (list.length >= max) return true;
                list.push(t); return false;
            }
            function shut(w) {
                if (closed) return;
                closed = true; why = w; clearInterval(ping);
                var k = live.indexOf(beat); if (k >= 0) live.splice(k, 1);
                try { dc.close(); } catch (e) {}
                try { pc.close(); } catch (e2) {}
                if (closeH) { try { closeH(w); } catch (e3) {} }
            }
            var conn = {
                send: function (m) {
                    if (closed || dc.readyState !== 'open') return false;
                    var s; try { s = JSON.stringify({ m: m }); } catch (e) { return false; }
                    if (s === undefined || s.length > MAX_MSG + 8 || over(tx, TX_PER_S)) return false;
                    try { dc.send(s); return true; } catch (e2) { return false; }
                },
                onMessage: function (fn) { msgH = fn; while (buf.length) fn(buf.shift()); },
                onClose: function (fn) { closeH = fn; if (closed) fn(why); },
                close: function () { shut('closed'); }
            };
            dc.onmessage = function (e) {
                last = Date.now();
                if (typeof e.data !== 'string' || e.data.length > MAX_MSG + 8) return;
                var o; try { o = JSON.parse(e.data); } catch (x) { return; }
                if (!o || !('m' in o) || over(rx, RX_PER_S)) return;      // a ping, or too many
                if (msgH) msgH(o.m); else if (buf.length < 200) buf.push(o.m);
            };
            dc.onclose = function () { shut('closed'); };
            pc.onconnectionstatechange = function () { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') shut('closed'); };
            function beat() {
                var t = Date.now();
                if (closed) return;
                if (t - last > SILENCE_MS) return shut('timeout');
                if (t - sentAt < 800) return;
                sentAt = t;
                try { dc.send('{"p":1}'); } catch (e) {}
            }
            ping = setInterval(beat, 1000); live.push(beat);
            return conn;
        }
        // resolves with the connection once the data channel is open (or rejects after 15 s)
        function opened(pc, dc) {
            return new Promise(function (resolve, reject) {
                var t = setTimeout(function () { try { pc.close(); } catch (e) {} reject(new Error('connect')); }, CONNECT_MS);
                function ok() { clearTimeout(t); resolve(makeConn(pc, dc)); }
                if (dc.readyState === 'open') ok(); else { dc.onopen = ok; }
            });
        }

        // GUEST: offer() -> { offer: string, connect(answerString) -> Promise<conn>, cancel() }
        function offer() {
            var pc = newPC(), dc = pc.createDataChannel('mypc');
            return pc.createOffer().then(function (o) { return pc.setLocalDescription(o); })
                .then(function () { return gathered(pc); })
                .then(function () { return pack(pc.localDescription); })
                .then(function (str) {
                    return {
                        offer: str,
                        connect: function (answer) { return unpack(answer).then(function (d) { return pc.setRemoteDescription(d); }).then(function () { return opened(pc, dc); }); },
                        cancel: function () { try { pc.close(); } catch (e) {} }
                    };
                }, function (e) { try { pc.close(); } catch (x) {} throw e; });
        }
        // HOST: answer(offerString) -> { answer: string, connected: Promise<conn>, cancel() }
        function answer(offerStr) {
            var pc = newPC(), dcP = new Promise(function (resolve) { pc.ondatachannel = function (e) { resolve(e.channel); }; });
            return unpack(offerStr).then(function (d) { return pc.setRemoteDescription(d); })
                .then(function () { return pc.createAnswer(); })
                .then(function (a) { return pc.setLocalDescription(a); })
                .then(function () { return gathered(pc); })
                .then(function () { return pack(pc.localDescription); })
                .then(function (str) {
                    return { answer: str, connected: dcP.then(function (dc) { return opened(pc, dc); }), cancel: function () { try { pc.close(); } catch (e) {} } };
                }, function (e) { try { pc.close(); } catch (x) {} throw e; });
        }
        return { offer: offer, answer: answer, MAX_MSG: MAX_MSG, pump: function () { live.slice().forEach(function (b) { b(); }); }, supported: function () { return typeof RTCPeerConnection !== 'undefined'; } };
    })();
    /* netlink:end */

    var multiplayer = (function () {
        var api = { supported: false };
        var mode = 'none', rpcN = 0, waiting = {}, peers = {}, early = {}, sessions = {};
        var MAX_MSG = 4096, NAME = 24;
        var local = null;                                  // standalone signalling

        function err(code) { return { code: code }; }
        function validMsg(m) { var s; try { s = JSON.stringify(m); } catch (e) { return false; } return s !== undefined && s.length <= MAX_MSG; }

        /* ----- what the app gets: peers and sessions (the same in both modes) ----- */
        function makePeer(id, name, io) {
            var msgH = null, closeH = null, buf = [], closed = false;
            var peer = {
                id: id, name: name,
                send: function (m) { return !closed && validMsg(m) && io.send(m) !== false; },
                onMessage: function (fn) { msgH = fn; while (buf.length) fn(buf.shift()); },
                onClose: function (fn) { closeH = fn; if (closed) fn(); },
                close: function () { if (!closed) io.close(); }
            };
            peer._msg = function (m) {
                if (msgH) { try { msgH(m); } catch (e) { try { console.error('[MyPC] multiplayer: ' + (e && e.stack || e)); } catch (e2) {} } }
                else if (buf.length < 200) buf.push(m);
            };
            peer._closed = function () {
                if (closed) return;
                closed = true;
                for (var k in sessions) sessions[k]._drop(peer);
                delete peers[id];
                if (closeH) { try { closeH(); } catch (e) {} }
            };
            return peer;
        }
        function makeSession(id, closeIo) {
            var list = [], handler = null, buf = [], s = {
                peers: list,
                onPeer: function (fn) { handler = fn; while (buf.length) fn(buf.shift()); },
                close: function () { closeIo(); }
            };
            s._add = function (p) { list.push(p); if (handler) { try { handler(p); } catch (e) {} } else buf.push(p); };
            s._drop = function (p) { var i = list.indexOf(p); if (i >= 0) list.splice(i, 1); };
            sessions[id] = s;
            return s;
        }

        /* ----- in My PC: everything goes to the shell ----- */
        function rpc(op, args) {
            return new Promise(function (resolve, reject) {
                var n = ++rpcN;
                waiting[n] = function (c, res) { if (c) reject(err(c)); else resolve(res); };
                post('mp', { rid: n, op: op, args: args || {} });
            });
        }
        function shellPeer(id, name) {
            var p = makePeer(id, name, { send: function (m) { post('mp', { op: 'send', args: { peer: id, msg: m } }); return true; },
                                         close: function () { post('mp', { op: 'closePeer', args: { peer: id } }); } });
            peers[id] = p;
            var q = early[id]; delete early[id];
            while (q && q.length) p._msg(q.shift());
            return p;
        }
        api._message = function (d) {                      // from the shell
            if (typeof d.rid === 'number') { var w = waiting[d.rid]; delete waiting[d.rid]; if (w) w(d.error, d.result); return; }
            var x = d.data || {};
            if (d.ev === 'peer') { var s = sessions[x.session]; if (s) s._add(shellPeer(x.id, x.name)); }
            else if (d.ev === 'msg') { if (peers[x.peer]) peers[x.peer]._msg(x.msg); else (early[x.peer] = early[x.peer] || []).push(x.msg); }
            else if (d.ev === 'close') { if (peers[x.peer]) peers[x.peer]._closed(); }
        };

        /* ----- standalone: minimal screens ----- */
        var TXT = {
            en: { openT: 'Open a room', openB: 'Open room', joinT: 'Join a friend', joinX: 'Open rooms of this game. The list updates by itself.', none: 'No rooms yet.', wait: 'Waiting for %s to accept...', conn: 'Connecting...', wants: '%s wants to join', yes: 'Accept', no: 'Decline', cancel: 'Cancel', pl: '%s player(s)', e_denied: 'The host said no', e_gone: 'The room is closed', e_timeout: 'No answer from the host', e_connect: "Couldn't connect (same Wi-Fi?)", e_offline: 'No connection' },
            fr: { openT: 'Ouvrir une salle', openB: 'Ouvrir la salle', joinT: 'Rejoindre un ami', joinX: 'Salles ouvertes de ce jeu. La liste se met à jour seule.', none: 'Aucune salle.', wait: "En attente de l'accord de %s...", conn: 'Connexion...', wants: '%s veut rejoindre', yes: 'Accepter', no: 'Refuser', cancel: 'Annuler', pl: '%s joueur(s)', e_denied: "L'hôte a refusé", e_gone: 'La salle est fermée', e_timeout: "Pas de réponse de l'hôte", e_connect: 'Connexion impossible (même Wi-Fi ?)', e_offline: 'Pas de connexion' },
            es: { openT: 'Abrir una sala', openB: 'Abrir sala', joinT: 'Unirse a un amigo', joinX: 'Salas abiertas de este juego. La lista se actualiza sola.', none: 'Aún no hay salas.', wait: 'Esperando a que %s acepte...', conn: 'Conectando...', wants: '%s quiere unirse', yes: 'Aceptar', no: 'Rechazar', cancel: 'Cancelar', pl: '%s jugador(es)', e_denied: 'El anfitrión dijo que no', e_gone: 'La sala está cerrada', e_timeout: 'El anfitrión no respondió', e_connect: 'No se pudo conectar (¿mismo Wi-Fi?)', e_offline: 'Sin conexión' },
            ar: { openT: 'فتح غرفة', openB: 'فتح الغرفة', joinT: 'الانضمام إلى صديق', joinX: 'الغرف المفتوحة لهذه اللعبة. تتحدث القائمة تلقائياً.', none: 'لا توجد غرف بعد.', wait: 'بانتظار موافقة %s...', conn: 'جارٍ الاتصال...', wants: '%s يريد الانضمام', yes: 'قبول', no: 'رفض', cancel: 'إلغاء', pl: '%s لاعب', e_denied: 'رفض المضيف', e_gone: 'الغرفة مغلقة', e_timeout: 'لا رد من المضيف', e_connect: 'تعذر الاتصال (نفس الشبكة؟)', e_offline: 'لا يوجد اتصال' }
        };
        function tx(k) { var l = (info && info.lang) || 'en'; return (TXT[l] || TXT.en)[k]; }
        var box = null, keyH = null;
        // { title, text, items: [{ label, sub, run }], buttons: [{ label, run, primary }], cancel }
        function show(o) {
            hide(true);
            box = document.createElement('div');
            box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true');
            box.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483000;background:rgba(10,15,44,.96);color:#fff;font:600 3.2vh Arial,sans-serif;padding:8vh 8vw;overflow:auto;' + (info && info.rtl ? 'direction:rtl;' : '');
            var h = document.createElement('div'); h.style.cssText = 'font-size:5vh;color:#ffd23f;margin-bottom:2vh'; h.textContent = o.title; box.appendChild(h);
            var t = document.createElement('div'); t.style.cssText = 'margin-bottom:3vh;color:#cfe9ff'; t.textContent = o.text || ''; box.appendChild(t);
            var btns = [];
            function add(label, run, primary, sub) {
                var b = document.createElement('button');
                b.style.cssText = 'display:block;margin:0 0 1.2vh;padding:1.6vh 2vw;border:0;border-radius:1vh;font:inherit;color:' + (primary ? '#000' : '#fff') + ';background:' + (primary ? '#4cc2ff' : '#1a2250') + ';min-width:40vw;text-align:start;cursor:pointer';
                b.textContent = label + (sub ? '  ·  ' + sub : '');
                b.onfocus = function () { b.style.outline = '0.5vh solid #fff'; }; b.onblur = function () { b.style.outline = 'none'; };
                b.onclick = run; box.appendChild(b); btns.push(b);
            }
            (o.items || []).forEach(function (i) { add(i.label, i.run, false, i.sub); });
            if (!(o.items || []).length && o.empty) { var e = document.createElement('div'); e.textContent = o.empty; e.style.margin = '0 0 2vh'; box.appendChild(e); }
            (o.buttons || []).forEach(function (b) { add(b.label, b.run, b.primary); });
            document.body.appendChild(box);
            if (btns[0]) btns[0].focus();
            keyH = function (e) {
                var k = e.key; if (!box) return;
                var i = btns.indexOf(document.activeElement);
                if (k === 'ArrowDown' || k === 'ArrowRight') { btns[Math.min(btns.length - 1, i + 1)].focus(); }
                else if (k === 'ArrowUp' || k === 'ArrowLeft') { btns[Math.max(0, i - 1)].focus(); }
                else if (k === 'Escape' || k === 'Backspace') { if (o.cancel) o.cancel(); }
                else if (k !== 'Enter' && k !== ' ' && k !== 'Tab') return;
                if (k !== 'Tab') { e.preventDefault(); e.stopPropagation(); if ((k === 'Enter' || k === ' ') && document.activeElement && document.activeElement.click) document.activeElement.click(); }
            };
            document.addEventListener('keydown', keyH, true);
            return btns;
        }
        function hide(keepBlock) {
            if (box && box.parentNode) box.parentNode.removeChild(box);
            box = null;
            if (keyH) document.removeEventListener('keydown', keyH, true);
            keyH = null;
            if (!keepBlock) uiBlock = false;
        }
        function standaloneBlock() { uiBlock = true; held = {}; releaseAll(); }
        function note(text, then) { show({ title: '', text: text, buttons: [] }); setTimeout(function () { hide(); if (then) then(); }, 2200); }

        function localEvents() {                           // events of the standalone signalling, by id
            var handlers = {}, buffered = {};
            return {
                deliver: function (ev, d) {
                    var k = ev + ':' + (ev === 'request' || ev === 'closed' ? d.room : d.req);
                    if (handlers[k]) handlers[k](d); else (buffered[k] = buffered[k] || []).push(d);
                },
                on: function (ev, id, fn) { var k = ev + ':' + id, q = buffered[k]; handlers[k] = fn; delete buffered[k]; while (q && q.length) fn(q.shift()); },
                off: function (ev, id) { delete handlers[ev + ':' + id]; delete buffered[ev + ':' + id]; }
            };
        }
        var ev = localEvents();
        function lc(op, args) { return new Promise(function (resolve, reject) { local.call(op, args, function (c, r) { if (c) reject(err(c)); else resolve(r); }); }); }
        function myName() { return (info && info.profile && info.profile.name) || 'Player'; }

        function localHost(max) {
            return new Promise(function (resolve, reject) {
                standaloneBlock();
                function cancel() { hide(); reject(err('cancelled')); }
                show({ title: tx('openT'), text: myName(), buttons: [{ label: tx('openB'), primary: true, run: confirm }, { label: tx('cancel'), run: cancel }], cancel: cancel });
                function confirm() {
                    lc('open', { name: myName(), max: max + 1 }).then(function (r) {
                        hide();
                        var count = 0, pending = 0, queue = [], asking = false, open = true, mine = [];
                        var s = makeSession('local', function () {
                            if (open) { open = false; lc('close', { room: r.id }).catch(function () {}); }
                            ev.off('request', r.id);
                            mine.slice().forEach(function (p) { p.close(); });
                        });
                        function next() {
                            if (asking || !queue.length) return;
                            var q = queue.shift();
                            if (!open || count + pending >= max) { lc('decline', { room: r.id, req: q.id }).catch(function () {}); return next(); }
                            asking = true; standaloneBlock();
                            show({ title: tx('wants').replace('%s', q.name), text: '', buttons: [{ label: tx('yes'), primary: true, run: function () { hide(); asking = false; accept(q); next(); } }, { label: tx('no'), run: function () { hide(); asking = false; lc('decline', { room: r.id, req: q.id }).catch(function () {}); next(); } }],
                                    cancel: function () { hide(); asking = false; lc('decline', { room: r.id, req: q.id }).catch(function () {}); next(); } });
                        }
                        function accept(q) {
                            pending++;
                            NetLink.answer(q.offer).then(function (a) { return lc('accept', { room: r.id, req: q.id, answer: a.answer }).then(function () { return a.connected; }, function (e) { a.cancel(); throw e; }); })
                                .then(function (conn) {
                                    pending--; count++;
                                    var id = 'peer' + Math.random().toString(36).slice(2, 8), p = makePeer(id, q.name, { send: function (m) { return conn.send(m); }, close: function () { conn.close(); } });
                                    peers[id] = p; mine.push(p);
                                    conn.onMessage(function (m) { p._msg(m); });
                                    conn.onClose(function () { mine.splice(mine.indexOf(p), 1); p._closed(); });
                                    s._add(p);
                                    if (count >= max && open) { open = false; lc('close', { room: r.id }).catch(function () {}); }
                                }).catch(function () { pending--; });
                        }
                        ev.on('request', r.id, function (q) { queue.push(q); next(); });
                        resolve(s);
                    }, function (e) { hide(); reject(e); });
                }
            });
        }

        function localJoin() {
            return new Promise(function (resolve, reject) {
                standaloneBlock();
                var done = false, timer = 0, req = null, offer = null;
                function finish(c, res, msg) {
                    if (done) return; done = true; clearInterval(timer);
                    if (offer) offer.cancel();
                    if (req) { lc('cancel', { req: req }).catch(function () {}); ev.off('answer', req); ev.off('denied', req); }
                    if (c) { if (msg) note(msg, function () { reject(err(c)); }); else { hide(); reject(err(c)); } }
                    else { hide(); resolve(res); }
                }
                function cancel() { finish('cancelled'); }
                function refresh() {
                    if (req || done) return;
                    lc('list', {}).then(function (l) {
                        if (req || done) return;
                        show({ title: tx('joinT'), text: tx('joinX'), empty: tx('none'), items: l.map(function (r) { return { label: r.name, sub: tx('pl').replace('%s', r.count), run: function () { pick(r); } }; }),
                               buttons: [{ label: tx('cancel'), run: cancel }], cancel: cancel });
                    }, function (e) { finish(e.code === 'offline' ? 'offline' : 'connect', null, tx('e_offline')); });
                }
                function waitScreen(text) { show({ title: tx('joinT'), text: text, buttons: [{ label: tx('cancel'), run: cancel }], cancel: cancel }); }
                function pick(r) {
                    clearInterval(timer);
                    waitScreen(tx('wait').replace('%s', r.name));
                    NetLink.offer().then(function (o) {
                        if (done) return o.cancel();
                        offer = o;
                        return lc('ask', { room: r.id, name: myName(), offer: o.offer }).then(function (q) {
                            req = q.id;
                            ev.on('denied', req, function (d) { finish(d.why === 'no' ? 'denied' : d.why === 'gone' ? 'gone' : 'timeout', null, tx('e_' + (d.why === 'no' ? 'denied' : d.why === 'gone' ? 'gone' : 'timeout'))); });
                            ev.on('answer', req, function (d) {
                                waitScreen(tx('conn'));
                                o.connect(d.answer).then(function (conn) {
                                    if (done) return conn.close();
                                    var id = 'peer' + Math.random().toString(36).slice(2, 8), p = makePeer(id, r.name, { send: function (m) { return conn.send(m); }, close: function () { conn.close(); } });
                                    peers[id] = p;
                                    conn.onMessage(function (m) { p._msg(m); });
                                    conn.onClose(function () { p._closed(); });
                                    offer = null; req = null;
                                    finish(null, p);
                                }, function () { finish('connect', null, tx('e_connect')); });
                            });
                        });
                    }).catch(function (e) { var c = e && e.code === 'full' ? 'denied' : e && e.code === 'gone' ? 'gone' : e && e.code === 'denied' ? 'denied' : 'connect'; finish(c, null, tx('e_' + c)); });
                }
                refresh(); timer = setInterval(refresh, 3000);
            });
        }

        /* ----- standalone signalling between tabs (BroadcastChannel + localStorage), same limits as the shell ----- */
        function makeLocal() {
            var L = { name: 24, payload: 6000, ttl: 45000, beat: 15000, askTtl: 60000, asksPerMin: 5, opensPerMin: 6, listMax: 20 };
            var KEY = 'mypc_rooms:' + location.pathname, bc;
            try { bc = new BroadcastChannel(KEY); } catch (e) { return null; }
            var mine = null, asks = {}, opens = [], askRate = [];
            function reg() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
            function save(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }
            function rid(n) { var s = '', a = 'abcdefghjkmnpqrstuvwxyz23456789'; while (n--) s += a.charAt(Math.floor(Math.random() * a.length)); return s; }
            function rate(list, max) {
                var t = Date.now(), i;
                for (i = list.length - 1; i >= 0; i--) if (t - list[i] > 60000) list.splice(i, 1);
                if (list.length >= max) return false;
                list.push(t); return true;
            }
            function clean(s) { return typeof s === 'string' ? s.replace(/\s+/g, ' ').slice(0, L.name) : ''; }
            function refresh() {
                if (!mine) return;
                var o = reg();
                if (!o[mine.id]) { clearInterval(mine.timer); var gone = mine; mine = null; ev.deliver('closed', { room: gone.id }); return; }
                o[mine.id].exp = Date.now() + L.ttl; o[mine.id].n = mine.n; save(o);
            }
            function finish(a, why) { clearTimeout(a.timer); delete asks[a.id]; if (why) ev.deliver('denied', { req: a.id, why: why }); }
            bc.onmessage = function (e) {
                var m = e.data, a;
                if (!m || typeof m.t !== 'string') return;
                if (m.t === 'ask' && mine && mine.id === m.room) ev.deliver('request', { room: m.room, id: m.req, name: m.name, offer: m.offer });
                else if (m.t === 'answer' && (a = asks[m.req])) { finish(a, null); ev.deliver('answer', { req: m.req, answer: m.answer }); }
                else if (m.t === 'no' && (a = asks[m.req])) finish(a, 'no');
                else if (m.t === 'closed') for (var k in asks) if (asks[k].room === m.room) finish(asks[k], 'gone');
            };
            window.addEventListener('beforeunload', function () { if (mine) { var o = reg(); delete o[mine.id]; save(o); bc.postMessage({ t: 'closed', room: mine.id }); } });
            var ops = {
                open: function (a, cb) {
                    if (mine) return cb('denied');
                    if (!rate(opens, L.opensPerMin)) return cb('denied');
                    var max = Math.max(2, Math.min(8, Math.floor(+a.max || 2))), o = reg(), r = { id: rid(8), name: clean(a.name) || 'Player', max: max, n: 1, at: Date.now(), exp: Date.now() + L.ttl };
                    o[r.id] = r; save(o);
                    mine = { id: r.id, n: 1, max: max, timer: setInterval(refresh, L.beat) };
                    cb(null, { id: r.id, name: r.name, max: max });
                },
                list: function (a, cb) {
                    var o = reg(), out = [], k;
                    for (k in o) if (o[k] && o[k].exp > Date.now()) out.push(o[k]);
                    out.sort(function (x, y) { return y.at - x.at; });
                    cb(null, out.slice(0, L.listMax).map(function (r) { return { id: r.id, name: r.name, count: r.n }; }));
                },
                ask: function (a, cb) {
                    if (typeof a.room !== 'string' || typeof a.offer !== 'string' || !a.offer || a.offer.length > L.payload) return cb('invalid');
                    if (!rate(askRate, L.asksPerMin)) return cb('denied');
                    var r = reg()[a.room];
                    if (!r || r.exp < Date.now()) return cb('gone');
                    if (r.n >= r.max) return cb('full');
                    var q = { id: rid(10), room: a.room };
                    q.timer = setTimeout(function () { finish(q, 'timeout'); }, L.askTtl);
                    asks[q.id] = q;
                    bc.postMessage({ t: 'ask', room: a.room, req: q.id, name: clean(a.name) || 'Player', offer: a.offer });
                    cb(null, { id: q.id });
                },
                cancel: function (a, cb) { if (asks[a.req]) finish(asks[a.req], null); cb(null, true); },
                accept: function (a, cb) {
                    if (!mine || mine.id !== a.room) return cb('gone');
                    if (typeof a.answer !== 'string' || !a.answer || a.answer.length > L.payload) return cb('invalid');
                    if (mine.n >= mine.max) { bc.postMessage({ t: 'no', req: a.req }); return cb('full'); }
                    mine.n++; refresh();
                    bc.postMessage({ t: 'answer', req: a.req, answer: a.answer });
                    cb(null, true);
                },
                decline: function (a, cb) { if (!mine || mine.id !== a.room) return cb('gone'); bc.postMessage({ t: 'no', req: a.req }); cb(null, true); },
                close: function (a, cb) {
                    if (mine && mine.id === a.room) {
                        clearInterval(mine.timer);
                        var o = reg(); delete o[mine.id]; save(o);
                        bc.postMessage({ t: 'closed', room: mine.id });
                        mine = null;
                    }
                    cb(null, true);
                }
            };
            return { call: function (op, args, cb) { if (!ops.hasOwnProperty(op)) return cb('invalid'); ops[op](args, cb); } };
        }

        api._enable = function (m) {                       // 'shell' (My PC), 'local' (standalone tabs) or 'none' (an older My PC)
            if (typeof Promise === 'undefined' || m === 'none') return;
            if (m === 'shell') { mode = 'shell'; api.supported = true; return; }
            if (!NetLink.supported()) return;
            local = makeLocal();
            if (local) { mode = 'local'; api.supported = true; }
        };

        /* ----- the public API ----- */
        api.host = function (o) {
            o = o || {};
            if (!api.supported) return Promise.reject(err('unavailable'));
            var max = Math.floor(+o.max || 1);
            if (max < 1 || max > 7) return Promise.reject(err('invalid'));
            if (mode === 'local') return localHost(max);
            return rpc('host', { max: max }).then(function (r) { return makeSession(r.session, function () { post('mp', { op: 'closeSession', args: {} }); }); });
        };
        api.join = function () {
            if (!api.supported) return Promise.reject(err('unavailable'));
            if (mode === 'local') return localJoin();
            return rpc('join', {}).then(function (r) { return shellPeer(r.peer.id, r.peer.name); });
        };
        return api;
    })();

    /* ---------------- touch controls: MyPC.pad ----------------
     * In My PC the SHELL draws the touch pad above the app on touch devices (nothing to do for the app; see "Touch controls" in
     * the guide). This bundles the same library for the cases where the app draws it itself: standalone on a phone
     * (MyPC.init({ pad: true })) or a phone that is only a controller (MyPC.pad.init({ force: true, ... })). */
    /* vpad:begin (generated by tools/sync-pad.mjs from sdk/pad/virtual-pad.js: do not edit here) */
    /* Source: https://github.com/imad-os/g_rpg  pad/virtual-pad.js, version 1.0.0 (copied into My PC; docs: sdk/pad/README.md).
     * Changes made in the My PC copy (the original in g_rpg has none of them yet):
     *   1. option `onSettings(open)`: called with true when the settings panel opens (gear button or openSettings()) and with false
     *      when it closes (Close button). My PC pauses the game while the panel is open.
     *   2. floating stick (option `floating`, on by default): a touch anywhere in the left half of the screen puts the stick
     *      there and drives it, like modern mobile games; it goes back to its place when the finger is lifted.
     *   3. option `storage` ({ get(key), set(key, value) }): where the player's layout is kept (My PC passes its own store so
     *      the layout is saved with the device); localStorage otherwise. Button labels are centred.
     *   4. button option `place` ('right' | 'bottom' | 'top' | 'left'): the four face buttons in a diamond, like a Nintendo
     *      controller (A right, B bottom, X top, Y left); optional `color` for the label. Buttons without it stack as before.
     *   5. option `dpad` (true): a D-pad (four arrows in a cross, eight directions when two are pressed) in place of the stick, at
     *      the stick's place and size; it does not float. It sends the same 'left' 'right' 'up' 'down' as the stick.
     *   6. option `home` (true): a round Home button (⌂, like a Nintendo Switch's) below and left of the face buttons; it sends
     *      the action 'home' (key 36, Home). It can be moved like the other controls.
     *   7. the + and Home buttons are in the settings panel's button list like the others (shown / hidden, moved, sized with the
     *      buttons); + is shown by default (unless `pause: false`), Home only with `home: true`. Option `dpadSwitch` (true): the panel
     *      offers a D-pad in place of the stick (saved with the layout; the D-pad does not take the left half of the screen, so
     *      taps reach the game). Option `onHide` (function): the panel offers "Hide the pad" and calls it (the host shows it again).
     *   8. button `place` 'l' | 'r' | 'zl' | 'zr': shoulder buttons, drawn as pills near the top corners like a Nintendo controller's
     *      (L and ZL on the left, R and ZR on the right, ZL / ZR next to them towards the middle); moved and sized like the others.
     *   9. option `mic`: a round microphone button at the top centre, under the + button; it sends the action 'mic' (key 82, R:
     *      the Record key). `mic: true` shows it, `mic: null` only offers it in the settings panel (hidden at first), anything
     *      else leaves it out. VirtualPad.micLive(on, level 0..1) paints it red while the host is recording (with a ring that
     *      follows the level). The phone controller's Buttons mode shows it; the shell's touch pad offers it.
     *  10. option `actions` ([{ label, onClick, primary, danger }]): the host's own buttons, in a row at the top of the settings
     *      panel (the phone controller puts Mode, Advanced settings and Leave there). A tap closes the panel, then calls onClick.
     *  11. multi-touch, every finger on its own (owner request 2026-12-10): a button stays held while ANY finger is on it (two fingers
     *      on one button, one lifted = still held), and a finger can slide from button to button (the one it leaves is let go, the
     *      one it reaches is pressed), like a real pad under a thumb. The stick / D-pad follows only the finger that took it. Touches
     *      that land on no control are not taken by the pad: they reach the page under it (the game: camera drags, taps).
     *  12. option `look` (function (x, y), each -1..1; 0, 0 when the finger is lifted): for a host that shows no game under the pad
     *      (the phone controller), a touch on no control works like a right stick (a camera drag): where the finger lands is the
     *      centre, the stick's radius is a full push, and the centre follows a finger that goes further so turning back answers at
     *      once. One finger at a time; the floating stick's half stays the stick.
     * Do not edit this file in the shell or the SDK: the copies in js/core/virtual-pad.js and inside sdk/mypc-sdk.js are generated
     * from this one with `node tools/sync-pad.mjs` (a test keeps them identical). */
    /* Virtual gamepad for My PC games: a joystick and buttons for phones.
     * Standalone and game-independent: copy this one file into any My PC game.
     *
     *   <script src="virtual-pad.js"></script>          (after the SDK)
     *   VirtualPad.init();                              // joystick + A (OK) + B (run) + pause; shown standalone on touch devices
     *   VirtualPad.init({ id: 'pad', buttons: [{ label: 'A', key: 13 }, { label: 'B', key: 88 }],
     *                     catalog: [{ label: 'A', key: 13 }, { label: 'B', key: 88 }, { label: 'X', key: 77 }, { label: 'Y', key: 90 }] });
     *
     * Customizable by the player: the gear button opens a panel to add or hide buttons (any entry of `catalog`),
     * make the stick and the buttons bigger or smaller, drag everything where it feels right, and reset. The choices
     * are kept on the device (localStorage, per `id`). Options:
     *   buttons  the buttons shown at first          catalog  every button the player may add (default: buttons)
     *   id       name for the saved layout           scale    { stick, btn } starting size multipliers (default 1; use ~1.3 for a pure controller)
     *   pause    false hides the + (pause / menu) button        force    show anywhere (default: standalone on a touch device)
     *   send     function (keyCode, down): route the keys somewhere else (e.g. over the network) instead of pressing them here
     *   dpad     true: a D-pad in place of the stick  home     true: a Home button (action 'home', key 36)
     *   mic      true: a microphone button (action 'mic', key 82); null: offered in the settings panel
     *   actions  [{ label, onClick, primary, danger, id }]: the host's own buttons, at the top of the settings panel
     *   customize false hides the gear button          onAction function (action, down): call the game's own input system for buttons that have an `action`
     *                                                   (e.g. { label: 'A', key: 13, action: 'jump' }); the stick sends 'left' 'right' 'up' 'down'; the pause button 'pause'
     * API: VirtualPad.init(opt), .hide(), .openSettings() (open the settings panel from your own menu), .active(), .micLive(on, level), .version
     * ?pad=1 in the address forces the pad on, ?pad=0 hides it.
     * Without `send` it presses the keys the SDK already reads in standalone mode (arrows, Enter, X, Esc).
     * Key codes: 13 Enter (OK / jump), 32 Space, 88 X (run / fire), 8 Backspace (cancel), 27 Esc (pause menu), 80 P. */
    var VirtualPad = (function () {
        'use strict';
        var DEFAULT = [{ label: 'A', key: 13, place: 'right' }, { label: 'B', key: 88, place: 'bottom' }];     // A B X Y in the Nintendo places, never A B C
        var DIRS = { left: 37, up: 38, right: 39, down: 40 };
        var TXT = {
            en: { opts: 'Pad settings', btns: 'Buttons', stick: 'Stick size', btn: 'Button size', move: 'Move', done: 'Done', reset: 'Reset', close: 'Close', dir: 'Directions', jstick: 'Stick', dpad: 'D-pad', hide: 'Hide the pad', home: 'Home', mic: 'Microphone' },
            fr: { opts: 'Réglages de la manette', btns: 'Boutons', stick: 'Taille du joystick', btn: 'Taille des boutons', move: 'Déplacer', done: 'Terminé', reset: 'Réinitialiser', close: 'Fermer', dir: 'Directions', jstick: 'Joystick', dpad: 'Croix', hide: 'Masquer la manette', home: 'Accueil', mic: 'Micro' },
            es: { opts: 'Ajustes del mando', btns: 'Botones', stick: 'Tamaño del joystick', btn: 'Tamaño de los botones', move: 'Mover', done: 'Listo', reset: 'Restablecer', close: 'Cerrar', dir: 'Direcciones', jstick: 'Joystick', dpad: 'Cruceta', hide: 'Ocultar el mando', home: 'Inicio', mic: 'Micrófono' },
            ar: { opts: 'إعدادات اليد', btns: 'الأزرار', stick: 'حجم العصا', btn: 'حجم الأزرار', move: 'تحريك', done: 'تم', reset: 'إعادة ضبط', close: 'إغلاق', dir: 'الاتجاهات', jstick: 'عصا', dpad: 'أزرار الاتجاه', hide: 'إخفاء اليد', home: 'الرئيسية', mic: 'الميكروفون' }
        };
        var settingsOpen = false, bound = false, root = null, down = {}, downInfo = {}, sendFn = null, o = null, cfg = null, els = {}, panel = null, editing = false, doneBtn = null, lastOpt = null;

        function tx(k) { var l = (document.documentElement.lang || 'en').slice(0, 2); return (TXT[l] || TXT.en)[k]; }
        // one control state change. With `onAction` (and a button that has an `action`) the game's own input system is called;
        // otherwise the key goes to `send`, or is pressed as a keyboard event for the SDK's standalone mode.
        function press(code, on, action) {
            var viaAction = !!(o && o.onAction && action), id = viaAction ? 'a:' + action : code;
            if (!!down[id] === on) return;
            down[id] = on; downInfo[id] = { code: code, action: action };
            if (viaAction) { o.onAction(action, on); return; }
            if (sendFn) { sendFn(code, on); return; }
            var e = new KeyboardEvent(on ? 'keydown' : 'keyup', { bubbles: true, cancelable: true });
            Object.defineProperty(e, 'keyCode', { get: function () { return code; } });
            document.dispatchEvent(e);
        }
        function releaseAll() { for (var k in down) if (down[k]) press(downInfo[k].code, false, downInfo[k].action); for (var i = 0; i < holders.length; i++) holders[i](); }
        // My PC change 11: a control held by fingers, each followed by its pointerId. The implicit touch capture is dropped at once,
        // so a finger sliding off gets pointerleave (let go) and the next control gets pointerenter (pressed).
        var holders = [];
        function hold(e, change) {
            var ids = {}, n = 0;
            function add(ev) {
                if (editing || ids[ev.pointerId]) return;
                ids[ev.pointerId] = 1; n++;
                if (n === 1) change(true);
            }
            function drop(ev) {
                if (!ids[ev.pointerId]) return;
                delete ids[ev.pointerId]; n--;
                if (!n) change(false);
            }
            e.addEventListener('pointerdown', function (ev) {
                if (editing) return;
                try { if (e.hasPointerCapture(ev.pointerId)) e.releasePointerCapture(ev.pointerId); } catch (x) {}
                add(ev); ev.preventDefault();
            });
            e.addEventListener('pointerenter', function (ev) { if (ev.pointerType === 'mouse' ? (ev.buttons & 1) : ev.pressure > 0 || ev.buttons) add(ev); });
            e.addEventListener('pointerleave', drop); e.addEventListener('pointerup', drop); e.addEventListener('pointercancel', drop);
            holders.push(function () { if (n) { ids = {}; n = 0; change(false); } });
        }
        function wanted(opt) {
            if (opt.force) return true;
            var m = /[?&]pad=(\d)/.exec(location.search);
            if (m) return m[1] === '1';
            var standalone = !window.MyPC || !MyPC.info || !MyPC.info() || MyPC.info().standalone;
            return standalone && (('ontouchstart' in window) || (navigator.maxTouchPoints > 0) || matchMedia('(pointer:coarse)').matches);
        }
        // My PC change: o.onSettings(open) tells the host when the settings panel opens or closes (My PC pauses the game meanwhile)
        function noteSettings(v) { if (settingsOpen === v) return; settingsOpen = v; if (o && o.onSettings) { try { o.onSettings(v); } catch (e) {} } }
        function showPanel() { releaseAll(); panel.style.display = 'block'; noteSettings(true); }
        function el(tag, css, parent, text) { var e = document.createElement(tag); e.style.cssText = css; if (parent) parent.appendChild(e); if (text) e.textContent = text; return e; }

        /* ---------- the player's layout: which buttons, sizes, positions (fractions of the window) ---------- */
        function storeKey() { return 'vpad:' + (o.id || 'default'); }
        function loadCfg() {
            var c = null;
            try { c = o.storage ? o.storage.get(storeKey()) : JSON.parse(localStorage.getItem(storeKey()) || 'null'); } catch (e) {}
            if (!c || typeof c !== 'object') { try { c = JSON.parse(localStorage.getItem(storeKey()) || 'null'); } catch (e) { c = null; } }
            c = c || {};
            c.on = c.on || {}; c.pos = c.pos || {};
            c.s = +c.s || 1; c.b = +c.b || 1;
            return c;
        }
        function saveCfg() {
            try { localStorage.setItem(storeKey(), JSON.stringify(cfg)); } catch (e) {}
            if (o.storage) { try { o.storage.set(storeKey(), JSON.parse(JSON.stringify(cfg))); } catch (e) {} }
        }
        function isOn(b) { var v = cfg.on[b.key]; return v === undefined ? o.buttons.some(function (d) { return d.key === b.key; }) : !!v; }
        // My PC change 7: the + and Home buttons are shown / hidden like the others ('pause' / 'home' in the layout)
        function extraOn(k) {
            var v = cfg.on[k];
            if (k === 'pause') return o.pause && (v === undefined || !!v);
            if (k === 'mic') return o.mic !== false && (v === undefined ? o.mic === true : !!v);
            return o.home !== false && (v === undefined ? o.home === true : !!v);
        }

        /* ---------- drawing and placing ---------- */
        function sizes() {
            var vm = Math.min(window.innerWidth, window.innerHeight) / 100;
            return { vm: vm, stick: Math.min(34 * vm, 200) * (o.scale.stick || 1) * cfg.s, btn: Math.min(17 * vm, 100) * (o.scale.btn || 1) * cfg.b };
        }
        function place(e, cx, cy, size) {
            var W = window.innerWidth, H = window.innerHeight, h = size / 2;
            cx = Math.max(h, Math.min(W - h, cx)); cy = Math.max(h, Math.min(H - h, cy));
            e.style.width = e.style.height = size + 'px'; e.style.left = (cx - h) + 'px'; e.style.top = (cy - h) + 'px';
            if (e.id === 'vp-stick') { var k = els.knob, ks = size * 0.44; k.style.width = k.style.height = ks + 'px'; k.style.left = (size - ks) / 2 + 'px'; k.style.top = (size - ks) / 2 + 'px'; }
            else e.style.fontSize = Math.max(e.id === 'vp-dpad' ? 10 : 14, size * (e.id === 'vp-dpad' ? 0.12 : 0.3)) + 'px';
        }
        function pill(e, cx, cy, w, h) {
            place(e, cx, cy, h);
            var W = window.innerWidth; cx = Math.max(w / 2, Math.min(W - w / 2, cx));
            e.style.width = w + 'px'; e.style.left = (cx - w / 2) + 'px'; e.style.borderRadius = h / 2 + 'px'; e.style.fontSize = Math.max(14, h * 0.42) + 'px';
        }
        function layout() {
            if (!root) return;
            var W = window.innerWidth, H = window.innerHeight, z = sizes(), p;
            p = cfg.pos.stick; place(els.stick, p ? p.x * W : 4 * z.vm + z.stick / 2, p ? p.y * H : H - 4 * z.vm - z.stick / 2, z.stick);
            var i = 0, D = { right: [1, 0], bottom: [0, 1], top: [0, -1], left: [-1, 0] }, S = { l: [-1, 0], zl: [-1, 1], r: [1, 0], zr: [1, 1] };
            var dd = z.btn * 0.92 + z.vm, dcx = W - 4 * z.vm - z.btn / 2 - dd, dcy = H - 4 * z.vm - z.btn / 2 - dd;    // the diamond's centre
            o.catalog.forEach(function (b) {
                var e = els['b' + b.key]; if (!e) return;
                var on = isOn(b); e.style.display = on ? 'flex' : 'none'; if (!on) return;
                p = cfg.pos['b' + b.key];
                if (D[b.place]) { place(e, p ? p.x * W : dcx + D[b.place][0] * dd, p ? p.y * H : dcy + D[b.place][1] * dd, z.btn); return; }
                if (S[b.place]) {                              // My PC change 8: a shoulder pill under the gear, at the top corners
                    var sw = z.btn * 1.35, sh = z.btn * 0.62, sx = 4 * z.vm + sw / 2 + S[b.place][1] * (sw + 2 * z.vm);
                    pill(e, p ? p.x * W : (S[b.place][0] < 0 ? sx : W - sx), p ? p.y * H : 18 * z.vm + sh / 2, sw, sh);
                    return;
                }
                var sp = z.btn + 2 * z.vm, col = i % 2, row = i >> 1;
                place(e, p ? p.x * W : W - 4 * z.vm - z.btn / 2 - col * sp, p ? p.y * H : H - 5 * z.vm - z.btn / 2 - row * sp - col * z.btn * 0.53, z.btn);
                i++;
            });
            if (els.home) {                                    // below and left of the diamond, like the Switch's Home button
                var hs = z.btn * 0.62; p = cfg.pos.home;
                els.home.style.display = extraOn('home') ? 'flex' : 'none';
                place(els.home, p ? p.x * W : dcx - dd * 2.1, p ? p.y * H : dcy + dd * 0.55, hs);
            }
            var pw = Math.max(12 * z.vm * cfg.b * (o.scale.btn || 1), 28), ph = pw / 2, px, py;
            if (els.mic) {                                     // My PC change 9: top centre, under the + button
                p = cfg.pos.mic;
                els.mic.style.display = extraOn('mic') ? 'flex' : 'none';
                place(els.mic, p ? p.x * W : W / 2, p ? p.y * H : 2 * z.vm + ph + 2 * z.vm + z.btn / 2, z.btn);
            }
            if (els.pause) {                                   // a pill at the top centre, sized with the buttons
                p = cfg.pos.pause;
                px = Math.max(pw / 2, Math.min(W - pw / 2, p ? p.x * W : W / 2)); py = Math.max(ph / 2, Math.min(H - ph / 2, p ? p.y * H : 2 * z.vm + ph / 2));
                var ps = els.pause.style; ps.display = extraOn('pause') ? 'flex' : 'none';
                ps.width = pw + 'px'; ps.height = ph + 'px'; ps.left = (px - pw / 2) + 'px'; ps.top = (py - ph / 2) + 'px'; ps.borderRadius = ph / 2 + 'px'; ps.fontSize = ph * 0.83 + 'px';
            }
            // while moving things around the controls are outlined
            var all = [els.stick, els.home, els.pause, els.mic].concat(o.catalog.map(function (b) { return els['b' + b.key]; }));
            all.forEach(function (e) { if (e) e.style.outline = editing ? '2px dashed #ffd23f' : 'none'; });
        }
        function drag(e, id) {            // in "move" mode a control follows the finger and its place is remembered
            var pid = null;
            e.addEventListener('pointerdown', function (ev) {
                if (!editing) return; pid = ev.pointerId; e.setPointerCapture(pid); ev.preventDefault(); ev.stopImmediatePropagation();
            }, true);
            e.addEventListener('pointermove', function (ev) {
                if (!editing || ev.pointerId !== pid) return;
                var W = window.innerWidth, H = window.innerHeight; cfg.pos[id] = { x: ev.clientX / W, y: ev.clientY / H }; layout(); ev.stopImmediatePropagation();
            }, true);
            e.addEventListener('pointerup', function (ev) { if (editing && ev.pointerId === pid) { pid = null; saveCfg(); ev.stopImmediatePropagation(); } }, true);
        }
        // My PC change 5: a D-pad in place of the stick, with the buttons' look; a finger can slide from arrow to arrow, and
        // between two arrows both are pressed (diagonals)
        function makeDpad() {
            var base = el('div', 'position:absolute;touch-action:none;pointer-events:auto;box-sizing:border-box', root);
            base.id = 'vp-dpad'; els.stick = base; els.arms = {};
            var ARM = 'position:absolute;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);box-sizing:border-box;display:flex;align-items:center;justify-content:center;color:rgba(255,255,255,0.75);font:700 1em sans-serif;pointer-events:none';
            var A = { up: ['left:33%;top:0;width:34%;height:38%;border-radius:18% 18% 0 0;border-bottom:0', '▲'],
                      down: ['left:33%;bottom:0;width:34%;height:38%;border-radius:0 0 18% 18%;border-top:0', '▼'],
                      left: ['top:33%;left:0;width:38%;height:34%;border-radius:18% 0 0 18%;border-right:0', '◀'],
                      right: ['top:33%;right:0;width:38%;height:34%;border-radius:0 18% 18% 0;border-left:0', '▶'] };
            el('div', 'position:absolute;left:33%;top:33%;width:34%;height:34%;background:rgba(255,255,255,0.14);pointer-events:none', base);
            for (var k in A) els.arms[k] = el('div', ARM + ';' + A[k][0], base, A[k][1]);
            var id = null;
            function set(dir, on) { press(DIRS[dir], on, dir); els.arms[dir].style.background = on ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)'; }
            function move(ev) {
                var r = base.getBoundingClientRect(), R = r.width / 2, dx = ev.clientX - (r.left + R), dy = ev.clientY - (r.top + R), t = R * 0.16;
                var ax = Math.abs(dx), ay = Math.abs(dy), h = ax > t && ax >= ay * 0.414, v = ay > t && ay >= ax * 0.414;
                set('left', h && dx < 0); set('right', h && dx > 0); set('up', v && dy < 0); set('down', v && dy > 0);
            }
            function end(ev) { if (ev.pointerId !== id) return; id = null; for (var k in DIRS) set(k, false); }
            base.addEventListener('pointerdown', function (ev) { if (editing || id !== null) return; id = ev.pointerId; base.setPointerCapture(id); move(ev); ev.preventDefault(); });
            base.addEventListener('pointermove', function (ev) { if (!editing && ev.pointerId === id) move(ev); });
            base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
            drag(base, 'stick');
        }
        // My PC change 6: the Home button (like a Nintendo Switch's), action 'home'
        function makeHome() {
            var e = el('div', 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);color:#fff;display:flex;align-items:center;justify-content:center;touch-action:none;pointer-events:auto;box-sizing:border-box', root);
            e.id = 'vp-home'; e.setAttribute('aria-label', 'Home'); els.home = e;
            e.innerHTML = '<svg viewBox="0 0 24 24" width="58%" height="58%" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" style="pointer-events:none"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/></svg>';
            hold(e, function (v) { press(36, v, 'home'); e.style.background = v ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)'; });
            drag(e, 'home');
        }
        // My PC change 9: the microphone button, action 'mic' (the Record key); red while the host records (micLive)
        var MIC_SVG = '<svg viewBox="0 0 24 24" width="50%" height="50%" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21"/></svg>';
        var micOn = false;
        function micPaint(pressed) { var e = els.mic; if (e) e.style.background = micOn ? 'rgba(229,57,53,' + (pressed ? 1 : 0.85) + ')' : pressed ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)'; }
        function makeMic() {
            var e = el('div', 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);color:#fff;display:flex;align-items:center;justify-content:center;touch-action:none;pointer-events:auto;box-sizing:border-box', root);
            e.id = 'vp-mic'; e.setAttribute('aria-label', tx('mic')); els.mic = e;
            e.innerHTML = MIC_SVG;
            hold(e, function (v) { press(82, v, 'mic'); micPaint(v); });
            drag(e, 'mic');
            micPaint(false);
        }
        function micLive(on, level) {
            micOn = !!on;
            var e = els.mic; if (!e) return;
            micPaint(false);
            e.style.boxShadow = micOn ? '0 0 0 ' + Math.round(Math.max(0, Math.min(1, +level || 0)) * 24) + 'px rgba(229,57,53,0.35)' : 'none';
        }
        function makeStick() {
            var base = el('div', 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);touch-action:none;pointer-events:auto;box-sizing:border-box', root);
            base.id = 'vp-stick'; els.stick = base;
            els.knob = el('div', 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.5);pointer-events:none', base);
            var id = null, src = null;
            function move(ev) {
                var r = base.getBoundingClientRect(), R = r.width / 2;
                var dx = ev.clientX - (r.left + R), dy = ev.clientY - (r.top + R), d = Math.sqrt(dx * dx + dy * dy) || 1, k = Math.min(1, R * 0.6 / d);
                els.knob.style.transform = 'translate(' + dx * k + 'px,' + dy * k + 'px)';
                var t = R * 0.3;
                press(DIRS.left, dx < -t, 'left'); press(DIRS.right, dx > t, 'right'); press(DIRS.up, dy < -t, 'up'); press(DIRS.down, dy > t, 'down');
            }
            function end(ev) {
                if (ev.pointerId !== id) return;
                id = null; src = null; els.knob.style.transform = '';
                for (var k in DIRS) press(DIRS[k], false, k);
                if (o.floating) layout();                    // back to its place
            }
            base.addEventListener('pointerdown', function (ev) { if (editing || id !== null) return; id = ev.pointerId; base.setPointerCapture(id); move(ev); ev.preventDefault(); });
            base.addEventListener('pointermove', function (ev) { if (!editing && ev.pointerId === id) move(ev); });
            base.addEventListener('pointerup', end); base.addEventListener('pointercancel', end);
            drag(base, 'stick');
            // floating: a touch in the left half (outside the other controls) moves the stick under the finger and drives it
            if (o.floating) {
                var zone = els.zone;
                zone.addEventListener('pointerdown', function (ev) {
                    if (editing || id !== null) return;
                    var size = base.getBoundingClientRect().width;
                    place(base, ev.clientX, ev.clientY, size);
                    id = ev.pointerId; src = zone;
                    try { zone.setPointerCapture(id); } catch (e) {}
                    move(ev); ev.preventDefault();
                });
                zone.addEventListener('pointermove', function (ev) { if (!editing && ev.pointerId === id) move(ev); });
                zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
            }
        }
        // My PC change 12: a touch on no control = a right stick (camera drag), for hosts with no game under the pad
        function makeLook() {
            var e = els.look, id = null, cx = 0, cy = 0, sx = 0, sy = 0;
            function radius() { return Math.max(24, sizes().stick / 2); }
            function out(x, y) { if (x === sx && y === sy) return; sx = x; sy = y; try { o.look(x, y); } catch (err) {} }
            function q(v) { return Math.round(Math.max(-1, Math.min(1, v)) * 50) / 50; }
            function move(ev) {
                var R = radius(), dx = ev.clientX - cx, dy = ev.clientY - cy, d = Math.sqrt(dx * dx + dy * dy);
                if (d > R) { cx += dx * (1 - R / d); cy += dy * (1 - R / d); dx = ev.clientX - cx; dy = ev.clientY - cy; }   // the centre follows
                out(q(dx / R), q(dy / R));
            }
            function end(ev) { if (ev.pointerId !== id) return; id = null; out(0, 0); }
            e.addEventListener('pointerdown', function (ev) {
                if (editing || id !== null) return;
                id = ev.pointerId; cx = ev.clientX; cy = ev.clientY;
                try { e.setPointerCapture(id); } catch (err) {}
                ev.preventDefault();
            });
            e.addEventListener('pointermove', function (ev) { if (!editing && ev.pointerId === id) move(ev); });
            e.addEventListener('pointerup', end); e.addEventListener('pointercancel', end);
            holders.push(function () { if (id !== null) { id = null; out(0, 0); } });
        }
        function makeButton(b) {
            var e = el('div', 'position:absolute;border-radius:50%;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);color:' + (b.color || '#fff') + ';font-family:sans-serif;font-weight:700;display:flex;align-items:center;justify-content:center;touch-action:none;pointer-events:auto;box-sizing:border-box', root, b.label);
            els['b' + b.key] = e;
            hold(e, function (v) { press(b.key, v, b.action); e.style.background = v ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.14)'; });
            drag(e, 'b' + b.key);
        }

        /* ---------- the settings panel ---------- */
        var PB = 'font:700 max(15px,3.2vmin) sans-serif;padding:1.2vmin 2.4vmin;border-radius:1.2vmin;border:2px solid rgba(255,255,255,0.5);background:rgba(255,255,255,0.14);color:#fff;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none';
        function setEditing(v) {
            editing = v; releaseAll();
            if (doneBtn) { doneBtn.remove(); doneBtn = null; }
            if (v) {
                panel.style.display = 'none';
                doneBtn = el('div', PB + ';position:fixed;top:2vmin;left:50%;transform:translateX(-50%);pointer-events:auto;background:#ffd23f;color:#000', root, tx('done'));
                doneBtn.addEventListener('click', function () { setEditing(false); panel.style.display = 'block'; });
            }
            layout();
        }
        function buildPanel() {
            panel = el('div', 'position:fixed;inset:0;display:none;background:rgba(5,6,12,0.94);color:#fff;font-family:sans-serif;pointer-events:auto;overflow:auto;touch-action:pan-y', root);
            panel.dir = (document.documentElement.dir === 'rtl') ? 'rtl' : 'ltr';
            ['touchmove', 'touchend', 'contextmenu'].forEach(function (t) { panel.addEventListener(t, function (e) { e.stopPropagation(); }); });
            var box = el('div', 'max-width:min(94vw,640px);margin:0 auto;padding:3vmin 0', panel);
            el('div', 'font-size:max(20px,4.4vmin);font-weight:800;color:#ffd76a;margin-bottom:2vmin', box, tx('opts'));
            if (o.actions.length) {                            // My PC change 10: the host's buttons, first in the panel
                var ar = el('div', 'display:flex;flex-wrap:wrap;gap:1.5vmin;margin-bottom:2.4vmin', box);
                o.actions.forEach(function (a) {
                    var c = el('div', PB + (a.primary ? ';background:#ffd23f;color:#000' : a.danger ? ';background:#a3263a;border-color:#ff7088' : ''), ar, a.label);
                    c.setAttribute('role', 'button'); if (a.id) c.setAttribute('data-act', a.id);
                    c.addEventListener('click', function () { panel.style.display = 'none'; noteSettings(false); try { a.onClick(); } catch (e) {} });
                });
            }
            el('div', 'font-size:max(15px,3vmin);color:#9fb0c8;margin-bottom:1vmin', box, tx('btns'));
            var row = el('div', 'display:flex;flex-wrap:wrap;gap:1.2vmin;margin-bottom:2.4vmin', box), chips = [];
            o.catalog.forEach(function (b) {
                var c = el('div', PB + ';min-width:7vmin;text-align:center', row, b.label); chips.push([c, b]);
                c.addEventListener('click', function () { cfg.on[b.key] = !isOn(b); saveCfg(); sync(); layout(); });
            });
            var extras = [];
            if (els.pause) extras.push(['pause', '+']);
            if (els.home) extras.push(['home', '⌂']);
            if (els.mic) extras.push(['mic', '🎤']);
            extras.forEach(function (x) {
                var c = el('div', PB + ';min-width:7vmin;text-align:center', row, x[1]); c.setAttribute('aria-label', x[0] === 'pause' ? '+' : tx(x[0])); chips.push([c, x[0]]);
                c.addEventListener('click', function () { cfg.on[x[0]] = !extraOn(x[0]); saveCfg(); sync(); layout(); });
            });
            if (o.dpadSwitch) {                                // a D-pad in place of the stick: built again, the panel stays open
                el('div', 'font-size:max(15px,3vmin);color:#9fb0c8;margin-bottom:1vmin', box, tx('dir'));
                var dr = el('div', 'display:flex;flex-wrap:wrap;gap:1.2vmin;margin-bottom:2.4vmin', box);
                [[false, tx('jstick')], [true, tx('dpad')]].forEach(function (d) {
                    var c = el('div', PB + (o.dpad === d[0] ? ';background:#ffd23f;color:#000' : ''), dr, d[1]);
                    c.addEventListener('click', function () { if (o.dpad === d[0]) return; cfg.dp = d[0]; saveCfg(); rebuild(); });
                });
            }
            function stepper(label, get, set) {
                var r = el('div', 'display:flex;align-items:center;gap:1.5vmin;margin-bottom:1.6vmin;font-size:max(15px,3.2vmin)', box);
                el('div', 'flex:1', r, label);
                var m = el('div', PB, r, '−'), v = el('div', 'min-width:6ch;text-align:center', r), p = el('div', PB, r, '+');
                function upd() { v.textContent = Math.round(get() * 100) + '%'; }
                m.addEventListener('click', function () { set(Math.max(0.6, get() - 0.1)); upd(); saveCfg(); layout(); });
                p.addEventListener('click', function () { set(Math.min(2.2, get() + 0.1)); upd(); saveCfg(); layout(); });
                upd(); return upd;
            }
            var u1 = stepper(tx('stick'), function () { return cfg.s; }, function (x) { cfg.s = x; });
            var u2 = stepper(tx('btn'), function () { return cfg.b; }, function (x) { cfg.b = x; });
            var foot = el('div', 'display:flex;gap:1.5vmin;flex-wrap:wrap;margin-top:1vmin', box);
            el('div', PB, foot, tx('move')).addEventListener('click', function () { setEditing(true); });
            el('div', PB, foot, tx('reset')).addEventListener('click', function () { var dp = o.dpad; cfg = { on: {}, pos: {}, s: 1, b: 1 }; saveCfg(); if (o.dpadSwitch && dp !== !!lastOpt.dpad) { rebuild(); return; } sync(); u1(); u2(); layout(); });
            if (o.onHide) el('div', PB, foot, tx('hide')).addEventListener('click', function () { panel.style.display = 'none'; noteSettings(false); try { o.onHide(); } catch (e) {} });
            el('div', PB + ';background:#ffd23f;color:#000', foot, tx('close')).addEventListener('click', function () { panel.style.display = 'none'; noteSettings(false); });
            function sync() { chips.forEach(function (c) { var on = typeof c[1] === 'string' ? extraOn(c[1]) : isOn(c[1]); c[0].style.background = on ? '#ffd23f' : 'rgba(255,255,255,0.14)'; c[0].style.color = on ? '#000' : '#fff'; }); }
            sync();
        }

        function init(opt) {
            opt = opt || {};
            if (root || !wanted(opt)) return;
            lastOpt = opt;
            o = { id: opt.id, onAction: opt.onAction || null, onSettings: opt.onSettings || null, home: opt.home === true ? true : opt.home === false ? false : null, pause: opt.pause !== false,
                  mic: opt.mic === true ? true : opt.mic === null ? null : false,
                  actions: (opt.actions instanceof Array ? opt.actions : []).filter(function (a) { return a && a.label && typeof a.onClick === 'function'; }),
                  look: typeof opt.look === 'function' ? opt.look : null,
                  dpadSwitch: !!opt.dpadSwitch, onHide: typeof opt.onHide === 'function' ? opt.onHide : null,
                  storage: opt.storage && typeof opt.storage.get === 'function' && typeof opt.storage.set === 'function' ? opt.storage : null, buttons: opt.buttons || DEFAULT, scale: opt.scale || {}, customize: opt.customize !== false };
            o.catalog = opt.catalog || o.buttons;
            o.buttons.forEach(function (b) { if (!o.catalog.some(function (c) { return c.key === b.key; })) o.catalog = o.catalog.concat([b]); });
            sendFn = opt.send || null; cfg = loadCfg(); editing = false;
            o.dpad = o.dpadSwitch && typeof cfg.dp === 'boolean' ? cfg.dp : !!opt.dpad;          // the player's choice wins where the host offers it
            o.floating = opt.floating !== false && !o.dpad;
            if (!bound) {                                      // like a native app: no pinch zoom, no double-tap zoom, no page scroll or text selection while playing
                bound = true;
                ['touchmove', 'gesturestart', 'gesturechange', 'contextmenu'].forEach(function (t) { document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false }); });
                var lastTap = 0; document.addEventListener('touchend', function (e) { var n = Date.now(); if (n - lastTap < 350) e.preventDefault(); lastTap = n; }, { passive: false });
                // never leave a key held when the page goes away (phone locked, app switched)
                document.addEventListener('visibilitychange', function () { if (document.hidden) releaseAll(); });
                window.addEventListener('blur', releaseAll);
            }
            root = el('div', 'position:fixed;inset:0;z-index:99999;pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none', document.body);
            els = {}; holders = [];
            if (o.look) { els.look = el('div', 'position:absolute;inset:0;pointer-events:auto;touch-action:none', root); els.look.id = 'vp-look'; makeLook(); }   // under everything
            if (o.floating) els.zone = el('div', 'position:absolute;left:0;top:14vmin;width:50%;bottom:0;pointer-events:auto;touch-action:none', root);   // under every control
            if (o.dpad) makeDpad(); else makeStick();
            o.catalog.forEach(makeButton);
            if (o.home === true || (o.home === null && o.customize)) makeHome();     // offered in the panel even when hidden by default
            if (o.mic === true || (o.mic === null && o.customize)) makeMic();
            window.addEventListener('resize', layout);
            if (o.pause) {
                var p = el('div', 'position:absolute;box-sizing:border-box;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);color:#fff;font-weight:800;font-family:sans-serif;display:flex;align-items:center;justify-content:center;touch-action:none;pointer-events:auto', root, '+');   // a Nintendo-style + button: pause / menu
                p.id = 'vp-plus'; els.pause = p;
                p.addEventListener('pointerdown', function (ev) { if (editing) return; press(27, true, 'pause'); press(27, false, 'pause'); ev.preventDefault(); });
                drag(p, 'pause');
            }
            if (o.customize) {
                buildPanel();
                var g = el('div', 'position:absolute;left:2vmin;top:2vmin;width:7vmin;height:7vmin;min-width:34px;min-height:34px;border-radius:50%;background:rgba(255,255,255,0.14);border:2px solid rgba(255,255,255,0.35);color:#fff;font:700 4vmin sans-serif;display:flex;align-items:center;justify-content:center;touch-action:manipulation;pointer-events:auto', root, '⚙');
                g.addEventListener('click', showPanel);
            }
            layout();
        }
        // built again with the same options (the D-pad switch); the settings panel stays open and the host is not told it closed
        function rebuild() {
            if (!root) return;
            var wasOpen = settingsOpen;
            releaseAll(); window.removeEventListener('resize', layout); root.remove(); root = null; panel = null; doneBtn = null;
            init(lastOpt);
            if (wasOpen && panel) panel.style.display = 'block';
        }
        function hide() { if (root) { releaseAll(); window.removeEventListener('resize', layout); root.remove(); root = null; panel = null; doneBtn = null; editing = false; sendFn = null; settingsOpen = false; } }
        function openSettings() { if (root && panel) showPanel(); }
        return { init: init, hide: hide, openSettings: openSettings, active: function () { return !!root; }, micLive: micLive, version: '1.0.0' };
    })();
    /* vpad:end */

    var pad = (function () {
        var api = { version: VirtualPad.version }, mine = null;          // mine: the callbacks of a pad the app asked for in My PC (the shell draws it)
        var ACTIONS = { ok: ['confirm', 'jump'], b: ['run', 'cancel'], run: ['run'], cancel: ['cancel'], menu: ['menu'], left: ['left'], right: ['right'], up: ['up'], down: ['down'] };
        function hash(t) { var h = 7, i; for (i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 8999; return 1000 + h; }
        // [{ label (3 characters at most), action?, key? }] -> the library's buttons; a key made from the content keeps saved layouts valid
        function list(a, def) {
            if (!(a instanceof Array)) return def;
            var out = [], seen = {}, i, b, k, act;
            for (i = 0; i < a.length && out.length < 8; i++) {
                b = a[i];
                if (!b || typeof b.label !== 'string' || !b.label || b.label.length > 3) continue;
                act = typeof b.action === 'string' && /^[a-z0-9_-]{1,16}$/i.test(b.action) ? b.action : (typeof b.key === 'number' ? undefined : 'ok');
                k = typeof b.key === 'number' ? b.key : hash(b.label + '|' + act);
                if (seen[k]) continue;
                seen[k] = 1;
                var pl = b.place === 'right' || b.place === 'bottom' || b.place === 'top' || b.place === 'left' ? b.place : undefined, o = act ? { label: b.label, action: act, key: k } : { label: b.label, key: k };
                if (pl) o.place = pl;
                out.push(o);
            }
            return out.length ? out : def;
        }
        // owner rule: A B X Y in the Nintendo places, each one sending what the same button of a real Nintendo pad sends, never A B C or a menu symbol
        var DEFAULT = list([{ label: 'A', action: 'ok', place: 'right' }, { label: 'B', action: 'b', place: 'bottom' }]);
        var CATALOG = list([{ label: 'A', action: 'ok', place: 'right' }, { label: 'B', action: 'b', place: 'bottom' }, { label: 'X', action: 'run', place: 'top' }, { label: 'Y', action: 'run', place: 'left' }]);

        // actions of the pad -> the SDK's own input (no fake keyboard events)
        function onAction(action, down) {
            var acts = ACTIONS[action], i;
            if (action === 'pause' || (action === 'menu' && handlers.ownMenu !== true)) {
                if (!down) return;
                if (hosted && !(info && info.standalone)) post('pause'); else togglePause();
                return;
            }
            if (!acts) return;
            for (i = 0; i < acts.length; i++) setInput(acts[i], down, false, 'touch');
        }
        // events of the pad My PC draws for the app: { action, down } or { key, down }
        api._message = function (m) {
            if (!mine) return;
            try {
                if (m.action !== undefined) (mine.onAction || onAction)(String(m.action), !!m.down);
                else if (m.key !== undefined && mine.send) mine.send(+m.key, !!m.down);
            } catch (e) { try { console.error('[MyPC] pad: ' + (e && e.stack || e)); } catch (e2) {} }
        };
        // opt: { id, onAction | send, buttons, catalog, scale, pause, customize, force }; buttons / catalog: [{ label, action, key? }]
        // In My PC the SHELL draws the pad (right size, above the app, hidden under My PC's menus) and sends the presses back here;
        // standalone this draws it. Without `force`, My PC's own pad is the one shown on phones: nothing to do.
        api.init = function (opt) {
            opt = opt || {};
            var inMyPC = hosted && info && !info.standalone;
            if (inMyPC && !opt.force) return;
            var o = { id: opt.id || 'sdk:' + ((info && info.app && info.app.id) || location.pathname), buttons: list(opt.buttons, DEFAULT), catalog: list(opt.catalog, null), scale: plainObject(opt.scale) ? opt.scale : {},
                      pause: opt.pause, customize: opt.customize, force: !!opt.force, send: opt.send, onAction: opt.onAction };
            if (!o.catalog) o.catalog = opt.buttons ? o.buttons : CATALOG;
            if (inMyPC) {
                mine = { onAction: opt.onAction || null, send: opt.send || null };
                post('pad', { own: true, cfg: { id: opt.id, buttons: o.buttons, catalog: o.catalog, scale: o.scale, pause: opt.pause !== false, customize: opt.customize !== false } });
                return;
            }
            if (!o.onAction && !o.send) o.onAction = onAction;
            VirtualPad.init(o);
        };
        api.hide = function () { if (mine) { mine = null; post('pad', { own: false }); } else VirtualPad.hide(); };
        api.openSettings = function () { if (mine) post('pad', { settings: true }); else VirtualPad.openSettings(); };
        api.active = function () { return mine ? true : VirtualPad.active(); };
        return api;
    })();

    /* MyPC.bluetooth: heart-rate sensors (any Bluetooth LE Heart Rate Service device: chest straps, watches that broadcast).
     * Requests go to My PC (js/core/hr-ble.js on the TV); readings and status changes come back as events. */
    var bluetooth = (function () {
        var nextId = 1, pending = {}, listeners = {};
        function emit(name, payload) {
            var list = (listeners[name] || []).slice();
            for (var i = 0; i < list.length; i++) {
                try { list[i](payload || {}); } catch (e) { try { console.error('[MyPC BLE] ' + e); } catch (x) {} }
            }
        }
        function request(action, extra) {
            if (!hosted || !hostWin || !info || info.standalone) {
                return Promise.reject(new Error('The My PC native Bluetooth bridge is only available inside My PC.'));
            }
            return new Promise(function (resolve, reject) {
                var id = nextId++;
                var timer = setTimeout(function () {
                    if (!pending[id]) return;
                    delete pending[id];
                    reject(new Error('My PC Bluetooth request timed out.'));
                }, 35000);
                pending[id] = { resolve: resolve, reject: reject, timer: timer };
                var payload = { action: action, requestId: id };
                if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (key) { payload[key] = extra[key]; });
                post('ble', payload);
            });
        }
        function receive(d) {
            if (!d || typeof d !== 'object') return;
            if (d.kind === 'result' && d.requestId !== undefined) {
                var p = pending[d.requestId];
                if (!p) return;
                delete pending[d.requestId];
                clearTimeout(p.timer);
                if (d.ok) p.resolve(d.result || {});
                else p.reject(new Error(String(d.error || 'My PC Bluetooth operation failed.')));
                return;
            }
            if (typeof d.kind !== 'string') return;
            emit(d.kind, d);
        }
        return {
            available: function () { return !!(hosted && hostWin && info && !info.standalone); },
            capabilities: function () { return request('capabilities'); },
            status: function () { return request('status'); },                      // { state, device, lastDevice, lastReadingAgoMs, stale }
            // scan({ seconds }) lists heart-rate sensors (3 to 30 s, 10 by default); connect(id) only after the user picked one
            scan: function (opt) { return request('scan', opt && opt.seconds ? { seconds: +opt.seconds } : null); },
            connect: function (deviceId) { return request('connect', { deviceId: deviceId }); },
            reconnectLast: function () { return request('reconnect-last'); },      // the sensor used last on this TV, no picker
            cancelScan: function () { return request('cancel-scan'); },
            disconnect: function () { return request('disconnect'); },
            startTest: function () { return request('start-test'); },
            stopTest: function () { return request('stop-test'); },
            on: function (eventName, callback) {
                if (typeof callback !== 'function' || typeof eventName !== 'string') return function () {};
                if (!listeners[eventName]) listeners[eventName] = [];
                listeners[eventName].push(callback);
                return function () {
                    var list = listeners[eventName] || [], index = list.indexOf(callback);
                    if (index >= 0) list.splice(index, 1);
                };
            },
            _message: receive
        };
    })();

    /* MyPC.sensors: phones used as motion controllers (Game controller app, modes "sensor-actions" and "sensor-raw").
     * setup() tells the phones which moves this app understands and who plays; they then send only those moves.
     *   MyPC.sensors.setup({ moves: ['LEFT', 'RIGHT', 'JUMP', 'DUCK', 'DUCK_END'],
     *                       profile: { age: 30, height: 175, weight: 70, phone_position: 'right hand' },   // cm, kg
     *                       metrics: { hz: 1 },          // optional: { type: 'metrics', gait, cadence, speed_kmh, ... } once a second
     *                       raw: { hz: 30 },             // sensor-raw phones: sample rate
     *                       define: { SPIN: { signal: 'rot', above: 300, cooldown_ms: 800 } } })   // optional: new moves
     *   MyPC.sensors.on('action', function (ev, player) { ev.action === 'JUMP' ... });   // also 'metrics', 'raw', 'players', 'config'
     *   MyPC.sensors.stop()
     * Docs: docs/phone-controller.md in the My PC repository. */
    var sensors = (function () {
        var listeners = {}, cfg = null, players = { 1: null, 2: null };
        function emit(name, payload, player) {
            var list = (listeners[name] || []).slice();
            for (var i = 0; i < list.length; i++) { try { list[i](payload, player); } catch (e) { try { console.error('[MyPC sensors] ' + e); } catch (x) {} } }
        }
        return {
            available: function () { return !!(hosted && hostWin && info && !info.standalone); },
            setup: function (opt) { if (hosted && hostWin) post('sensors', { op: 'setup', cfg: opt || {} }); },
            stop: function () { cfg = null; if (hosted && hostWin) post('sensors', { op: 'stop' }); },
            config: function () { return cfg; },                          // what the phones were sent (moves kept, profile, rates)
            players: function () { return players; },                    // { 1: 'pad' | 'sensor-actions' | 'sensor-raw' | null, 2: ... }
            on: function (name, fn) {
                if (typeof fn !== 'function' || typeof name !== 'string') return function () {};
                (listeners[name] || (listeners[name] = [])).push(fn);
                return function () { var l = listeners[name] || [], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
            },
            _message: function (d) {
                if (!d || typeof d.ev !== 'string') return;
                if (d.ev === 'config') { cfg = d.data || null; if (d.players) players = d.players; emit('config', cfg, 0); return; }
                if (d.ev === 'players') { players = d.data || players; emit('players', players, 0); return; }
                emit(d.ev, d.data, d.player);
            }
        };
    })();

    /* ---------------- MyPC.gamepad: every button and axis of every controller (API level 9) ----------------
     * Game controllers come first in My PC: read ALL their buttons here, not only the mapped actions.
     *   MyPC.gamepad.on('button', function (index, pressed, value, dev, name) {})   // every change of every button (triggers: value 0..1)
     *   MyPC.gamepad.on('axes', function (axes, dev) {})                             // sticks moved (axes: the SDK's own array, read it now, don't keep it)
     *   MyPC.gamepad.on('pads', function (list) {})     // [{ dev: 'pad0', name, standard, buttons, axes, brand, model, layout, vendor, product }] connected / gone
     *   MyPC.gamepad.pressed(i, dev?)  value(i, dev?)  axis(i, dev?)  pads()  name(i, dev?)  label(i, dev?)
     * name(i) = My PC's name for button i (0 = 'A' = OK); label(i) = what is printed on THAT controller (API 20; button 0 is the
     * button labelled A / \u2715 on every pad, a Switch Pro included: My PC puts it there; layout 'nintendo' | 'xbox' | 'playstation' | 'other').
     * dev is 'pad0'..'pad3' (the same as onInput's dev); without it: any pad (pressed), the highest value, the last pad used (axis).
     * Inside My PC the shell reads the pads and sends only changes, and nothing while its own menus are open. Standalone the SDK
     * reads navigator.getGamepads() itself (and maps the standard buttons to actions too, like My PC does). */
    /* ---------------- MyPC.buttons: the remote's buttons by name, for apps that map them themselves (API level 19) ----------------
     *   MyPC.init({ keys: ['buttons'] });  MyPC.buttons.on(function (name, pressed, repeat, label) {})   // returns off()
     * Inside My PC those buttons then reach ONLY this listener (not onInput): ok, up, down, left, right, red, green, yellow, blue,
     * 0..9, chUp, chDown, info, chList, tools, prevCh, caption, mts, teletext, pictureSize, extra, minus, play, pause, playPause,
     * ff, rew, next, prev, stop, record, guide (the remote's Guide), and k<code> for any other key of the TV's remote (label = the TV's name
     * for it) (+ a keyboard's space, pageUp, pageDown). Back, F6 and Tab stay as before (onInput's
     * 'cancel', My PC's menu). Controllers still come through onInput / MyPC.gamepad. Standalone: nothing (use your own keys). */
    var buttons = (function () {
        var ls = [];
        return {
            on: function (fn) { if (typeof fn === 'function') ls.push(fn); return function () { var i = ls.indexOf(fn); if (i >= 0) ls.splice(i, 1); }; },
            _emit: function (n, p, r, l) { if (frozen) return; for (var i = 0; i < ls.length; i++) { try { ls[i](n, p, r, l); } catch (x) { try { console.error('[MyPC buttons] ' + x); } catch (y) {} } } }
        };
    })();

    var gamepad = (function () {
        var NAMES = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Select', 'Start', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'Home'];
        var st = {}, list = [], last = '', listeners = { button: [], axes: [], pads: [] }, raf = 0, startAt = {};
        // which controller it is and the names printed on its buttons (API 20): the same code as My PC's js/core/pad-info.js
        /* PADINFO-BEGIN (copied as is into sdk/mypc-sdk.js) */
        // labels by standard index: 4 face buttons, shoulders, triggers, the two small middle buttons, stick clicks, D-pad, home, extra
        var LABELS = {
            nintendo: ['A', 'B', 'X', 'Y', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3', '▲', '▼', '◀', '▶', 'Home', 'Capture'],
            xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', '▲', '▼', '◀', '▶', 'Xbox', 'Share'],
            playstation: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Share', 'Options', 'L3', 'R3', '▲', '▼', '◀', '▶', 'PS', 'Touchpad'],
            // a controller we do not know: A = button 0 (OK), B = 1 (Back), like a Nintendo pad in My PC
            other: ['A', 'B', 'X', 'Y', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3', '▲', '▼', '◀', '▶', 'Home', 'Capture']
        };
        // a Nintendo pad the browser does not map ("standard: false"): its own HID order, the D-pad is an axis
        var NINTENDO_RAW = ['A', 'B', 'X', 'Y', 'L', 'R', 'ZL', 'ZR', '−', '+', 'L3', 'R3', 'Home', 'Capture'];
        var BRANDS = {      // USB vendor id -> [brand, layout when the model is not known ('' = from the name)]
            '057e': ['Nintendo', 'nintendo'], '045e': ['Microsoft', 'xbox'], '054c': ['Sony', 'playstation'], '046d': ['Logitech', 'xbox'],
            '0f0d': ['Hori', ''], '20d6': ['PowerA', ''], '24c6': ['PowerA', 'xbox'], '0e6f': ['PDP', ''], '2dc8': ['8BitDo', 'nintendo'],
            '1532': ['Razer', 'xbox'], '0738': ['Mad Catz', 'xbox'], '18d1': ['Google', 'xbox'], '1949': ['Amazon', 'xbox'],
            '0955': ['NVIDIA', 'xbox'], '1038': ['SteelSeries', 'xbox'], '04e8': ['Samsung', 'xbox'], '0079': ['DragonRise', ''], '2563': ['ShanWan', '']
        };
        var MODELS = {      // 'vendor:product' -> [model, layout, label overrides { index: label }]
            '057e:2009': ['Switch Pro Controller', 'nintendo'], '057e:2069': ['Switch 2 Pro Controller', 'nintendo'],
            '057e:2006': ['Joy-Con (L)', 'nintendo'], '057e:2007': ['Joy-Con (R)', 'nintendo'], '057e:200e': ['Joy-Con pair', 'nintendo'],
            '057e:2017': ['SNES Controller', 'nintendo'], '057e:2019': ['N64 Controller', 'nintendo'],
            '045e:028e': ['Xbox 360 Controller', 'xbox'], '045e:028f': ['Xbox 360 Wireless Controller', 'xbox'], '045e:0719': ['Xbox 360 Wireless Controller', 'xbox'],
            '045e:02d1': ['Xbox One Controller', 'xbox'], '045e:02dd': ['Xbox One Controller', 'xbox'], '045e:02e3': ['Xbox One Elite Controller', 'xbox'],
            '045e:02ea': ['Xbox One S Controller', 'xbox'], '045e:02e0': ['Xbox One S Controller', 'xbox'], '045e:02fd': ['Xbox One S Controller', 'xbox'],
            '045e:0b00': ['Xbox Elite Series 2', 'xbox'], '045e:0b05': ['Xbox Elite Series 2', 'xbox'], '045e:0b22': ['Xbox Elite Series 2', 'xbox'],
            '045e:0b12': ['Xbox Series X|S Controller', 'xbox'], '045e:0b13': ['Xbox Series X|S Controller', 'xbox'], '045e:0b20': ['Xbox Wireless Controller', 'xbox'],
            '054c:0268': ['DualShock 3', 'playstation', { 8: 'Select', 9: 'Start' }], '054c:05c4': ['DualShock 4', 'playstation'],
            '054c:09cc': ['DualShock 4', 'playstation'], '054c:0ba0': ['DualShock 4', 'playstation'],
            '054c:0ce6': ['DualSense', 'playstation', { 8: 'Create' }], '054c:0df2': ['DualSense Edge', 'playstation', { 8: 'Create' }],
            '046d:c21d': ['Gamepad F310', 'xbox'], '046d:c21e': ['Gamepad F510', 'xbox'], '046d:c21f': ['Gamepad F710', 'xbox'],
            '18d1:9400': ['Stadia Controller', 'xbox', { 8: 'Options', 9: 'Menu', 16: 'Stadia', 17: 'Capture' }],
            '1949:0419': ['Luna Controller', 'xbox', { 16: 'Luna', 17: 'Mic' }], '0955:7214': ['SHIELD Controller', 'xbox', { 16: 'NVIDIA' }],
            '0000:0000': ['Phone controller', 'nintendo']       // My PC's own: a phone in Buttons / Keyboard mode (Input.virtualPad), A = 0 like a real pad
        };
        function hex4(s) { s = String(s || '').toLowerCase(); while (s.length < 4) s = '0' + s; return s.slice(-4); }
        // "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)" -> "Xbox Wireless Controller"
        function cleanName(id) {
            var n = String(id || '').replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, '').replace(/\s*\([^()]*(?:vendor|product|standard gamepad|xinput)[^()]*\)\s*/ig, ' ').replace(/\s+/g, ' ').trim();
            return n || 'Gamepad';
        }
        function layoutFromName(n) {
            if (/pro controller|joy-?con|nintendo|switch|8bitdo|snes|n64/i.test(n)) return 'nintendo';
            if (/dualsense|dualshock|playstation|\bps[345]\b|sony/i.test(n)) return 'playstation';
            if (/xbox|x-box|xinput|microsoft/i.test(n)) return 'xbox';
            return '';
        }
        function detect(id, mapping) {
            id = String(id || '');
            var m = /vendor:\s*([0-9a-f]{1,4})\s*product:\s*([0-9a-f]{1,4})/i.exec(id) || /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id);
            var vendor = m ? hex4(m[1]) : '', product = m ? hex4(m[2]) : '', name = cleanName(id);
            var mod = m && MODELS[vendor + ':' + product], br = vendor && BRANDS[vendor];
            var layout = mod ? mod[1] : (br && br[1]) || layoutFromName(name) || 'other';
            if (/\bxinput\b/i.test(id) && !mod) layout = 'xbox';
            return {
                vendor: vendor, product: product,
                brand: vendor === '0000' ? 'My PC' : br ? br[0] : '',
                model: mod ? mod[0] : name, name: name, layout: layout, known: !!mod,
                standard: mapping === undefined ? true : mapping === 'standard', fix: mod && mod[2] || null
            };
        }
        function label(info, i) {
            var lay = typeof info === 'string' ? info : info && info.layout;
            if (info && typeof info === 'object') {
                if (info.fix && info.fix[i]) return info.fix[i];
                if (info.standard === false) return lay === 'nintendo' && NINTENDO_RAW[i] ? NINTENDO_RAW[i] : '#' + i;
            }
            var l = LABELS[lay] || LABELS.other;
            return l[i] || '#' + i;
        }
        /* PADINFO-END */
        function pad(dev) {
            return st[dev] || (st[dev] = { v: new Float32Array(32), p: new Uint8Array(32), a: new Float32Array(8), standard: true, info: null });
        }
        // the name printed on button i of this controller (0 = 'A' on Nintendo and Xbox pads, '\u2715' on PlayStation)
        function labelOf(i, dev) { var s = st[dev || last]; return label(s && s.info ? s.info : 'other', i); }
        function emit(name, a, b, c, d, e) {
            var l = listeners[name];
            for (var i = 0; i < l.length; i++) { try { l[i](a, b, c, d, e); } catch (x) { try { console.error('[MyPC gamepad] ' + x); } catch (y) {} } }
        }
        function nameOf(i, dev) { var s = st[dev || last]; return (!s || s.standard) && NAMES[i] ? NAMES[i] : 'Button' + i; }
        function button(dev, i, pressed, v) {
            if (i < 0 || i >= 32) return;
            var s = pad(dev);
            s.p[i] = pressed ? 1 : 0; s.v[i] = v; last = dev;
            emit('button', i, !!pressed, v, dev, nameOf(i, dev));
        }
        function axes(dev, a) {
            var s = pad(dev), n = Math.min(8, a.length);
            for (var i = 0; i < n; i++) s.a[i] = +a[i] || 0;
            last = dev;
            emit('axes', s.a, dev);
        }
        function release() {                                   // My PC's menu opened, the app lost focus: every held button is let go
            for (var dev in st) { var s = st[dev]; for (var i = 0; i < 32; i++) if (s.p[i] || s.v[i]) button(dev, i, false, 0); for (i = 0; i < 8; i++) s.a[i] = 0; }
        }
        // vibration (API 31): My PC does it (the app cannot reach the controller); standalone the page does
        function vibrates(dev) { for (var i = 0; i < list.length; i++) if (list[i].dev === (dev || last || (list[0] && list[0].dev))) return !!list[i].vibrates; return false; }
        function vibrate(strong, weak, ms, dev) {
            dev = dev || last || (list[0] && list[0].dev);
            if (frozen || standalonePaused || destroyed || !vibrates(dev)) return false;
            strong = Math.max(0, Math.min(1, +strong || 0)); weak = Math.max(0, Math.min(1, +weak || 0)); ms = Math.max(0, Math.min(1000, +ms || 0));
            if (viaShell()) { post('vib', { d: dev, s: strong, w: weak, ms: ms }); return true; }
            try {
                var a = navigator.getGamepads()[+dev.slice(3)].vibrationActuator, r = !ms || (!strong && !weak) ? a.reset && a.reset()
                    : a.playEffect('dual-rumble', { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak });
                if (r && r.catch) r.catch(function () {});
                return true;
            } catch (e) { return false; }
        }
        function setPads(l) {
            list = []; var keep = {};
            for (var i = 0; l && i < l.length; i++) {
                var o = l[i], inf = o.layout ? { vendor: o.vendor || '', product: o.product || '', brand: o.brand || '', model: o.model || o.name, layout: o.layout, standard: !!o.standard }
                                             : detect(o.id || o.name, o.standard ? 'standard' : '');
                inf.standard = !!o.standard;
                if (inf.vendor && MODELS[inf.vendor + ':' + inf.product]) inf.fix = MODELS[inf.vendor + ':' + inf.product][2] || null;
                if (typeof o.i === 'number') { if (o.map && o.map.length) padMaps[o.i] = o.map.slice(); else delete padMaps[o.i]; }
                list.push({ dev: o.d, name: o.name, standard: !!o.standard, buttons: o.buttons, axes: o.axes, brand: inf.brand, model: inf.model, layout: inf.layout, vendor: inf.vendor, product: inf.product, vibrates: !!o.vib });
                pad(o.d).standard = !!o.standard; pad(o.d).info = inf; keep[o.d] = 1;
            }
            for (var d in st) if (!keep[d]) delete st[d];
            for (var x in padMaps) if (!keep['pad' + x]) delete padMaps[x];
            emit('pads', list.slice());
        }
        // standalone: read the pads ourselves, like My PC's input module (same mapping)
        var MAP = [[0, ['jump', 'confirm']], [1, ['run', 'cancel']], [2, ['run']], [3, ['run']], [12, ['up']], [13, ['down']], [14, ['left']], [15, ['right']]];
        var actNow = {};
        function poll() {
            raf = 0;
            var ps; try { ps = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { ps = []; }
            var any = false, i, j, p, dev, s, b, v, pr, moved, now, k, acts, t = Date.now();
            for (i = 0; i < ps.length; i++) {
                p = ps[i]; if (!p || !p.connected) continue;
                any = true; dev = 'pad' + p.index; s = pad(dev); s.standard = p.mapping === 'standard';
                for (j = 0; j < p.buttons.length && j < 32; j++) {
                    b = p.buttons[j]; v = b.value || (b.pressed ? 1 : 0); pr = b.pressed || v > 0.5 ? 1 : 0;
                    if (pr !== s.p[j] || Math.abs(v - s.v[j]) >= 0.05 || (v === 0 && s.v[j] !== 0)) {
                        if (j === 8 || j === 9) {                  // Start / Select: the app's menu (ownMenu), else pause, when let go
                            if (pr) startAt[dev] = t;
                            else if (startAt[dev]) { startAt[dev] = 0; if (handlers.ownMenu && !standalonePaused) { setInput('menu', true, false, dev); setInput('menu', false, false, dev); } else togglePause(); }
                        }
                        if (!standalonePaused || !pr) button(dev, j, pr, v);
                    }
                }
                moved = false;
                for (j = 0; j < p.axes.length && j < 8; j++) { v = p.axes[j] || 0; if (Math.abs(v - s.a[j]) >= 0.02 || (v === 0 && s.a[j] !== 0)) { s.a[j] = v; moved = true; } }
                if (moved && !standalonePaused) emit('axes', s.a, dev);
                now = actNow[dev] || (actNow[dev] = {});
                if (standalonePaused || uiBlock) { for (k in now) if (now[k]) { now[k] = false; setInput(k, false, false, dev); } continue; }
                var want = {};
                for (j = 0; j < MAP.length; j++) { if (s.p[MAP[j][0]]) { acts = MAP[j][1]; for (k = 0; k < acts.length; k++) want[acts[k]] = true; } }
                if (s.a[0] < -0.5) want.left = true; if (s.a[0] > 0.5) want.right = true; if (s.a[1] < -0.5) want.up = true; if (s.a[1] > 0.5) want.down = true;
                for (k in want) if (!now[k]) { now[k] = true; setInput(k, true, false, dev); }
                for (k in now) if (now[k] && !want[k]) { now[k] = false; setInput(k, false, false, dev); }
            }
            if (any && !destroyed) raf = requestAnimationFrame(poll);
        }
        function standalonePads() {
            var ps; try { ps = navigator.getGamepads ? navigator.getGamepads() : []; } catch (e) { ps = []; }
            var l = [];
            for (var i = 0; i < ps.length; i++) if (ps[i] && ps[i].connected) l.push({ d: 'pad' + ps[i].index, name: cleanName(ps[i].id), id: ps[i].id, standard: ps[i].mapping === 'standard', buttons: ps[i].buttons.length, axes: ps[i].axes.length, vib: ps[i].vibrationActuator && ps[i].vibrationActuator.playEffect ? 1 : 0 });
            setPads(l);
            if (!raf && l.length && !destroyed) raf = requestAnimationFrame(poll);
        }
        return {
            supported: true,
            on: function (name, fn) {
                if (typeof fn !== 'function' || !listeners[name]) return function () {};
                listeners[name].push(fn);
                return function () { var l = listeners[name], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
            },
            pressed: function (i, dev) { if (dev) return !!(st[dev] && st[dev].p[i]); for (var d in st) if (st[d].p[i]) return true; return false; },
            value: function (i, dev) { if (dev) return st[dev] ? st[dev].v[i] || 0 : 0; var m = 0; for (var d in st) if (st[d].v[i] > m) m = st[d].v[i]; return m; },
            axis: function (i, dev) { var s = st[dev || last]; return s ? s.a[i] || 0 : 0; },
            pads: function () { return list.slice(); },
            name: nameOf,
            label: labelOf,
            vibrate: vibrate,
            vibrates: vibrates,
            _message: function (d) {
                if (!d) return;
                if (d.e === 'b') button(String(d.d), +d.i, !!d.p, +d.v || 0);
                else if (d.e === 'a' && d.a) axes(String(d.d), d.a);
                else if (d.e === 'pads') setPads(d.list);
                else if (d.e === 'direct') padDirect = !!d.on;
                else if (d.e === 'lost') { delete st[d.d]; }
            },
            _release: release,
            _standalone: function () {
                if (!navigator.getGamepads) return;
                window.addEventListener('gamepadconnected', standalonePads);
                window.addEventListener('gamepaddisconnected', standalonePads);
                standalonePads();
            },
            _stop: function () { if (raf) cancelAnimationFrame(raf); raf = 0; }
        };
    })();

    /* MyPC.net, MyPC.ai, MyPC.mic (API 10): what the sandboxed iframe cannot do, My PC does for the app.
     *   MyPC.net.fetch(url, { method, headers, body | json | form, responseType: 'text' | 'json' | 'arraybuffer', timeout, onChunk })
     *       web requests from My PC: on the TV no CORS limit. -> { ok, status, headers, body, text(), json() }
     *   MyPC.ai.generate({ provider, model, system, rules, context, examples, messages, prompt, output, schema, stream, ... }, { onDelta })
     *       any AI service set in the App Store Manager (keys never reach the app) or the app's own { type, url, key }
     *   MyPC.mic.start({ format, sampleRate, chunkMs, silence, maxSeconds }) / stop() / record(); MyPC.mic.on('data' | 'level' | 'end', fn)
     * Standalone (the page opened in a browser) the same calls run in the page itself: the SDK loads My PC's own
     * js/core/web-proxy.js, ai.js and mic.js next to it; there only APIs that allow CORS answer and AI needs the app's own key.
     * Full reference: sdk/GUIDE.md, "Web requests, AI and microphone". */
    var SDK_BASE = (function () {
        try { var s = document.currentScript && document.currentScript.src; if (s && /\/sdk\/[^\/?#]*([?#].*)?$/.test(s)) return s.replace(/sdk\/[^\/]*$/, ''); } catch (e) {}
        return 'https://imad-os.github.io/g/';
    })();
    var libs = {};
    function need(files) {                                     // standalone: My PC's own modules, loaded once
        return Promise.all(files.map(function (f) {
            if (!libs[f]) libs[f] = new Promise(function (resolve, reject) {
                var s = document.createElement('script');
                s.src = SDK_BASE + f;
                s.onload = resolve;
                s.onerror = function () { delete libs[f]; reject(bridgeError({ code: 'network', message: 'Could not load ' + f + ' from ' + SDK_BASE })); };
                (document.head || document.documentElement).appendChild(s);
            });
            return libs[f];
        }));
    }
    function bridgeError(e) { var x = new Error((e && e.message) || 'Failed.'); x.code = (e && e.code) || 'failed'; if (e && e.status) x.status = e.status; return x; }
    function viaShell() { return hosted && hostWin && info && !info.standalone; }
    function bridgeReady() {
        if (!info) return Promise.reject(bridgeError({ code: 'not-ready', message: 'Call MyPC.init() and wait for onInit first.' }));
        if (viaShell() && !(info.bridges)) return Promise.reject(bridgeError({ code: 'unsupported', message: 'This My PC is too old for this. Update My PC (Settings > Update).' }));
        return Promise.resolve();
    }
    function channel(type) {
        var waiting = {}, n = 1;
        return {
            call: function (op, payload, onEvent) {
                var rid = n++, p = new Promise(function (resolve, reject) {
                    waiting[rid] = { resolve: resolve, reject: reject, ev: onEvent };
                    var d = { rid: rid, op: op };
                    for (var k in payload) if (payload.hasOwnProperty(k)) d[k] = payload[k];
                    post(type, d);
                });
                p.rid = rid;
                return p;
            },
            _message: function (d) {
                var w = waiting[d.rid];
                if (!w) return false;
                if (d.ev) { if (w.ev) { try { w.ev(d); } catch (e) { try { console.error('[MyPC ' + type + '] ' + e); } catch (x) {} } } return true; }
                delete waiting[d.rid];
                if (d.error) w.reject(bridgeError(d.error)); else w.resolve(d.result);
                return true;
            }
        };
    }
    function textOf(b) { return typeof b === 'string' ? b : b instanceof ArrayBuffer ? new TextDecoder().decode(b) : b === null || b === undefined ? '' : JSON.stringify(b); }
    function response(r) {
        r.text = function () { return textOf(r.body); };
        r.json = function () { return typeof r.body === 'string' || r.body instanceof ArrayBuffer ? JSON.parse(textOf(r.body)) : r.body; };
        return r;
    }

    var net = (function () {
        var ch = channel('net');
        function request(req) {
            req = req && typeof req === 'object' ? req : {};
            var onChunk = typeof req.onChunk === 'function' ? req.onChunk : null, handle = null, rid = 0, wire = {};
            for (var k in req) if (req.hasOwnProperty(k) && k !== 'onChunk') wire[k] = req[k];
            if (onChunk) wire.stream = true;
            var p = bridgeReady().then(function () {
                if (viaShell()) { var q = ch.call('request', { req: wire }, function (d) { if (d.ev === 'chunk' && onChunk) onChunk(d.text); }); rid = q.rid; return q; }
                return need(['js/core/web-proxy.js']).then(function () {
                    return new Promise(function (resolve, reject) {
                        handle = WebProxy.request(wire, { lan: true }, onChunk, function (e, r) { if (e) reject(bridgeError(e)); else resolve(r); });
                    });
                });
            }).then(response);
            p.abort = function () { if (handle) handle.abort(); else if (rid) post('net', { rid: rid, op: 'abort' }); };
            return p;
        }
        return {
            request: request,
            fetch: function (url, opt) { var r = {}; opt = opt || {}; for (var k in opt) if (opt.hasOwnProperty(k)) r[k] = opt[k]; r.url = url; return request(r); },
            _message: ch._message
        };
    })();

    var ai = (function () {
        var ch = channel('ai');
        function run(op, req, opt) {
            opt = opt || {};
            req = req && typeof req === 'object' ? req : {};
            var job = null, rid = 0, onDelta = typeof opt.onDelta === 'function' ? opt.onDelta : null, onEvent = typeof opt.onEvent === 'function' ? opt.onEvent : null;
            var wire = {};
            for (var k in req) if (req.hasOwnProperty(k)) wire[k] = req[k];
            if (onDelta && wire.stream === undefined) wire.stream = true;
            function ev(d) { if (d.ev === 'delta' && onDelta) onDelta(d.text); if (onEvent) onEvent(d); }
            var p = bridgeReady().then(function () {
                if (viaShell()) { var q = ch.call(op, { req: wire }, ev); rid = q.rid; return q; }
                return need(['js/core/web-proxy.js', 'js/core/ai.js']).then(function () {
                    var prov = AI.resolve(wire.provider, pub.app_config && pub.app_config.ai && pub.app_config.ai.provider);
                    if (!prov) throw bridgeError({ code: 'no-provider', message: 'Standalone, give your own provider: { provider: { type: "openai", url, key, model } }. Inside My PC the TV\'s AI services are used.' });
                    job = op === 'raw' ? AI.raw(wire, prov, { lan: true }) : AI.start(wire, prov, ev, { lan: true });
                    return job.promise.catch(function (e) { throw bridgeError(e); });
                });
            });
            p.cancel = function () { if (job) job.cancel(); else if (rid) post('ai', { rid: rid, op: 'cancel' }); };
            return p;
        }
        return {
            generate: function (req, opt) { return run('generate', req, opt); },
            // MyPC.ai.chat('Hello') or chat({ prompt, system, ... }) -> the answer's text
            chat: function (req, opt) { return run('generate', typeof req === 'string' ? { prompt: req } : req, opt).then(function (r) { return r.text; }); },
            raw: function (req) { return run('raw', req); },
            providers: function () { return bridgeReady().then(function () { return viaShell() ? ch.call('providers', {}) : []; }); },
            _message: ch._message
        };
    })();

    var mic = (function () {
        var ch = channel('mic'), listeners = { data: [], level: [], end: [] }, on = false, ending = null;
        function emit(name, payload) { var l = listeners[name].slice(); for (var i = 0; i < l.length; i++) { try { l[i](payload); } catch (e) { try { console.error('[MyPC mic] ' + e); } catch (x) {} } } }
        function event(name, d) {
            if (name === 'end') { on = false; var e = ending; ending = null; emit('end', d); if (e) e.resolve(d.result); return; }
            emit(name, d);
        }
        function start(opts) {
            if (on) return Promise.reject(bridgeError({ code: 'busy', message: 'The microphone is already recording.' }));
            var wire = {};
            opts = opts && typeof opts === 'object' ? opts : {};
            for (var k in opts) if (opts.hasOwnProperty(k)) wire[k] = opts[k];
            on = true;
            return bridgeReady().then(function () {
                if (viaShell()) return ch.call('start', { opts: wire });
                return need(['js/core/web-proxy.js', 'js/core/mic.js']).then(function () {
                    return new Promise(function (resolve, reject) {
                        Mic.start(wire, function (ev, data) { event(ev, data); }, function (e, inf) { if (e) reject(bridgeError(e)); else resolve(inf); });
                    });
                });
            }).then(function (inf) { return inf; }, function (e) { on = false; throw e; });
        }
        function stop() {
            if (!on) return Promise.resolve(null);
            on = false;
            if (viaShell()) return ch.call('stop', {});
            return new Promise(function (resolve) { Mic.stop(function (e, r) { resolve(r); }); });
        }
        return {
            available: function () { return viaShell() ? !!(info.bridges && info.bridges.mic) : !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia); },
            start: start,
            stop: stop,
            cancel: function () { if (!on) return; on = false; if (viaShell()) ch.call('cancel', {}); else Mic.cancel(); },
            // start, then resolve with the recording when it stops by itself (silence, maxSeconds) or when stop() is called
            record: function (opts) {
                return start(opts).then(function () { return new Promise(function (resolve, reject) { ending = { resolve: resolve, reject: reject }; }); });
            },
            active: function () { return on; },
            on: function (name, fn) {
                if (typeof fn !== 'function' || !listeners[name]) return function () {};
                listeners[name].push(fn);
                return function () { var l = listeners[name], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
            },
            _message: function (d) {
                if (d.ev) { event(d.ev, d); return; }
                if (ch._message(d) && d.of !== undefined && ending) { var e = ending; ending = null; e.resolve(d.result); }
            },
            _stop: function () { on = false; ending = null; }
        };
    })();

    /* ---------------- speech to text: MyPC.stt (API 24) ----------------
     * The user turns it on in Control Panel > Speech to text; My PC listens (a phone in the Game controller's Buttons mode is
     * the microphone: Samsung keeps the remote's for Bixby) and gives the app the words. Check enabled() first: off = show
     * the keyboard (MyPC.text.keyboard) instead.
     *   MyPC.stt.enabled() -> true when it is on and something can listen now        MyPC.stt.status() -> { on, ready, why, lang, engine, source }
     *   MyPC.stt.check() -> Promise status (asked again)   MyPC.stt.listen({ lang, maxSeconds, silenceMs, hint }) -> Promise { text, lang, engine }
     *   MyPC.stt.stop() (stop now and write down what was heard)   cancel()   listening()
     *   MyPC.stt.on('text' | 'partial' | 'start' | 'level' | 'working' | 'error' | 'end' | 'status', fn) -> off()
     *     while the app has an on('text') listener, the phone's microphone button (or the remote's Record key) starts listening too.
     * Standalone (a browser): the browser's own speech recognition when it has one (Chrome). Full reference: sdk/GUIDE.md "Speech to text". */
    var stt = (function () {
        var ch = channel('stt'), names = { text: 1, partial: 1, start: 1, level: 1, working: 1, error: 1, end: 1, status: 1 }, ls = {}, st = null, on = false, local = null, wantSent = false;
        for (var n in names) ls[n] = [];
        function emit(name, d) { var l = ls[name].slice(); for (var i = 0; i < l.length; i++) { try { l[i](d); } catch (e) { try { console.error('[MyPC stt] ' + e); } catch (x) {} } } }
        function webRec() { return typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition) ? 1 : 0; }
        function cur() {
            if (viaShell()) return st || { on: false, ready: false, why: info.bridges && info.bridges.stt ? 'off' : 'old', lang: info.lang, engine: '', source: '' };
            return { on: true, ready: !!webRec(), why: webRec() ? '' : 'no-mic', lang: (info && info.lang) || 'en', engine: webRec() ? 'device' : '', source: webRec() ? 'device' : '' };
        }
        function event(d) {
            var name = d.ev, x = {};
            for (var k in d) if (d.hasOwnProperty(k) && k !== 'ev' && k !== 'of' && k !== 'rid') x[k] = d[k];
            if (name === 'status') { st = d.status || st; emit('status', cur()); return; }
            if (name === 'start') on = true;
            if (name === 'end') on = false;
            if (names[name]) emit(name, x);
        }
        function want() { if (viaShell() && ls.text.length && !wantSent) { wantSent = true; ch.call('want', { on: true }); } }
        function listen(opts) {
            var wire = {};
            opts = opts && typeof opts === 'object' ? opts : {};
            for (var k in opts) if (opts.hasOwnProperty(k) && typeof opts[k] !== 'function') wire[k] = opts[k];
            return bridgeReady().then(function () {
                if (viaShell()) {
                    if (!(info.bridges && info.bridges.stt)) throw bridgeError({ code: 'unsupported', message: 'This My PC has no speech to text yet. Update My PC (Settings > Update).' });
                    return ch.call('listen', { opts: wire });
                }
                if (on) throw bridgeError({ code: 'busy', message: 'Already listening.' });
                return need(['js/core/stt.js']).then(function () {
                    return new Promise(function (resolve, reject) {
                        var got = null, er = null;
                        on = true; emit('start', { engine: 'device', source: 'device', lang: Stt.langOf(wire.lang || (info && info.lang)) });
                        local = Stt.webRec(wire.lang || (info && info.lang), Math.max(1, Math.min(30, +wire.maxSeconds || 10)), function (type, d) {
                            if (type === 'text') { got = { text: d.text, lang: Stt.langOf(wire.lang || (info && info.lang)), engine: 'device' }; d = got; }
                            if (type === 'error') er = d;
                            if (type === 'end') { on = false; local = null; }
                            if (names[type]) emit(type, d);
                            if (type === 'end') { if (got) resolve(got); else reject(bridgeError(er || { code: 'cancelled', message: 'Stopped.' })); }
                        });
                    });
                });
            });
        }
        return {
            enabled: function () { var s = info ? cur() : null; return !!(s && s.on && s.ready); },
            status: function () { return info ? cur() : null; },
            check: function () { return bridgeReady().then(function () { return viaShell() && info.bridges && info.bridges.stt ? ch.call('status', {}).then(function (s) { st = s || st; return cur(); }) : cur(); }); },
            listen: listen,
            stop: function () { if (local) local.stop(); else if (viaShell()) ch.call('stop', {}); },
            cancel: function () { if (local) local.cancel(); else if (viaShell()) ch.call('cancel', {}); },
            listening: function () { return on; },
            on: function (name, fn) {
                if (typeof fn !== 'function' || !names[name]) return function () {};
                ls[name].push(fn);
                if (name === 'text') want();
                return function () { var l = ls[name], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
            },
            _init: function (s) { st = s && typeof s === 'object' ? s : null; wantSent = false; want(); },
            _message: function (d) { if (d.ev) { event(d); return; } ch._message(d); },
            _stop: function () { if (local) local.cancel(); on = false; }
        };
    })();

    /* ---------------- push notifications: MyPC.notify (API 12) ----------------
     * The notifications themselves come from the app's service (a .js file listed in mypc-app.json, run by the App Store
     * Manager: sdk/GUIDE.md "Push notifications"). In the app: ask the player once, at a good moment.
     *   MyPC.notify.request() -> Promise 'granted' | 'denied' | 'no-account' | 'unavailable'   (asks when not decided yet)
     *   MyPC.notify.status()  -> Promise, the same values without asking ('default' = not asked yet) */
    var notify = (function () {
        var ch = channel('notify');
        function go(op) {
            if (!info) return Promise.reject(bridgeError({ code: 'not-ready', message: 'Call MyPC.init() and wait for onInit first.' }));
            if (!viaShell() || !info.notify) return Promise.resolve('unavailable');
            return ch.call(op, {});
        }
        return {
            request: function () { return go('request'); },
            status: function () { return go('status'); },
            _message: function (d) { ch._message(d); }
        };
    })();

    /* ---------------- text from a phone: MyPC.text (API 13) ----------------
     * A phone in the Game controller's Text mode types with its own keyboard into the text field the TV uses. Nothing to do
     * for normal fields: while one of the app's <input> / <textarea> / contenteditable has the focus, the SDK tells My PC, and
     * the phone's text is written into it (an 'input' event each time; Send = an Enter keydown / keyup, then the form is sent).
     * A field drawn on a canvas (a name entry in a game) asks for the text itself:
     *   MyPC.text.open({ value, kind: 'text'|'multi'|'password'|'url'|'email'|'number'|'search'|'name', label, max,
     *                    onInput(v)   the whole text, each time it changes (Live on the phone),
     *                    onSend(v) })  the player pressed Send / Enter
     *   MyPC.text.close()   MyPC.text.active() -> true while open
     * Keys typed on the phone never reach the app as actions (no Back / pause while deleting a letter). */
    var text = (function () {
        var NOT = /^(checkbox|radio|button|submit|reset|range|file|color|image|hidden)$/i, own = null, seq = 0, cur = null, sent = '', timer = 0, started = false;
        function field(el) {
            if (!el || !el.tagName) return null;
            var tag = el.tagName;
            if (tag === 'TEXTAREA' || el.isContentEditable || (tag === 'INPUT' && !NOT.test(el.type || ''))) return el.disabled || el.readOnly ? null : el;
            return null;
        }
        function kindOf(el) {
            if (el.tagName === 'TEXTAREA' || el.isContentEditable) return 'multi';
            var ty = (el.type || '').toLowerCase(), im = (el.getAttribute('inputmode') || '').toLowerCase();
            if (/^(password|url|email|search)$/.test(ty)) return ty;
            if (ty === 'number' || ty === 'tel' || /^(numeric|decimal|tel)$/.test(im)) return 'number';
            return 'text';
        }
        function describe() {
            if (own) return { key: 'own' + own.id, f: { on: 1, id: own.id, kind: own.kind, label: own.label, v: own.kind === 'password' ? '' : own.v, max: own.max } };
            var el = field(document.activeElement);
            if (!el) return null;
            if (cur && cur.el === el) return { key: cur.key, el: el, f: cur.f };
            var k = kindOf(el), v = el.isContentEditable ? el.textContent : el.value, id = ++seq;
            var label = String(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.title || (el.labels && el.labels[0] ? el.labels[0].textContent : '') || '').replace(/\s+/g, ' ').trim().slice(0, 60);
            return { key: 'el' + id, el: el, f: { on: 1, id: id, kind: k, label: label, v: k === 'password' ? '' : String(v || '').slice(0, 2000), max: el.maxLength > 0 ? Math.min(2000, el.maxLength) : 2000 } };
        }
        function look() {
            timer = 0;
            if (!started || !hosted || !info || info.standalone) return;
            var d = describe(), key = d ? d.key : '';
            cur = d && d.el ? d : null;
            if (key === sent) return;
            sent = key;
            post('field', d ? d.f : { on: 0 });
        }
        function changed() { if (!timer) timer = setTimeout(look, 40); }
        function enter(el) {
            var go = true;
            ['keydown', 'keyup'].forEach(function (type) {
                var e;
                try { e = new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }); Object.defineProperty(e, 'keyCode', { get: function () { return 13; } }); Object.defineProperty(e, 'which', { get: function () { return 13; } }); } catch (x) { return; }
                if (!el.dispatchEvent(e) && type === 'keydown') go = false;
            });
            try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
            if (go && el.form && el.tagName === 'INPUT') { try { if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit(); } catch (e) {} }
        }
        return {
            open: function (o) {
                o = o || {};
                own = { id: ++seq, kind: /^(text|multi|password|url|email|number|search|name)$/.test(o.kind) ? o.kind : 'text', label: String(o.label || '').slice(0, 60),
                        v: String(o.value == null ? '' : o.value).slice(0, 2000), max: o.max > 0 ? Math.min(2000, Math.floor(o.max)) : 2000,
                        onInput: typeof o.onInput === 'function' ? o.onInput : null, onSend: typeof o.onSend === 'function' ? o.onSend : null };
                changed();
            },
            close: function () { if (!own) return; own = null; changed(); },
            active: function () { return !!own; },
            _start: function () {
                if (started || !hosted) return;
                started = true;
                document.addEventListener('focusin', changed, true);
                document.addEventListener('focusout', changed, true);
                changed();
            },
            _message: function (d) {
                var v = String(d && d.v != null ? d.v : '').slice(0, 2000), go = !!(d && d.go);
                if (own) {
                    own.v = v.slice(0, own.max);
                    try { if (own.onInput) own.onInput(own.v); if (go && own.onSend) own.onSend(own.v); } catch (e) { report(e, { where: 'MyPC.text' }); }
                    return;
                }
                var el = field(document.activeElement);
                if (!el) return;
                if (el.isContentEditable) el.textContent = v;
                else el.value = el.maxLength > 0 ? v.slice(0, el.maxLength) : v;
                try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
                if (go) enter(el);
            }
        };
    })();


    /* MyPC.drive (API 14): the Google Drive of the My PC profile. The user signs in ONCE, in My PC (Control Panel > Google
     * Drive, or MyPC.drive.signIn() which shows My PC's own sign-in screen over the app); My PC sends every Drive request
     * for the app, so the app never has a token, a Google client or Drive code of its own. My PC asks the user once per app
     * ("<app> wants to use your Google Drive"). Scope drive.file: the files My PC and its apps made, and the files the user
     * picked with MyPC.drive.addFiles() (a QR code: the phone chooses files from Drive).
     *   status()                      -> { configured, signedIn, needsSignIn, allowed, account: { email, name, picture } | null, picker }
     *   signIn() -> account           addFiles()
     *   list({ folder, place, search, q, orderBy, pageSize, pageToken }) -> { files, next }      listAll(opts, max)
     *   get(id)  createFolder(name, parentId)  rename(id, name)  move(id, folderId)  copy(id, folderId, name)  star(id, on)
     *   trash(id)  restore(id)  remove(id) (for ever)  setInfo(id, { description, appProperties })
     *   read(id, start, end) -> { buf, total, type }       download(id, { onProgress, max }) -> { buf, type, size }
     *   readText(id)  readJson(id)    upload({ name, data, type, parent, id, description, appProperties }, { onProgress }) -> file
     *   exportFile(id, mime)  thumbnail(link, size) -> { buf, type }  about()  appFolder() -> folder of this app in "My PC"
     *   saveJson(name, value) / loadJson(name, def): small files in appFolder() (saves, settings)
     *   stream(fileOrId, { worker: 'sw.js', onProgress }) -> { url, mode: 'worker' | 'blob', close() }   media to play
     * Every call returns a Promise with .abort(). Errors have .code: noconfig signed-out reauth denied not-found permission
     * quota too-big bad-request network timeout cancelled busy not-running unsupported http.
     * Standalone the SDK runs My PC's js/core/gdrive.js in the page with the same Google client, accounts in localStorage.
     * Full reference: sdk/GUIDE.md, "Google Drive". */
    var drive = (function () {
        var ch = channel('drive'), localP = null, LKEY = 'mypc_drive';
        var FS = 'https://firestore.googleapis.com/v1/projects/tvgames-f984d/databases/(default)/documents/', FKEY = 'AIzaSyBT0nk8uKUofgF5obP11R96lHtXbEVlKtc';
        function fsGet(path) {
            return fetch(FS + path + '?key=' + FKEY).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
                var f = d && d.fields, o = {};
                if (path.indexOf('apps/') === 0) f = f && f.config && f.config.mapValue && f.config.mapValue.fields && f.config.mapValue.fields.google && f.config.mapValue.fields.google.mapValue && f.config.mapValue.fields.google.mapValue.fields;
                for (var k in f || {}) if (f[k].stringValue !== undefined) o[k] = f[k].stringValue;
                return o.tvClientId ? o : null;
            }, function () { return null; });
        }
        // standalone (the page opened in a browser): My PC's own Drive module in this page
        function local() {
            if (localP) return localP;
            localP = need(['js/core/web-proxy.js', 'js/core/gdrive.js']).then(function () {
                GDrive.setStorage({
                    load: function () { try { return JSON.parse(localStorage.getItem(LKEY) || 'null'); } catch (e) { return null; } },
                    save: function (v) { try { localStorage.setItem(LKEY, JSON.stringify(v)); } catch (e) {} }
                });
                var own = pub.app_config && pub.app_config.google;
                if (own && (own.tvClientId || own.webClientSecret)) { GDrive.setConfig(own); return GDrive; }
                return fsGet('settings/google').then(function (c) { return c || fsGet('apps/mydrive'); }).then(function (c) { GDrive.setConfig(c); return GDrive; });
            });
            localP.catch(function () { localP = null; });
            return localP;
        }
        function ready() {
            return bridgeReady().then(function () {
                if (viaShell()) {
                    if (!info.bridges.drive) throw bridgeError({ code: 'unsupported', message: 'This My PC is too old for Google Drive. Update My PC (Control Panel > Update).' });
                    return null;
                }
                return local();
            });
        }
        function localOp(G, op, a, prog, cb) {
            var id = String(a.id || '');
            switch (op) {
                case 'status': var st = G.statusNow(); setTimeout(function () { cb(null, { configured: !!G.config(), signedIn: st.ok, needsSignIn: !st.ok && !!G.config(), allowed: true, account: st.account ? { email: st.account.email, name: st.account.name, picture: st.account.picture } : null, full: !!(st.account && st.account.full), picker: !!G.pickerUrl() && !(st.account && st.account.full) }); }, 0); return null;
                case 'signIn': return localSignIn(G, cb);
                case 'addFiles': var u = G.pickerUrl(); if (u) window.open(u, '_blank'); setTimeout(function () { cb(u ? null : { code: 'unsupported', message: 'No Google Picker is set up for My PC.' }, !!u); }, 0); return null;
                case 'list': return G.list(a, cb);
                case 'get': return G.get(id, cb);
                case 'mkdir': return G.mkdir(a.name, a.parent, cb);
                case 'rename': return G.rename(id, a.name, cb);
                case 'move': return G.move(id, a.to, cb);
                case 'copy': return G.copy(id, a.to, a.name, cb);
                case 'star': return G.star(id, a.on !== false, cb);
                case 'trash': return G.trash(id, cb);
                case 'untrash': return G.untrash(id, cb);
                case 'remove': return G.remove(id, cb);
                case 'setInfo': return G.setInfo(id, a, cb);
                case 'read': return G.read(id, a.start, a.end, cb);
                case 'download': return G.download(id, { max: a.max, onProgress: prog }, cb);
                case 'upload': return G.upload(a, prog, cb);
                case 'export': return G.exportFile(id, a.mime, cb);
                case 'thumb': return G.thumb(a.link, a.size, cb);
                case 'about': return G.about(cb);
                case 'appFolder': return G.appFolder((info && info.app && info.app.id) || location.hostname || 'app', document.title || 'App', cb);
            }
            setTimeout(function () { cb({ code: 'bad-request', message: 'Unknown Drive operation ' + op }); }, 0);
            return null;
        }
        // standalone sign-in: a plain box with Google's code (inside My PC, My PC draws its own screen)
        function localSignIn(G, cb) {
            var box = document.createElement('div');
            box.setAttribute('role', 'dialog');
            box.style.cssText = 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;font:20px/1.5 system-ui,sans-serif;color:#fff';
            box.innerHTML = '<div style="background:#2b2b2b;border-radius:12px;padding:32px 40px;max-width:720px;text-align:center"><h2 style="margin:0 0 12px">Sign in to Google Drive</h2><p data-t>Asking Google…</p><div data-c style="font:700 40px monospace;letter-spacing:.15em;margin:12px 0"></div><button data-x style="font:inherit;padding:8px 24px">Cancel</button></div>';
            document.body.appendChild(box);
            var flow = null;
            function end(e, r) { if (box.parentNode) box.parentNode.removeChild(box); cb(e, r); }
            box.querySelector('[data-x]').onclick = function () { if (flow) flow.cancel(); else end({ code: 'cancelled', message: 'Cancelled.' }); };
            if (!G.config()) { setTimeout(function () { end({ code: 'noconfig', message: 'No Google client is set up for My PC (App Store Manager > Google Drive), and the app config has no google.tvClientId.' }); }, 0); return null; }
            flow = G.signIn(function (c) {
                if (c.phone) {          // full Drive access: Google's page in another tab (or on a phone), then this page goes on by itself
                    box.querySelector('[data-t]').textContent = 'Open this page, sign in to Google and allow Google Drive. This page continues by itself.';
                    var a = document.createElement('a'); a.href = c.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Sign in with Google'; a.style.cssText = 'color:#8ab4f8;font:600 28px system-ui,sans-serif';
                    var cc = box.querySelector('[data-c]'); cc.textContent = ''; cc.appendChild(a);
                    return;
                }
                box.querySelector('[data-t]').textContent = 'On a phone or computer, open ' + c.url + ' and enter this code:';
                box.querySelector('[data-c]').textContent = c.userCode;
            }, function (e, acc) { end(e, acc ? { email: acc.email, name: acc.name, picture: acc.picture } : null); });
            return { abort: function () { if (flow) flow.cancel(); } };
        }
        function call(op, args, onProgress) {
            var rid = 0, job = null, gone = false;
            args = args && typeof args === 'object' ? args : {};
            var wire = {};
            for (var k in args) if (args.hasOwnProperty(k) && typeof args[k] !== 'function') wire[k] = args[k];
            if (onProgress) wire.progress = true;
            function prog(p) { if (onProgress) { try { onProgress(p); } catch (e) {} } }
            var p = ready().then(function (G) {
                if (gone) throw bridgeError({ code: 'cancelled', message: 'Cancelled.' });
                if (!G) { var q = ch.call(op, { args: wire }, function (d) { if (d.ev === 'progress') prog(d.p); }); rid = q.rid; return q; }
                return new Promise(function (resolve, reject) { job = localOp(G, op, wire, onProgress ? prog : null, function (e, r) { if (e) reject(bridgeError(e)); else resolve(r); }); });
            });
            p.abort = function () { gone = true; if (job) job.abort(); else if (rid) post('drive', { rid: rid, op: 'abort' }); };
            return p;
        }
        function chain(p, fn) { var q = p.then(fn); q.abort = p.abort; return q; }
        function idOf(f) { return typeof f === 'string' ? f : f && f.id; }
        function text(buf) { return new TextDecoder().decode(buf); }

        /* ---- media: <audio> / <video> cannot send Google's header, so the app's own service worker answers the player's
         * Range requests with pieces read through My PC (sdk/drive-sw.js). Without a worker: the whole file as a blob: URL. */
        var streams = {}, workers = {}, listening = false;
        function onSw(e) {
            var d = e.data;
            if (!d || d.mypcDrive !== 1 || !e.ports || !e.ports[0]) return;
            var port = e.ports[0], s = streams[d.token];
            if (!s) return port.postMessage({ error: 'gone', status: 404 });
            if (s.size && d.start >= s.size) return port.postMessage({ error: 'range', status: 416 });
            var end = s.size ? Math.min(d.end, s.size - 1) : d.end;
            var q = call('read', { id: s.id, start: d.start, end: end });
            s.jobs.push(q);
            q.then(function (r) { s.size = s.size || r.total; port.postMessage({ buf: r.buf, total: r.total || s.size, type: s.type || r.type }, [r.buf]); },
                   function (err) { s.lastError = err; port.postMessage({ error: err.code || 'error', status: err.status || 502 }); });
        }
        function worker(path) {
            if (!path || !('serviceWorker' in navigator)) return Promise.resolve(false);
            if (workers[path]) return workers[path];
            if (!listening) { listening = true; navigator.serviceWorker.addEventListener('message', onSw); }
            workers[path] = navigator.serviceWorker.register(path).then(function () { return navigator.serviceWorker.ready; }).then(function () {
                if (navigator.serviceWorker.controller) return true;
                return new Promise(function (res) {               // first visit: the worker takes the page a moment after it starts
                    var t = setTimeout(function () { res(!!navigator.serviceWorker.controller); }, 3000);
                    navigator.serviceWorker.addEventListener('controllerchange', function () { clearTimeout(t); res(true); }, { once: true });
                });
            }).catch(function () { return false; });
            return workers[path];
        }
        function stream(file, opts) {
            opts = opts || {};
            var id = idOf(file), meta = typeof file === 'object' && file ? file : {};
            if (!id) return Promise.reject(bridgeError({ code: 'bad-request', message: 'Give a file or its id.' }));
            return worker(opts.worker).then(function (ok) {
                if (ok) {
                    var tok = '';
                    for (var i = 0; i < 4; i++) tok += Math.floor(Math.random() * 2176782336).toString(36);
                    var s = streams[tok] = { id: id, size: +meta.size || 0, type: meta.mimeType || '', jobs: [], lastError: null };
                    return { url: new URL('__mypc_drive/' + tok, location.href).href, mode: 'worker', lastError: function () { return s.lastError; },
                             close: function () { s.jobs.forEach(function (j) { try { j.abort(); } catch (e) {} }); delete streams[tok]; } };
                }
                return download(id, { onProgress: opts.onProgress, max: opts.max }).then(function (r) {
                    var u = URL.createObjectURL(new Blob([r.buf], { type: meta.mimeType || r.type || '' }));
                    return { url: u, mode: 'blob', lastError: function () { return null; }, close: function () { URL.revokeObjectURL(u); } };
                });
            });
        }
        function download(id, opt) { opt = opt || {}; return call('download', { id: idOf(id), max: opt.max }, opt.onProgress); }
        function listAll(opts, max) {
            max = Math.max(1, Math.min(10000, +max || 1000));
            var out = [], o = {}, k;
            for (k in opts || {}) o[k] = opts[k];
            o.pageSize = o.pageSize || 1000;
            function page(tok) { o.pageToken = tok || ''; return call('list', o).then(function (r) { out = out.concat(r.files); return r.next && out.length < max ? page(r.next) : out.slice(0, max); }); }
            return page('');
        }
        function inApp(name) {
            return call('appFolder').then(function (f) {
                return call('list', { folder: f.id, q: "name = '" + String(name).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'", pageSize: 1 }).then(function (r) { return { folder: f, file: r.files[0] || null }; });
            });
        }
        return {
            FOLDER: 'application/vnd.google-apps.folder',
            status: function () { return call('status'); },
            signIn: function () { return call('signIn'); },
            addFiles: function () { return call('addFiles'); },
            list: function (opts) { return call('list', opts); },
            listAll: listAll,
            get: function (id) { return call('get', { id: idOf(id) }); },
            createFolder: function (name, parent) { return call('mkdir', { name: name, parent: idOf(parent) || 'root' }); },
            rename: function (id, name) { return call('rename', { id: idOf(id), name: name }); },
            move: function (id, to) { return call('move', { id: idOf(id), to: idOf(to) || 'root' }); },
            copy: function (id, to, name) { return call('copy', { id: idOf(id), to: idOf(to), name: name }); },
            star: function (id, on) { return call('star', { id: idOf(id), on: on !== false }); },
            trash: function (id) { return call('trash', { id: idOf(id) }); },
            restore: function (id) { return call('untrash', { id: idOf(id) }); },
            remove: function (id) { return call('remove', { id: idOf(id) }); },
            setInfo: function (id, meta) { var a = { id: idOf(id) }; meta = meta || {}; if (meta.description !== undefined) a.description = meta.description; if (meta.appProperties) a.appProperties = meta.appProperties; return call('setInfo', a); },
            read: function (id, start, end) { return call('read', { id: idOf(id), start: start, end: end }); },
            download: download,
            readText: function (id) { return chain(download(id), function (r) { return text(r.buf); }); },
            readJson: function (id) { return chain(download(id), function (r) { return JSON.parse(text(r.buf)); }); },
            upload: function (o, opt) { opt = opt || {}; return call('upload', o, opt.onProgress); },
            exportFile: function (id, mime) { return call('export', { id: idOf(id), mime: mime }); },
            thumbnail: function (link, size) { return call('thumb', { link: link, size: size }); },
            about: function () { return call('about'); },
            appFolder: function () { return call('appFolder'); },
            saveJson: function (name, value) {
                return inApp(name).then(function (x) {
                    var o = { name: name, data: JSON.stringify(value), type: 'application/json' };
                    if (x.file) o.id = x.file.id; else o.parent = x.folder.id;
                    return call('upload', o);
                });
            },
            loadJson: function (name, def) {
                return inApp(name).then(function (x) { return x.file ? download(x.file.id).then(function (r) { return JSON.parse(text(r.buf)); }) : (def === undefined ? null : def); });
            },
            stream: stream,
            _message: ch._message
        };
    })();

    /* MyPC.usb and MyPC.copy (API 16, on the TV): the USB drives plugged into the TV, and copies between Google Drive and
     * those drives done by My PC itself (both ways, files and whole folders, 4 MB at a time, they go on after the app is
     * closed, a restart or a network cut). My PC asks the user once per app ("<app> wants to use your USB drives"); a copy
     * also needs MyPC.drive's permission. Paths are real paths like /opt/media/USBDriveA1/Photos.
     *   usb.drives() -> [{ path, name, free, total }]     usb.list(path) -> [{ name, path, dir, size }]
     *   usb.createFolder(parentPath, name) -> { name, path }    usb.read(path, start, end) -> { buf }    usb.stat(path)
 *   usb.remove(path) -> true   (API 25) a file, or a folder with everything in it, deleted for ever: ask the user first
     *   copy.toUsb(driveFilesOrIds, usbFolderPath, { ifExists: 'skip' | 'replace' | 'keep' }) -> job
     *   copy.toDrive(usbPaths, driveFolderId, { ifExists }) -> job       copy.jobs() -> [job]
     *   copy.pause(id) / resume(id) / cancel(id) / clear(id) -> job      copy.onChange(fn(job)) -> off()
     * job: { id, dir, state (queued scanning copying waiting paused done failed cancelled), dest: { path | id, name }, files,
     *        bytes, doneFiles, doneBytes, skipped, failed: [{ name, message }], current: { name, size, done }, error, progress }
     * Standalone (no My PC around): every call fails with code 'unsupported'. Full reference: sdk/GUIDE.md, "USB drives". */
    function shellOnly(type, ch, op, args) {
        var p = bridgeReady().then(function () {
            if (!viaShell()) throw bridgeError({ code: 'unsupported', message: 'USB drives and copies need My PC on a TV.' });
            if (!info.bridges || !info.bridges[type]) throw bridgeError({ code: 'unsupported', message: info.bridges && info.bridges.drive && !(type === 'files' && info.bridges.usb) ? 'This device has no USB drives (only a TV has them).' : 'This My PC is too old. Update My PC (Control Panel > Update).' });
            return ch.call(op, { args: args || {} });
        });
        p.abort = function () {};
        return p;
    }
    var usb = (function () {
        var ch = channel('usb');
        function pathOf(f) { return typeof f === 'string' ? f : f && f.path; }
        return {
            drives: function () { return shellOnly('usb', ch, 'drives'); },
            list: function (path) { return shellOnly('usb', ch, 'list', { path: pathOf(path) }); },
            stat: function (path) { return shellOnly('usb', ch, 'stat', { path: pathOf(path) }); },
            createFolder: function (parent, name) { return shellOnly('usb', ch, 'mkdir', { path: pathOf(parent), name: name }); },
            read: function (path, start, end) { return shellOnly('usb', ch, 'read', { path: pathOf(path), start: start, end: end }); },
            remove: function (path) { return shellOnly('usb', ch, 'remove', { path: pathOf(path) }); },
            _message: ch._message
        };
    })();
    /* MyPC.files (API 28, on the TV): the app's OWN folder on a USB drive, <drive>/MyPC/Data/<app id>/, seen as "/".
     * Every path is inside it ("saves/a.json" = "/saves/a.json"); "..", names starting with a dot and names a USB drive refuses
     * are 'bad-request'. No permission prompt (the folder is the app's own). Errors: nousb (no drive plugged in), unsupported
     * (not a TV / standalone), not-found, exists, too-big (16 MB per read / write call), full, perm, io.
     *   files.available() -> true | false                   files.info() -> { drive, free, total }
     *   files.list(path = '/') -> [{ name, path, dir, size }]  files.stat(path) -> { exists, dir, size, path }   files.exists(path)
     *   files.read(path, start, end) -> ArrayBuffer         files.readText(path)        files.readJson(path, fallback)
     *   files.write(path, data) -> { name, path, size }      data: text, ArrayBuffer, typed array or Blob
     *   files.append(path, data)    files.writeText(path, text)    files.writeJson(path, value)
     *   files.createFolder(path) -> { name, path, dir }      files.remove(path) -> true (a file, or a folder with everything)
     * Full reference: sdk/GUIDE.md, "The app's own folder on a USB drive". */
    var files = (function () {
        var ch = channel('files');
        function call(op, args) { return shellOnly('files', ch, op, args); }
        function bytes(data) {
            if (typeof Blob !== 'undefined' && data instanceof Blob) return data.arrayBuffer();
            if (typeof data === 'string') return Promise.resolve(new TextEncoder().encode(data).buffer);
            if (data instanceof ArrayBuffer) return Promise.resolve(data);
            if (data && data.buffer instanceof ArrayBuffer) return Promise.resolve(data.buffer.slice(data.byteOffset || 0, (data.byteOffset || 0) + data.byteLength));
            return Promise.reject(bridgeError({ code: 'bad-request', message: 'Give text, an ArrayBuffer, a typed array or a Blob.' }));
        }
        function put(path, data, append) { return bytes(data).then(function (buf) { return call('write', { path: path, data: buf, append: !!append }); }); }
        function read(path, start, end) { return call('read', { path: path, start: start, end: end }).then(function (r) { return r.buf; }); }
        function readText(path) { return read(path).then(function (b) { return new TextDecoder('utf-8').decode(b); }); }
        return {
            available: function () { return call('info').then(function () { return true; }, function () { return false; }); },
            info: function () { return call('info'); },
            list: function (path) { return call('list', { path: path || '/' }); },
            stat: function (path) { return call('stat', { path: path }); },
            exists: function (path) { return call('stat', { path: path }).then(function (s) { return !!s.exists; }); },
            read: read,
            readText: readText,
            readJson: function (path, def) {
                return readText(path).then(function (t) { return JSON.parse(t); }, function (e) { if (e.code === 'not-found' && def !== undefined) return def; throw e; });
            },
            write: function (path, data) { return put(path, data, false); },
            append: function (path, data) { return put(path, data, true); },
            writeText: function (path, text) { return put(path, String(text), false); },
            writeJson: function (path, value) { return put(path, JSON.stringify(value), false); },
            createFolder: function (path) { return call('mkdir', { path: path }); },
            remove: function (path) { return call('remove', { path: path }); },
            _message: ch._message
        };
    })();

    /* MyPC.open (API 25; API 26: over the app): a picture, video or song of Google Drive (a MyPC.drive file object) or of a USB
     * drive (a MyPC.usb.list entry) opens in My PC's own app: MyPhotos, MyVideos or MyMusic, ON TOP of the app (API 26): the app is
     * paused (onPause), the window zooms out of opts.from, and Back shrinks it back and the app goes on (onResume), same screen,
     * nothing reloads. Say which ones you use in MyPC.init({ uses: ['photos', 'videos', 'music'] }) ('all' = the three): My PC gets
     * them ready while the app starts, and only those may open. The promise resolves (true) once it is shown, or rejects:
     * 'unsupported' (not a picture / video / song, not in uses, or an older My PC: show it yourself), 'too-big' (a Drive video this
     * device cannot stream: play it yourself), 'denied' (use MyPC.drive / MyPC.usb first), 'busy' (one is already open).
     *   MyPC.open(file, { list: [the folder's files], folder: 'Holidays', from: tileElement })
     *   list: Left / Right in MyPhotos, the queue in MyMusic; from: the element (or { x, y, w, h } in CSS px) the zoom starts from */
    var openApp = (function () {
        var ch = channel('open');
        function one(f) {
            if (!f || typeof f !== 'object') return null;
            if (typeof f.path === 'string' && f.path) return { s: 'usb', path: f.path, n: f.name || '', mime: f.mimeType || '', size: +f.size || 0 };
            if (typeof f.id === 'string' && f.id) return { s: 'gd', id: f.id, n: f.name || '', mime: f.mimeType || '', size: +f.size || 0 };
            return null;
        }
        function open(file, opts) {
            opts = opts || {};
            var p = bridgeReady().then(function () {
                if (!viaShell()) throw bridgeError({ code: 'unsupported', message: 'Opening files in My PC\'s apps needs My PC.' });
                if (!info.bridges || !info.bridges.open) throw bridgeError({ code: 'unsupported', message: 'This My PC is too old. Update My PC (Control Panel > Update).' });
                var item = one(file);
                if (!item) throw bridgeError({ code: 'bad-request', message: 'Give a MyPC.drive file object or a MyPC.usb entry.' });
                var list = Array.isArray(opts.list) ? opts.list.slice(0, 1000).map(one).filter(Boolean) : [];
                return ch.call('open', { args: { item: item, list: list, folder: String(opts.folder || '').slice(0, 120), from: fromRect(opts.from) } });
            });
            p.abort = function () {};
            return p;
        }
        function fromRect(f) {
            var r = null;
            try { r = f && typeof f.getBoundingClientRect === 'function' ? f.getBoundingClientRect() : f; } catch (e) { r = null; }
            if (!r || !(+r.width || +r.w) || !(+r.height || +r.h)) return null;
            return { x: +(r.left != null ? r.left : r.x) || 0, y: +(r.top != null ? r.top : r.y) || 0, w: +(r.width || r.w), h: +(r.height || r.h), vw: window.innerWidth || 0, vh: window.innerHeight || 0 };
        }
        open._message = ch._message;
        return open;
    })();
    /* MyPC.music (API 27): MyMusic's playlists and favourite radio stations, and its player, for an app or a game that draws its
     * OWN controls (a car radio in a driving game). No MyMusic screen ever opens: My PC plays the music the same way it plays
     * music under any game (the TV's own player, nothing drawn), the app only gets JSON. The music goes on after the app closes
     * (call pause() in onDestroy if it should not). Standalone (no My PC): every call fails with code 'unsupported'.
     *   playlists() -> [{ id, name, kind: 'songs' | 'folder', count, at }]       tracks(listId) -> [track]
     *   stations('favs' | 'recent' | 'mine') -> [station]                         queue() -> { at, list: [track] }
     *   playList(id, { index, shuffle, restart }) / playStation(id, { which, restart }) (the one already in the player goes on) / play() / pause() / toggle() / next() / prev() / stop()
     *   seek(seconds) / seekBy(seconds) / setShuffle(on) / setRepeat('off' | 'all' | 'one')     each -> state
     *   state() -> state            onChange(fn(state, why)) -> off()
     * track { title, artist, album, dur, source, live }, station { id, name, genres, languages, country, logo, bitrate, codec, hls, own, works },
     * state { has, playing, loading, live, title, artist, album, pos, dur, ts, index, count, shuffle, repeat, error, from: { kind, name, id }, station, logo }.
     * Position now = state.pos + (Date.now() - state.ts) / 1000 while state.playing && !state.loading && !state.live. Full reference: GUIDE.md section 25. */
    var music = (function () {
        var ch = channel('music'), fns = [], watching = null;
        function call(op, args) {
            var p = bridgeReady().then(function () {
                if (!viaShell()) throw bridgeError({ code: 'unsupported', message: 'MyMusic needs My PC (open the app inside My PC).' });
                if (!info.bridges || !info.bridges.music) throw bridgeError({ code: 'unsupported', message: 'This My PC is too old for MyPC.music. Update My PC (Control Panel > Update).' });
                return ch.call(op, { args: args || {} });
            });
            p.abort = function () {};
            return p;
        }
        function idOf(x) { return x && typeof x === 'object' ? x.id : x; }
        return {
            state: function () { return call('state'); },
            playlists: function () { return call('playlists'); },
            tracks: function (list) { return call('tracks', { list: idOf(list) }); },
            stations: function (which) { return call('stations', { which: which || 'favs' }); },
            queue: function () { return call('queue'); },
            playList: function (list, opts) { opts = opts || {}; return call('play', { list: idOf(list), index: opts.index, shuffle: opts.shuffle, restart: opts.restart === true }); },
            playStation: function (st, opts) { opts = opts || {}; return call('play', { station: idOf(st), which: opts.which || 'favs', restart: opts.restart === true }); },
            play: function () { return call('play'); },
            pause: function () { return call('pause'); },
            toggle: function () { return call('toggle'); },
            next: function () { return call('next'); },
            prev: function () { return call('prev'); },
            stop: function () { return call('stop'); },
            seek: function (s) { return call('seek', { pos: +s }); },
            seekBy: function (s) { return call('seekBy', { by: +s }); },
            setShuffle: function (on) { return call('shuffle', { on: on !== false }); },
            setRepeat: function (mode) { return call('repeat', { mode: mode }); },
            // fn(state, why) after each change of the player (play, pause, next song, loading, error...); not every second
            onChange: function (fn) {
                if (typeof fn !== 'function') return function () {};
                fns.push(fn);
                if (!watching) { watching = call('watch'); watching.catch(function () { watching = null; }); }
                return function () { var i = fns.indexOf(fn); if (i >= 0) fns.splice(i, 1); if (!fns.length && watching) { watching = null; call('unwatch').catch(function () {}); } };
            },
            _message: function (d) {
                if (d && d.ev === 'state' && !d.rid) { var l = fns.slice(); for (var i = 0; i < l.length; i++) { try { l[i](d.state, d.why || ''); } catch (e) { try { console.error('[MyPC music] ' + e); } catch (x) {} } } return true; }
                return ch._message(d);
            }
        };
    })();
    var copy = (function () {
        var ch = channel('copy'), fns = [], watching = null;
        function idOf(f) { return typeof f === 'string' ? f : f && (f.id || f.path); }
        function start(dir, items, dest, opts) {
            items = (Array.isArray(items) ? items : [items]).map(idOf);
            return shellOnly('copy', ch, 'start', { dir: dir, items: items, dest: idOf(dest), ifExists: (opts && opts.ifExists) || 'skip' });
        }
        return {
            toUsb: function (files, folderPath, opts) { return start('toUsb', files, folderPath, opts); },
            toDrive: function (paths, folderId, opts) { return start('toDrive', paths, folderId || 'root', opts); },
            jobs: function () { return shellOnly('copy', ch, 'jobs'); },
            pause: function (id) { return shellOnly('copy', ch, 'pause', { id: idOf(id) }); },
            resume: function (id) { return shellOnly('copy', ch, 'resume', { id: idOf(id) }); },
            cancel: function (id) { return shellOnly('copy', ch, 'cancel', { id: idOf(id) }); },
            clear: function (id) { return shellOnly('copy', ch, 'clear', { id: idOf(id) }); },
            // fn(job) at every change of this app's copies (about twice a second while one runs); My PC then shows no card of its own
            onChange: function (fn) {
                if (typeof fn !== 'function') return function () {};
                fns.push(fn);
                if (!watching) { watching = shellOnly('copy', ch, 'watch'); watching.catch(function () { watching = null; }); }
                return function () { var i = fns.indexOf(fn); if (i >= 0) fns.splice(i, 1); };
            },
            _message: function (d) {
                if (d && d.ev === 'job' && !d.rid) { for (var i = 0; i < fns.length; i++) { try { fns[i](d.job); } catch (e) { try { console.error('[MyPC copy] ' + e); } catch (x) {} } } return true; }
                return ch._message(d);
            }
        };
    })();

    /* MyPC.video (API 17, on the TV): the TV's own video player (Samsung AVPlay), played by My PC for the app. The picture is
     * drawn BEHIND the web page: keep your page transparent where it must show (the whole screen, or a box for a preview).
     * http streams play too (no mixed-content block), and USB paths once MyPC.usb is allowed. One video at a time.
     *   video.supported()                          true on a TV (else use your own <video>)
     *   video.open(url, { start, live, rect, fit, ua }) -> { duration, live, tracks }     start in seconds; rect: an element or { x, y, w, h }
     *   video.play() pause() stop() seek(seconds) rect(elementOr{x,y,w,h} | null = whole screen) fit('fit' | 'fill' | 'auto')
     *   video.tracks() -> { audio: [{ index, lang, codec, channels }], text: [{ index, lang }], video: { w, h }, cur: { audio, text } }
     *   video.track('audio' | 'text', index)   video.subtitles(on)   video.speed(rate)   video.state() -> { state, t, d }
     *   video.on('state' | 'time' | 'buffer' | 'sub' | 'error' | 'info', fn) -> off()
     *     state: { state: 'buffering' | 'playing' | 'paused' | 'ended' | 'idle' }  time: { t, d }  buffer: { p }  sub: { text, dur }
     *     error: { code: 'network' | 'format' | 'not-found' | 'drm' | 'player' | 'restore' }   info: { w, h }
     * Under My PC's menu the video waits and plays again on Resume. Full reference: sdk/GUIDE.md, "Video". */
    var video = (function () {
        var ch = channel('video'), fns = {};
        function rectOf(r) {
            if (!r) return { full: 1 };
            if (r.getBoundingClientRect) { var b = r.getBoundingClientRect(); r = { x: b.left, y: b.top, w: b.width, h: b.height }; }
            return { x: +r.x || 0, y: +r.y || 0, w: +r.w || 0, h: +r.h || 0, vw: window.innerWidth, vh: window.innerHeight };
        }
        function call(op, args) {
            var p = bridgeReady().then(function () {
                if (!viaShell() || !info.bridges || !info.bridges.video) throw bridgeError({ code: 'unsupported', message: 'The TV player needs My PC on a TV: use a <video> element.' });
                return ch.call(op, { args: args || {} });
            });
            p.catch(function () {});
            return p;
        }
        return {
            supported: function () { return !!(viaShell() && info.bridges && info.bridges.video); },
            open: function (url, o) {
                o = o || {};
                return call('open', { url: String(url || ''), start: +o.start || 0, live: !!o.live, rect: o.rect ? rectOf(o.rect) : null, fit: o.fit || 'fit', ua: o.ua || '' });
            },
            play: function () { return call('play'); },
            pause: function () { return call('pause'); },
            stop: function () { return call('stop'); },
            seek: function (t) { return call('seek', { t: +t || 0 }); },
            rect: function (r) { return call('rect', rectOf(r)); },
            fit: function (mode) { return call('fit', { mode: mode }); },
            tracks: function () { return call('tracks'); },
            track: function (kind, index) { return call('track', { kind: kind === 'text' ? 'text' : 'audio', index: +index || 0 }); },
            subtitles: function (on) { return call('subs', { on: !!on }); },
            speed: function (rate) { return call('speed', { rate: +rate || 1 }); },
            state: function () { return call('state'); },
            on: function (name, fn) {
                if (typeof fn !== 'function') return function () {};
                (fns[name] = fns[name] || []).push(fn);
                return function () { var l = fns[name] || [], i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); };
            },
            _message: function (d) {
                if (d && d.ev && !d.rid) {
                    var l = (fns[d.ev] || []).slice();
                    for (var i = 0; i < l.length; i++) { try { l[i](d); } catch (e) { report(e, { where: 'MyPC.video ' + d.ev }); } }
                    return true;
                }
                return ch._message(d);
            }
        };
    })();

    /* MyPC.text.keyboard(opts) (API 17): My PC's on-screen keyboard over the app, so the remote alone can type (a search, an
     * address, a password). opts: { value, kind: 'text' | 'search' | 'url' | 'password' | 'email' | 'number' | 'user' | 'name',
     * label, placeholder, ok (the OK key's label), max }. Resolves with the text, or null when the player went Back. Standalone: the browser's prompt(). */
    var kb = (function () {
        var ch = channel('kb');
        return {
            open: function (o) {
                o = o || {};
                if (!viaShell() || !info.bridges || !info.bridges.keyboard) {
                    return new Promise(function (res) { var v = null; try { v = window.prompt(String(o.label || ''), String(o.value == null ? '' : o.value)); } catch (e) {} res(v === undefined ? null : v); });
                }
                return ch.call('open', { value: String(o.value == null ? '' : o.value), kind: String(o.kind || 'text'), label: String(o.label || ''), placeholder: String(o.placeholder || ''), ok: String(o.ok || ''), max: +o.max || 200 });
            },
            _message: ch._message
        };
    })();
    text.keyboard = kb.open;

    // MyPC.bug(note, data, image): a bug the player reports (a button in the app), saved by My PC for the app's developer
    // (Firestore "bugs", readable by id). data = any JSON value (a log of what happened), image = a JPEG data URL (canvas
    // toDataURL('image/jpeg', 0.7) of a small canvas). Resolves with the report's id (show it to the player). API 22.
    var bug = (function () {
        var n = 0, waiting = {};
        function send(note, d, img) {
            var text = '';
            if (d !== undefined && d !== null) { try { text = typeof d === 'string' ? d : JSON.stringify(d); } catch (e) { text = String(d); } }
            if (!hosted) { try { console.warn('[MyPC] bug (standalone, not sent): ' + note, d); } catch (e) {} return Promise.reject(bridgeError({ code: 'standalone', message: 'Bug reports are sent only inside My PC.' })); }
            return new Promise(function (resolve, reject) {
                var rid = ++n;
                waiting[rid] = { resolve: resolve, reject: reject };
                setTimeout(function () { if (waiting[rid]) { delete waiting[rid]; reject(bridgeError({ code: 'timeout', message: 'My PC did not answer (too old, or offline).' })); } }, 40000);
                post('bug', { rid: rid, note: String(note || '').slice(0, 500), data: text, img: typeof img === 'string' ? img : '' });
            });
        }
        send._message = function (d) {
            var w = waiting[d && d.rid]; if (!w) return; delete waiting[d.rid];
            if (d.error) w.reject(bridgeError({ code: String(d.error), message: 'The bug report was not sent: ' + d.error })); else w.resolve(d.result);
        };
        return send;
    })();

    var pub = {
        version: VERSION,
        apiLevel: API,                   // 3 added MyPC.multiplayer, 4 MyPC.pad and the pad option of init(), 7 MyPC.bluetooth, 8 MyPC.sensors, 9 MyPC.gamepad, 10 MyPC.net / ai / mic, 11 error reports (MyPC.report), 12 MyPC.notify + MyPC.launch, 13 MyPC.text, 14 MyPC.drive, 15 no input while paused, 16 MyPC.usb + MyPC.copy, 17 MyPC.video + MyPC.back + init keys + MyPC.text.keyboard, 18 every button to the app: onInput returning false for 'cancel' = nothing to close (My PC's menu), 19 MyPC.buttons (init keys 'buttons': the remote's buttons by name), 22 MyPC.bug (a bug report with a log and a screenshot), 23 the USB copy for when the internet fails (MyPC.offline, fetch() from the drive), 24 MyPC.stt (speech to text), 25 MyPC.open (a picture / video / song in MyPhotos / MyVideos / MyMusic) + MyPC.usb.remove, 26 MyPC.open over the app (no reload, init uses, the from zoom), 27 MyPC.music (MyMusic's playlists and radio favourites, played under the app, JSON only), 28 MyPC.files (the app's own folder MyPC/Data/<id> on a USB drive, seen as "/"), 31 MyPC.gamepad.vibrate (the protocol version above stays 1: older apps and shells keep working)
        multiplayer: multiplayer,
        pad: pad,
        bluetooth: bluetooth,
        sensors: sensors,
        gamepad: gamepad,
        buttons: buttons,
        net: net,
        ai: ai,
        mic: mic,
        stt: stt,
        notify: notify,
        text: text,
        drive: drive,
        usb: usb,
        files: files,
        copy: copy,
        open: openApp,
        music: music,
        video: video,
        // true in the copy My PC saved on a USB drive, opened because the internet does not work (API 23): hide what needs it
        offline: usbCopy,
        // MyPC.back(true): the app has a screen of its own to close, the remote's Back comes to it as 'cancel' (API 17).
        // MyPC.back(false) on the app's first screen: Back opens My PC's menu again (Quit). Standalone: Esc is 'cancel' meanwhile.
        back: function (on) { on = !!on; if (on === ownBack) return; ownBack = on; if (hosted) post('back', { on: on }); },
        // The notification that opened the app ({ link, app, path, title, text, at }) or null; read it in onInit.
        // A notification chosen while the app runs: MyPC.init({ onLaunch(launch) }) (and MyPC.launch is updated)
        launch: null,
        // The app's settings object, set in the installer and read before the app opens. Read it in
        // onInit (or later). Always an object ({} when none). Standalone, test it with ?app_config={"a":1}.
        app_config: {},
        init: init,
        ready: ready,
        progress: function (p) { if (hosted) post('progress', { p: Math.max(0, Math.min(1, +p || 0)) }); },
        fail: function (reason) { if (hosted) post('failed', { reason: String(reason || '') }); else try { console.error('[MyPC] ' + reason); } catch (e) {} },
        // an error the app caught itself, saved by My PC with the device, versions and time (App Store Manager > Errors)
        bug: bug,
        report: function (error, data) { try { console.warn('[MyPC] report: ' + (error && error.stack || error)); } catch (e) {} report(error, data); },
        info: function () { return info; },
        isDown: function (action) { return (down[action] || 0) > 0; },
        save: save,
        load: function (key, def) { return data.hasOwnProperty(key) ? data[key] : def; },
        submitScore: function (score, opts) { opts = opts || {}; if (hosted) post('score', { score: Math.floor(+score || 0), player: opts.player || 1, players: opts.players || 1 }); },
        announce: function (text) { if (hosted) post('announce', { text: String(text) }); },
        // extra pause-menu entries: [{ id: 'restart', label: 'Restart' }]; My PC calls onMenu(id)
        setMenu: function (items) { menuItems = items || []; if (hosted) post('menu', { items: menuItems }); },
        pause: function () { if (hosted) post('pause'); else if (!standalonePaused) togglePause(); },
        exit: function () { if (hosted) post('exit'); else { call('onDestroy'); destroyed = true; } },
        isHosted: function () { return hosted && !!info && !info.standalone; }
    };

    function plainObject(o) { return !!o && typeof o === 'object' && !(o instanceof Array); }

    return pub;
})();

/* Native app feel (same guard as js/core/native.js): no pinch / Ctrl+wheel / Ctrl +/- zoom, no selection or context menu. */
(function () {
    'use strict';
    if (typeof document === 'undefined') return;
    var m = document.querySelector('meta[name="viewport"]');
    if (!m && document.head) { m = document.createElement('meta'); m.name = 'viewport'; document.head.appendChild(m); }
    if (m) m.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    var st = document.documentElement.style;
    st.touchAction = 'pan-x pan-y'; st.overscrollBehavior = 'none'; st.webkitUserSelect = 'none'; st.userSelect = 'none'; st.webkitTouchCallout = 'none';
    function stop(e) { e.preventDefault(); }
    var opt = { passive: false };
    document.addEventListener('wheel', function (e) { if (e.ctrlKey) e.preventDefault(); }, opt);
    document.addEventListener('touchmove', function (e) { if (e.touches && e.touches.length > 1) e.preventDefault(); }, opt);
    ['gesturestart', 'gesturechange', 'gestureend', 'dblclick', 'contextmenu', 'dragstart'].forEach(function (n) { document.addEventListener(n, stop, opt); });
    document.addEventListener('keydown', function (e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '0' || e.key === '_')) e.preventDefault();
    }, opt);
})();
