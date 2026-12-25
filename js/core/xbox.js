/* My PC on an Xbox: Microsoft Edge on the console, at https://pc.geekspro.us (owner request 2026-12-22, build 220).
 *
 *   Xbox.on                     this is an Xbox (its browser says so, or the player did)
 *   Xbox.maybe()                Edge on Windows that does not say what it runs on: an Xbox or a computer (build 222)
 *   Xbox.ask()                  "Is this an Xbox?": yes = remembered on this device and My PC starts again as on an Xbox
 *   Xbox.told() / tell(v)       what the player said: true | false | null; tell() starts My PC again
 *   Xbox.isFull() / can()       full screen now / possible
 *   Xbox.enter(cb) / exit()     cb(true | false); full screen of the page around My PC (js/boot/xbox-frame.js), so it stays on
 *   Xbox.toggle()               the desktop's "Full screen" button: enter or leave, and a card that says what to do if Edge refuses
 *   Xbox.onChange(fn)           full screen went on or off
 *   Xbox.claim(win)             asks Edge to give the controller to this page (not to the mouse pointer)
 *   Xbox.padHint()              the card for a player whose controller still moves Edge's pointer
 *   Xbox.leave()                "Exit": leaves full screen and lets B be the browser's Back for a while
 *
 * How the controller works in Edge on Xbox: at first it moves a mouse pointer (A clicks, B is the browser's Back). Holding the
 * Menu button (three lines) offers "Use game controls", then the page gets the whole controller (Gamepad API). My PC works in
 * both: js/core/input.js reads the pads and never counts one press twice. The Xbox button never reaches a web page, so holding
 * View does what a controller's Home does (js/core/input.js). */
var Xbox = (function () {
    'use strict';
    var nav = window.navigator, hooks = [], armed = false;
    // Edge on an Xbox used to have "Xbox" in its name; the owner's One X no longer does (2026-12-25), and gamepadInputEmulation was gone
    // too: My PC took it for a computer. So the player can say it, on this device only (js/boot/xbox-frame.js reads the same key).
    var TOLD = 'arc_dev_xbox', LOOKED = 'arc_dev_xbox_seen';
    function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
    function put(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
    var named = /\bXbox\b/i.test(nav.userAgent || '') || 'gamepadInputEmulation' in nav;
    var on = window.MYPC_XBOX !== undefined ? !!window.MYPC_XBOX : named || get(TOLD) === '1';
    function told() { var v = get(TOLD); return v === '1' ? true : v === '0' ? false : null; }
    // may(): nothing says it is something else; Control Panel > Gaming can always tell My PC it is an Xbox there
    function may() { return !window.tizen && !window.MyPCNative && /^https?:$/.test(location.protocol) && !/Android|iPhone|iPad|Macintosh|X11|Linux|CrOS|Tizen|Web0S|Firefox/i.test(nav.userAgent || ''); }
    function edge() { return !window.tizen && !window.MyPCNative && /Windows NT/.test(nav.userAgent || '') && /\bEdge?\//.test(nav.userAgent || '') && /^https?:$/.test(location.protocol); }
    function maybe() {
        if (on || window.MYPC_XBOX !== undefined || !edge() || told() === false) return false;
        try { if (window.matchMedia('(display-mode: standalone)').matches) return false; } catch (e) {}      // installed as an app: a computer
        return true;
    }
    function tell(v) {
        put(TOLD, v ? '1' : '0');
        // the page around My PC decides (js/boot/xbox-frame.js): that one starts again
        var w = window; try { if (window.top.MYPC_SHELL) w = window.top; } catch (e) {}
        w.location.reload();
    }
    function ask() {
        App.confirm(I18n.t('xbAskTitle'), I18n.t('xbAskText'), function () { tell(true); },
                    { yes: I18n.t('xbAskYes'), no: I18n.t('xbAskNo'), focusYes: true, onNo: function () { put(TOLD, '0'); toggle(); }, onBack: function () {} });      // (Back: no answer, asked again next time)
    }
    // other places where the console may still give its name: looked at once per browser version, and remembered
    function look() {
        if (!maybe() || get(LOOKED) === nav.userAgent) return;
        put(LOOKED, nav.userAgent);
        function hit(s) { if (/xbox|srakmd/i.test(String(s)) && told() === null) tell(true); }
        try {
            var g = document.createElement('canvas').getContext('webgl'), x = g && g.getExtension('WEBGL_debug_renderer_info');
            if (x) hit(g.getParameter(x.UNMASKED_RENDERER_WEBGL));
            var l = g && g.getExtension('WEBGL_lose_context'); if (l) l.loseContext();
        } catch (e) {}
        try { nav.userAgentData.getHighEntropyValues(['model', 'platform', 'platformVersion', 'formFactors']).then(function (v) { hit(JSON.stringify(v)); }, function () {}); } catch (e) {}
    }

    // the page around My PC when it is ours, else this one
    function doc() { try { if (window.top.document) return window.top.document; } catch (e) {} return document; }
    function shell() { try { return window.top.MyPCShell || null; } catch (e) { return null; } }
    function claim(win) { try { if ('gamepadInputEmulation' in win.navigator) win.navigator.gamepadInputEmulation = 'gamepad'; } catch (e) {} }

    function can() { var d = doc(), e = d.documentElement; return !!(e.requestFullscreen || e.webkitRequestFullscreen) && d.fullscreenEnabled !== false; }
    function isFull() { var d = doc(); return !!(d.fullscreenElement || d.webkitFullscreenElement); }
    function enter(cb) {
        var e = doc().documentElement, f = e.requestFullscreen || e.webkitRequestFullscreen, done = false;
        function end(ok) { if (done) return; done = true; if (ok) disarm(); if (cb) cb(ok); }
        if (isFull()) return end(true);
        if (!f) return end(false);
        try {
            var p = f.call(e, { navigationUI: 'hide' });
            if (p && p.then) p.then(function () { end(true); }, function () { end(false); });
            else setTimeout(function () { end(isFull()); }, 600);
        } catch (x) { end(false); }
    }
    function exit() {
        var d = doc(), f = d.exitFullscreen || d.webkitExitFullscreen;
        if (!f || !isFull()) return;
        try { var p = f.call(d); if (p && p.catch) p.catch(function () {}); } catch (e) {}
    }

    /* Edge can refuse full screen to a controller button read by the page (it wants a click). Then the next real click does it,
     * wherever it is, and the card says how to get one. */
    function onClick(e) {
        if (!e.isTrusted) return;
        var n = e.target;                                           // the button itself does it on its own click
        while (n && n.getAttribute) { if (n.getAttribute('data-app') === 'fullscreen') return; n = n.parentNode; }
        disarm();
        enter();
    }
    function arm() { if (!armed) { armed = true; document.addEventListener('click', onClick, true); } }
    function disarm() {
        if (!armed) return;
        armed = false;
        document.removeEventListener('click', onClick, true);
        if (typeof Notify !== 'undefined') Notify.hide('xbox-full');
    }
    function toggle() {
        if (isFull()) return exit();
        enter(function (ok) {
            if (ok || isFull()) return;
            arm();
            Notify.show({ id: 'xbox-full', kind: 'warn', title: I18n.t('xbFullTitle'), text: I18n.t('xbFullHow'), timeout: 15000, onClick: function () { enter(); } });
        });
    }

    // Edge gives a page its controllers only after "Use game controls" and one press. Not again once a controller worked here.
    var SEEN = 'xbox_pad';
    function padHint() {
        if (!on) return;
        if (leaving()) return exitCard();                          // going back to the first page loaded My PC again
        function known() { try { return sessionStorage.getItem(SEEN) === '1'; } catch (e) { return false; } }
        Input.onDevices(function () {
            if (!Input.padCount()) return;
            try { sessionStorage.setItem(SEEN, '1'); } catch (e) {}
            Notify.hide('xbox-pad');
        });
        setTimeout(function () {
            if (Input.padCount() || known()) return;
            Notify.show({ id: 'xbox-pad', kind: 'info', title: I18n.t('xbPadTitle'), text: I18n.t('xbPadHow'), timeout: 30000 });
        }, 2500);
    }

    // over a game: how to reach My PC's menu, the first few times
    function gameHint() {
        if (!on) return;
        var n = +Store.get('xbox_hint', 0) || 0;
        if (n >= 3) return;
        Store.set('xbox_hint', n + 1);
        Notify.show({ id: 'pad-xbox', kind: 'info', text: I18n.t('xbHoldView'), timeout: 6000 });
    }

    /* With Edge's pointer, B is the browser's Back: it would close My PC in the middle of a game. So this page always keeps one
     * history step of its own; when B takes it, it is put back and My PC gets a Back press like the TV remote's. The step belongs to
     * THIS page (not to the page around it): going back to a step made before a game opened would load that older page again. */
    var guarded = false;
    function guard() {
        var s = shell();
        if (!s || guarded || Date.now() < s.freeUntil) return;
        try { history.pushState({ mypc: 1 }, ''); guarded = true; s.steps++; } catch (e) {}
    }
    function guardStart() {
        var s = shell();
        if (!s) return;
        window.addEventListener('popstate', function () {
            if (!guarded) return;
            guarded = false;
            if (Date.now() < s.freeUntil) return;                  // the player is leaving My PC
            s.steps--;
            guard();
            // the same press seen as the controller's B is one Back, not two
            setTimeout(function () { if (!Input.padPressed('cancel', 600)) Input.systemBack(); }, 120);
        });
        // Chromium skips the history steps a page added before the player ever pressed anything there: wait for the first press
        var wait = setInterval(function () {
            var u = window.top.navigator.userActivation;
            if (u && !u.hasBeenActive || Date.now() < s.freeUntil) return;
            clearInterval(wait);
            guard();
        }, 400);
    }

    function leaving() { var s = shell(); return !!s && Date.now() < s.freeUntil; }
    function exitCard() { Notify.show({ id: 'xbox-exit', kind: 'info', title: I18n.t('xbExitTitle'), text: I18n.t('xbExitHow'), timeout: 12000 }); }
    function leave() {
        exit();
        var s = shell();
        if (s) {
            s.freeUntil = Date.now() + 15000;                      // B leaves My PC for real now
            var n = Math.min(s.steps, history.length - 1);
            s.steps = 0; guarded = false;
            if (n > 0) try { window.top.history.go(-n); } catch (e) {}
        }
        exitCard();
    }

    if (on) {
        claim(window);
        var changed = function () { for (var i = 0; i < hooks.length; i++) try { hooks[i](isFull()); } catch (e) {} };
        var d0 = doc();
        d0.addEventListener('fullscreenchange', changed);
        guardStart();
        // this page goes away with every game: its listener must not stay on the page around it
        window.addEventListener('pagehide', function () { try { d0.removeEventListener('fullscreenchange', changed); } catch (e) {} });
    }

    return { on: on, named: named, may: may, maybe: maybe, ask: ask, told: told, tell: tell, look: look, can: can, isFull: isFull, enter: enter, exit: exit, toggle: toggle, claim: claim, padHint: padHint, gameHint: gameHint, leave: leave,
        onChange: function (fn) { hooks.push(fn); }, _armed: function () { return armed; }, _guarded: function () { return guarded; } };
})();
