/* Launcher entry point and the single input router (the only place that handles Back). */
var App = (function () {
    'use strict';

    var dialogOpen = false, dialogYes = null, dialogNo = null, dialogBack = null, benchCancel = null;

    function $(id) { return document.getElementById(id); }

    /* ---------- screen fit: the UI is laid out at 1920x1080 and scaled to the window ---------- */
    // the size of what is visible now. Phones report the old size for a moment after a rotation, so refit() checks again.
    function viewSize() {
        var v = window.visualViewport, d = document.documentElement;
        var w = (v && v.width) || d.clientWidth || window.innerWidth || 1920, h = (v && v.height) || d.clientHeight || window.innerHeight || 1080;
        return [Math.round(w), Math.round(h)];
    }
    var fitTimers = [];
    function refit() {
        fit();
        for (var i = 0; i < fitTimers.length; i++) clearTimeout(fitTimers[i]);
        fitTimers = [setTimeout(fit, 100), setTimeout(fit, 300), setTimeout(fit, 700)];
    }
    // the phone's keyboard opening (same width, a text field focused, much less height) leaves the screen as it is: no shrinking
    // into the space left above the keyboard; the page keeps its full height (a WebView resizes the window for the keyboard)
    var full = null;
    function keyboardUp(w, h) {
        var a = document.activeElement, t = a && (a.tagName === 'TEXTAREA' || a.isContentEditable || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|submit|reset|file|color|image|hidden)$/i.test(a.type || '')));
        return !!(t && full && Math.abs(w - full[0]) < 2 && h < full[1] - 80);
    }
    function fit() {
        var vs = viewSize(), w = vs[0], h = vs[1], de = document.documentElement;
        if (keyboardUp(w, h)) { de.style.height = document.body.style.height = full[1] + 'px'; return; }
        if (de.style.height) de.style.height = document.body.style.height = '';
        full = [w, h];
        if (window.scrollX || window.scrollY) window.scrollTo(0, 0);         // a rotation can leave the page scrolled
        // a tall window (a phone held upright, js/core/rotation.js) gets a tall screen that fills it: 1080 wide and as tall
        // as the window (CSS --sw / --sh, html.tall); the TV and wide windows keep 1920x1080
        var tall = !window.tizen && h > w * 1.1, sw = tall ? 1080 : 1920, sh = tall ? Math.round(1080 * h / w) : 1080;
        var s = Math.min(w / sw, h / sh), st = $('stage');
        var tr = Math.abs(s - 1) < 0.01 ? '' : 'scale(' + s + ')';
        st.style.webkitTransform = tr;
        st.style.transform = tr;
        if (tall !== de.classList.contains('tall') || (tall && screenH !== sh)) {
            screenW = sw; screenH = sh;
            de.classList.toggle('tall', tall);
            if (tall) { de.style.setProperty('--sw', sw + 'px'); de.style.setProperty('--sh', sh + 'px'); }
            else { de.style.removeProperty('--sw'); de.style.removeProperty('--sh'); }
            try { window.dispatchEvent(new Event('mypc-screen')); } catch (e) {}
        }
        // a phone shows the 1920x1080 screen at about a third of its size: bigger taskbar and desktop icons (css .compact)
        // (not on an Xbox: a big screen, whatever size Edge says the page has)
        de.classList.toggle('compact', !window.tizen && !Xbox.on && s < 0.6);
        st.style.left = Math.max(0, (w - sw * s) / 2) + 'px';
        st.style.top = Math.max(0, (h - sh * s) / 2) + 'px';
    }
    // the size My PC's screen is laid out at: 1920x1080, or 1080 x taller on a phone held upright
    var screenW = 1920, screenH = 1080;
    function screenSize() { return { w: screenW, h: screenH, tall: screenW < screenH }; }

    /* ---------- dialogs & toasts ---------- */
    // opts (optional): { yes: 'Allow', no: "Don't allow", onNo: fn, onBack: fn } (onNo also runs on Back, unless there is an onBack: build 222)
    // a second question while one is open waits for it (it used to replace it: the first one's answer never came, e.g. an app
    // asking for the microphone while the notifications question opened stayed paused for good)
    var waitingDialogs = [];
    function confirm(title, text, onYes, opts) {
        if (dialogOpen) { waitingDialogs.push([title, text, onYes, opts]); return; }
        opts = opts || {};
        $('dialog-title').textContent = title;
        $('dialog-text').textContent = text;
        $('dialog-yes').textContent = opts.yes || I18n.t('yes');
        $('dialog-no').textContent = opts.no || I18n.t('no');
        dialogYes = onYes;
        dialogNo = opts.onNo || null; dialogBack = opts.onBack || null;
        dialogOpen = true;
        $('dialog-backdrop').hidden = false;
        Focus.push($('dialog'), opts.focusYes ? $('dialog-yes') : $('dialog-no'));
    }
    function closeDialog() {
        dialogOpen = false;
        dialogNo = dialogBack = null;
        $('dialog-backdrop').hidden = true;
        Focus.pop();
        if (waitingDialogs.length) setTimeout(function () { if (!dialogOpen && waitingDialogs.length) confirm.apply(null, waitingDialogs.shift()); }, 0);
    }
    function dialogRefused(back) { var cb = back === true && dialogBack || dialogNo; closeDialog(); if (cb) cb(); }

    // every notice uses the one toast look (js/launcher/notify.js); opts: { kind, title, id, timeout, image, onClick }
    function toast(text, opts) {
        var o = {}, k;
        if (opts) for (k in opts) if (Object.prototype.hasOwnProperty.call(opts, k)) o[k] = opts[k];
        o.text = text;
        return Notify.show(o);
    }

    /* ---------- network status notice ----------
     * Uses the browser online/offline events and, on the TV, webapis.network (privilege
     * network.public). The app keeps working offline; this only informs the user. */
    var netDown = false;
    function showNet(ok) {
        Notify.show({ id: 'net', kind: ok ? 'ok' : 'err', text: I18n.t(ok ? 'netOn' : 'netOff'), timeout: ok ? 3000 : 7000 });
    }
    function netChange(online) {
        if (online === !netDown) return;
        netDown = !online;
        showNet(online);
    }
    function watchNetwork() {
        // network modes (owner request 2026-11-13, js/core/netmode.js): offline / home network only / online on the Wi-Fi icon,
        // one card when the mode changes (none at start while online)
        if (window.NetMode) {
            NetMode.onChange(function (cur, old) {
                if (old === cur || (old.mode === cur.mode && cur.mode !== 'local')) return;
                if (!old.at && cur.mode === 'online') return;
                if (window.Desktop && Desktop.netCard) Desktop.netCard();
            });
            NetMode.start();
            return;
        }
        window.addEventListener('offline', function () { netChange(false); });
        window.addEventListener('online', function () { netChange(true); });
        try {
            var NS = webapis.network.NetworkState;
            webapis.network.addNetworkStateChangeListener(function (v) {
                if (v === NS.GATEWAY_DISCONNECTED || v === NS.LAN_CABLE_DETACHED || v === NS.WIFI_MODULE_STATE_DETACHED) netChange(false);
                else if (v === NS.GATEWAY_CONNECTED) netChange(true);
            });
        } catch (e) {}
        if (navigator.onLine === false) netChange(false);
    }

    function exitApp() {
        try { tizen.application.getCurrentApplication().exit(); return; } catch (e) {}
        try { if (window.MyPCNative && window.MyPCNative.exit) { window.MyPCNative.exit(); return; } } catch (e1) {}   // the Android app
        if (Xbox.on) return Xbox.leave();                 // a page cannot close Edge there: out of full screen, and how to leave
        try { window.close(); } catch (e2) {}
    }

    function updateIndicator() { if (window.Desktop) Desktop.updateTray(); }

    /* ---------- router ---------- */
    function route(action, pressed, repeat, dev) {
        // someone uses My PC (a controller or the phone too, which send no keydown): no quiet restart for an update now
        if (pressed && typeof Updater !== 'undefined' && Updater.used) Updater.used();
        if (Welcome.open()) { Welcome.action(action, pressed); return; }
        if (action === 'padConnected') {
            // the controller's brand and model (js/core/pad-info.js) as the card's title
            var pl = Input.pads(), lp = pl[pl.length - 1], nm = lp ? (lp.brand && (lp.model || '').toLowerCase().indexOf(lp.brand.toLowerCase()) !== 0 ? lp.brand + ' ' + lp.model : lp.model || lp.name) : '';
            toast(I18n.t('padOn'), { id: 'pad', kind: 'ok', title: nm || undefined });
            return;
        }

        if (dialogOpen) {
            if (!pressed) return;
            if (action === 'left' || action === 'right') Focus.move(action);
            else if (action === 'confirm' && !repeat) Focus.current() && Focus.current().click();
            else if ((action === 'back' || action === 'cancel') && !repeat) dialogRefused(true);
            return;
        }

        // Tab / Shift+Tab walk through the buttons of the current screen (a game that runs does not get them)
        if ((action === 'tab' || action === 'tabBack') && !(GameHost.active() && GameHost.state() === 'running')) {
            if (pressed) Focus.step(action === 'tab' ? 1 : -1);
            return;
        }

        // Google Drive sign-in / "add files" (js/launcher/drive-ui.js), over an app or the desktop
        if (DriveUI.screenOpen()) { DriveUI.action(action, pressed, repeat); return; }

        // multiplayer screens (host / join / waiting / "wants to join") sit over the running game
        if (Multiplayer.screenOpen()) { Multiplayer.action(action, pressed, repeat); return; }

        // My PC's on-screen keyboard opened for the app (MyPC.text.keyboard, API 17) sits over it
        if (GameHost.active() && Keyboard.isOpen()) { if (pressed) Keyboard.action(action, repeat); return; }
        // MyPC.open: MyPhotos / MyVideos / MyMusic over the paused app (js/launcher/app-open.js) get the keys; Back closes it, the app goes on
        if (GameHost.active() && AppOpen.isOpen() && Win.isOpen()) {
            if (!pressed) { Win.release(action); return; }
            if (mediaKey(action, repeat)) return;
            return Win.action(action, repeat, dev);
        }
        // the key that closed it is let go over the app: not a press the app never saw
        if (GameHost.active() && !pressed && AppOpen.justClosed()) return;
        if (GameHost.active()) return GameHost.onAction(action, pressed, repeat, dev);

        if (action === 'padLost') { toast(I18n.t('padOff').split('.')[0], { id: 'pad', kind: 'err' }); return; }
        // the Music audio visualizer (js/launcher/music-saver.js): CH + / CH − change its style, any other key brings My PC back
        if (typeof MusicSaver !== 'undefined' && MusicSaver.input(pressed, action)) return;
        if (!pressed) {
            // OK let go on the desktop: opens the shortcut (held long, it showed the shortcut menu instead)
            if (action === 'confirm' && !Keyboard.isOpen() && !ProfilesUI.screenOpen() && !Win.isOpen()) Desktop.action(action, repeat, false);
            else if (Win.isOpen() && !Keyboard.isOpen() && !ProfilesUI.screenOpen()) Win.release(action);
            return;
        }
        // the remote's media keys play the music anywhere on the desktop and in the apps (js/core/music.js)
        if (mediaKey(action, repeat)) return;

        // top to bottom: keyboard over everything, profiles overlay, the open app, the desktop
        if (Keyboard.isOpen()) return Keyboard.action(action, repeat);
        if (ProfilesUI.screenOpen()) return ProfilesUI.screenAction(action, repeat);
        if (Win.isOpen()) return Win.action(action, repeat, dev);
        Desktop.action(action, repeat);
    }

    // Play / Pause (and P), ⏭ ⏮ ⏩ ⏪ ⏹: the Music player, once it has songs. The Memo app keeps Play / Pause for its memos.
    function mediaKey(action, repeat) {
        if (typeof Music === 'undefined' || !Music.has() || Keyboard.isOpen()) return false;
        if (Win.current() === 'videos') return false;           // MyVideos plays / pauses / seeks its own video
        if (action === 'pause') {
            if (Win.current() === 'memo') return false;
            if (!repeat) { Music.toggle(); toast(Music.state().playing ? '▶  ' + Music.state().title : '❚❚  ' + I18n.t('wgPause'), { id: 'music', kind: 'info', timeout: 2500 }); }
            return true;
        }
        if (action === 'mediaNext' || action === 'mediaPrev') {
            if (!repeat) { if (action === 'mediaNext') Music.next(); else Music.prev(); toast('♪  ' + Music.state().title, { id: 'music', kind: 'info', timeout: 2500 }); }
            return true;
        }
        if (action === 'mediaFf' || action === 'mediaRew') { Music.seekBy(action === 'mediaFf' ? 15 : -15); return true; }
        if (action === 'mediaStop') { if (!repeat) Music.stop(); return true; }
        return false;
    }

    /* ---------- game list from the active app manifest ---------- */
    // only: load just this game's manifest (game page)
    function loadGames(done, only) {
        var active = AppBoot.manifest(), local = AppBoot.localManifest();
        var base = AppBoot.base(), localBase = AppBoot.localBase();
        var remote = AppBoot.source() === 'remote';
        var ids = only ? active.games.filter(function (g) { return g === only; }) : active.games, out = [], pending = ids.length;
        if (!pending) return done(out);
        // a page change inside this start (a game opens or quits): the list read at start, no request per game (2 per game
        // on the hosted copy) while the player waits. A real start reads them again.
        var KEY = 'arc_games_' + AppBoot.source() + '_' + AppBoot.build(), kept = null;
        if (only || param('from')) { try { kept = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {} }
        if (kept && kept.length) {
            var pick = kept.filter(function (g) { return !only || g.id === only; });
            if (pick.length || !only) return done(pick);
        }
        if (!only) { var save = done; done = function (list) { try { sessionStorage.setItem(KEY, JSON.stringify(list)); } catch (e) {} save(list); }; }

        function inLocal(id) { for (var i = 0; i < local.games.length; i++) if (local.games[i] === id) return true; return false; }
        function fetchManifest(b, id, cb) {
            AppBoot.get(b + 'games/' + id + '/game-manifest.json?b=' + AppBoot.build(), remote && b === base ? 10000 : 0, function (err, text) {
                var m = null;
                try { m = JSON.parse(text); } catch (e) {}
                cb(err || !m || m.id !== id ? null : m);
            });
        }
        function finish() {
            if (--pending) return;
            // keep the manifest order
            var sorted = [];
            for (var i = 0; i < ids.length; i++) for (var j = 0; j < out.length; j++) if (out[j].id === ids[i]) sorted.push(out[j]);
            done(sorted);
        }
        ids.forEach(function (id) {
            var hasLocal = inLocal(id);
            fetchManifest(base, id, function (m) {
                var entry = { id: id, manifest: m, base: base, bundledBase: hasLocal ? (remote ? localBase : '') : null };
                if (m && m.minShell && m.minShell > AppBoot.SHELL) m = null;
                if (!remote || !hasLocal) {
                    if (m) out.push(entry);
                    return finish();
                }
                // Keep the bundled manifest so a broken hosted game can fall back to it.
                fetchManifest(localBase, id, function (lm) {
                    entry.bundledManifest = lm;
                    if (!m && lm) { entry.manifest = lm; entry.base = localBase; }
                    if (entry.manifest) out.push(entry);
                    finish();
                });
            });
        });
    }

    /* ---------- two pages: the desktop and the game are never in memory together ----------
     * Opening a game loads index.html?play=<id>: the browser throws the whole desktop page away
     * (DOM, images, timers, JS heap) and this page starts only that game. Quitting loads
     * index.html?from=<id>: a fresh desktop, focused on the game's icon. Same packaged index.html
     * and boot loader, so it needs no new TV package.
     * Why not one page with the game in a frame over the desktop (reviewed 2026-11-09, owner's question): it would open and
     * quit faster, but the desktop (pictures, live background canvas, widgets, the whole session's memory) would stay in the
     * TV's small memory under every game, and a same-origin built-in game left referenced by the desktop would keep its whole
     * window alive. A page change frees all of it for sure. What made a switch slow is cut instead: the loader reuses the
     * copy it picked at start (package 1.6.2, js/boot/loader.js), and the desktop does not read the store / settings again
     * at every Quit (syncDue below). */
    function param(name) {
        var m = new RegExp('[?&]' + name + '=([^&#]*)').exec(location.search);
        try { return m ? decodeURIComponent(m[1]) : null; } catch (e) { return null; }      // a cut link ("%2") must not stop My PC
    }
    // absolute URL of this page (relative URLs would follow the hosted copy's <base href>)
    function page(query) { return location.href.split(/[?#]/)[0] + query; }
    function goHome(id) {
        Playtime.stop();
        var go = function () { location.replace(page(id ? '?from=' + encodeURIComponent(id) : '')); };
        // a player account: the game's progress goes up before the page changes (owner request 2026-12-08: "upload on game exit"),
        // at most 6 s; offline or slow, the desktop uploads it later (Accounts.start)
        var pid = Profiles.current().id, card = 0;
        if (!Accounts.signedIn(pid)) return go();
        card = setTimeout(function () { Notify.show({ id: 'acct-up', kind: 'info', silent: true, title: I18n.t('syncUpTitle'), text: I18n.t('syncUpText'), timeout: 0 }); }, 700);
        Accounts.flush(pid, 6000, function () { clearTimeout(card); go(); });
    }

    function play(g) {
        if (benchCancel) { benchCancel(); benchCancel = null; }
        Desktop.hide();
        Desktop.releaseImages();
        location.replace(page('?play=' + encodeURIComponent(g.id)));
    }

    // game page: no desktop at all, only the game layer
    function startGame(id) {
        // a My PC account: the online copy first (owner report 2026-12-07: "it used my PC's progress instead of the newest"). The
        // desktop read it when it started, but that can be hours ago (a PC's browser tab left open) or it did not answer in time.
        // The game reads its saves when it opens, so they must be the newest ones; offline or slow (6 s): what this device has.
        var pid = Profiles.current().id;
        if (Accounts.signedIn(pid)) return Accounts.pull(pid, 6000, function () { startGameNow(id); });
        startGameNow(id);
    }
    /* Newer online progress of the game that runs here (owner request 2026-12-09, build 217): found after it opened (the pull above
     * timed out, or My PC's menu uploaded and read the account). It is never put under the running game; a card offers to restart
     * the game with it (this device's version is kept in Earlier copies, js/core/accounts.js useOnline). */
    var playing = '';
    Accounts.onIncoming(function (pid, games) {
        if (!playing || pid !== Profiles.current().id || games.indexOf(playing) < 0) return;
        var gid = playing;
        Accounts.hold(gid, true);                      // neither copy goes anywhere until the player chooses (or quits)
        function load() {
            Notify.hide('acct-game-newer');
            Accounts.useOnline(pid, gid, function (ok) {
                if (!ok) { GameHost.offerNewer(load); return Notify.show({ id: 'acct-game-newer', kind: 'err', title: I18n.t('syncGameNewerTitle'), text: I18n.t('syncGameNewerFail') }); }
                location.replace(page('?play=' + encodeURIComponent(gid)));
            });
        }
        // the remote: My PC's menu gets "Load the newer progress"; touch / mouse: the card itself
        GameHost.offerNewer(load);
        Notify.show({ id: 'acct-game-newer', kind: 'warn', timeout: 15000, title: I18n.t('syncGameNewerTitle'), text: I18n.t('syncGameNewerText'), onClick: load });
    });
    function startGameNow(id) {
        $('desktop').hidden = true;
        if (window.Themes) Themes.apply();             // the game page builds no desktop: the profile's theme for the loading screen, My PC's menu, cards
        var go = function (g) {
            AppBoot.ready();
            if (!g) return goHome(id);                 // uninstalled or unknown: back to the desktop
            Store.set('last_game', g.id);
            Accounts.seen(Profiles.current().id, g.id);     // its badge "new progress from another device" goes: it is played here now
            Input.releasePlayKeys();                   // Play / Pause goes to the TV while a game runs (its Game Bar); an app asking for media keys takes it back
            playing = g.id;
            GameHost.launch(g, goHome);
            // back to this page after a while (a PC's tab left open, the TV on another source): was the game played elsewhere meanwhile?
            var hiddenAt = 0;
            document.addEventListener('visibilitychange', function () {
                if (document.hidden) { hiddenAt = Date.now(); return; }
                if (hiddenAt && Date.now() - hiddenAt > 60000 && Accounts.signedIn(Profiles.current().id)) Accounts.peek(Profiles.current().id, 8000);
                hiddenAt = 0;
            });
            Playtime.start(g.id, I18n.pick(g.manifest.title));     // the Playtime widget
            Widgets.background();                      // only the widgets that run in the background (Control Panel > Widgets)
            Push.start();                              // notifications also arrive during a game (small cards, no focus taken)
            CalRemind.start();                         // the profile's calendar reminders, also over a game
            GameMode.init();                           // the TV's Game Mode stream, from the start (js/core/game-mode.js)
            CopyJobs.init();                           // copies Google Drive <-> USB go on here too (js/core/copy-jobs.js)
            AppUsb.init({ game: true });               // apps saved on a USB drive for when the internet fails (js/core/app-usb.js), slower here
            Music.init({ resume: true, lite: true });  // the music goes on under the game (the game menu can pause it)
        };
        if (id.indexOf('app-') === 0) {
            // an installed app: from the saved Firebase list (no network needed)
            var list = Cloud.apps(), a = null;
            for (var i = 0; i < list.length; i++) if ('app-' + list[i].id === id) a = list[i];
            if (!a) return go(null);
            Cloud.count(a.id, 'opens');                // "popular" in the App Store
            var g = Desktop.fromCloud(a);
            // Before the app opens (behind its loading screen): read its document again so the config
            // is current. Offline or slow (2.5 s), the saved copy is used. Uninstalled: back to the desktop.
            g.remote.prepare = function (done) {
                // at the same time: the app's own mypc-app.json (its version and "run"), so a new version on its site is seen without the
                // Manager's Update (js/core/app-live.js); offline it simply does not answer
                var live = null, store = null, left = 2;
                AppLive.check(a, function (v) { live = v; if (--left === 0) both(); });
                Cloud.fetchApp(a.id, function (err, fresh) { store = { err: err, fresh: fresh }; if (--left === 0) both(); });
                // Opens from (owner 2026-11-28): the copy installed on the USB drive (MyPC/Apps) by default, online when the app's
                // mypc-app.json says "run": "online"; each person can change it in My PC's menu > App settings (key `run`)
                var mode = 'usb';                                                // decided once its mypc-app.json answered (both())
                function openNow(ver) {
                    var seen = AppLive.seen(a.id, ver);
                    if (!g.remote.prev) g.remote.prev = seen;                     // the start screen says "Updated from ..."
                    g.remote.bytes = AppUsb.size ? AppUsb.size(a.id) : 0;
                    g.remote.version = ver;
                }
                // the installed copy on the USB drive; none (removed meanwhile) = online
                function openInstalled(v, later) {
                    AppUsb.find(a.id, function (copy) {
                        if (copy && (!v || copy.v === v)) { copy.chosen = true; g.remote.usb = copy; g.remote.version = copy.v; g.remote.later = later || ''; g.remote.bytes = copy.bytes || 0; AppLive.seen(a.id, copy.v); }
                        else openNow(later || g.remote.version);
                        done(true);
                    });
                }
                // Install / Update: the progress bar while the version is installed on the USB drive, "Installed", then it opens
                // (from the drive, or online in online mode). No USB drive: it simply opens online.
                function install(info, inst) {
                    var label = I18n.t('auInstalling').replace('%v', info.version);
                    if (inst) g.remote.prev = inst.v;
                    g.remote.version = info.version;
                    GameHost.loadingInfo();
                    GameHost.loadingStatus(label, 0);
                    // a "zip": true app shows each step (fast update: check, copy, patch, unpack, verify...; GUIDE section 28)
                    var lastSt = null;
                    AppUsb.install(info, function (p, st) {
                        var v = st && AppUsb.stepsView ? AppUsb.stepsView(st) : null;
                        if (!v) return GameHost.loadingStatus(label + '  ' + Math.round(p * 100) + '%', p);
                        lastSt = st;
                        if (GameHost.loadingSteps) GameHost.loadingSteps(v.list);
                        GameHost.loadingStatus(v.now + '  ' + Math.round(p * 100) + '%', p);
                    }, function (e) {
                        if (e && e.code === 'nousb') { if (GameHost.loadingSteps) GameHost.loadingSteps(null); openNow(info.version); return done(true); }
                        if (!e && lastSt && GameHost.loadingSteps) GameHost.loadingSteps(AppUsb.stepsView((AppUsb.lastSteps && AppUsb.lastSteps(info.id)) || lastSt, true).list);
                        GameHost.loadingStatus(e ? I18n.t('auInstallFail') : I18n.t('auInstalled').replace('%v', info.version), 1, !e);
                        setTimeout(function () {
                            if (!e && mode === 'usb') return openInstalled(info.version);
                            openNow(info.version); done(true);
                        }, e ? 1500 : 1300);
                    });
                }
                function both() {
                    var err = store.err, fresh = store.fresh, ok = !err && fresh;
                    if (err === 'notfound') return done(false);
                    mode = g.remote.run = GameHost.runMode(g.id);
                    if (!ok && !live) {
                        // nothing answers: the copy saved on a USB drive, ONLY if the app's own site does not answer now either
                        return AppUsb.pick({ id: a.id, entry: g.remote.entry }, function (copy) { if (copy && mode === 'usb') copy.chosen = true; g.remote.usb = copy; done(true); });
                    }
                    if (ok) { g.remote.entry = fresh.entry; g.remote.config = fresh.config; g.remote.touch = fresh.touch; }
                    var ver = AppLive.newer(live, ok ? fresh.version || '' : g.remote.version || '');
                    var info = { id: a.id, name: (ok && fresh.name) || a.name, url: (ok && fresh.url) || a.url, entry: g.remote.entry, version: ver };
                    var inst = AppUsb.installed ? AppUsb.installed(a.id) : null;
                    // installed and a newer version is out: like a PC, "Update available" (owner 2026-11-28)
                    if (inst && ver && inst.v !== ver && AppLive.newer(ver, inst.v) === ver) {
                        if (AppLive.updMode() === 'auto') return install(info, inst);
                        var nm = I18n.pick ? I18n.pick(g.manifest.title) : a.name;
                        if (GameHost.loadingWait) GameHost.loadingWait();
                        return confirm(I18n.t('auUpdTitle'), I18n.t('auUpdText').replace('%s', nm).replace('%v', ver).replace('%o', inst.v),
                            function () { install(info, inst); }, { yes: I18n.t('auUpdNow'), no: I18n.t('auUpdLater'), focusYes: true, onNo: function () { openInstalled(inst.v, ver); } });
                    }
                    if (mode === 'usb') {
                        if (inst && AppUsb.failed && AppUsb.failed(a.id, inst.v)) mode = g.remote.run = 'online';   // that copy did not start here: online
                        else if (inst) return openInstalled(inst.v);                   // the installed version, nothing downloaded
                        else if (AppUsb.supported() && AppUsb.on()) return install(info, null);   // the first time: installed, then it opens
                    }
                    openNow(ver);
                    // online: the online version opens, and a plugged USB drive gets (or updates) its copy (js/core/app-usb.js)
                    AppUsb.want(info);
                    done(true);
                }
            };
            return go(g);
        }
        loadGames(function (games) { go(games[0] || null); }, id);
    }

    function profileChanged() { Desktop.profileChanged(); Win.refresh(); }

    function start() {
        fit();
        window.addEventListener('resize', refit);
        window.addEventListener('orientationchange', refit);
        if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
        if (screen.orientation && screen.orientation.addEventListener) screen.orientation.addEventListener('change', refit);
        I18n.apply();
        A11y.init();
        if (Perf.profile().tier !== 'low') document.documentElement.className += ' hi';
        Input.init();
        Input.setHandler(route);
        // MyPC.buttons (API 19): an app that maps the remote's buttons itself gets them by name, unless one of My PC's screens is over it
        Input.setRawHook(function (n, down, repeat) {
            if (!GameHost.active() || dialogOpen || Welcome.open() || DriveUI.screenOpen() || Multiplayer.screenOpen() || Keyboard.isOpen()) return false;
            return GameHost.rawButton(n, down, repeat);
        });
        Shortcuts.init();                       // this profile's remote shortcuts (Control Panel > Shortcuts)
        Input.onDevice(updateIndicator);
        updateIndicator();
        showVersion();
        GameHost.init();
        Multiplayer.init();
        Controllers.start();
        Win.init();
        watchNetwork();
        $('dialog-yes').onclick = function () { var cb = dialogYes; closeDialog(); if (cb) cb(); };
        $('dialog-no').onclick = dialogRefused;

        // Multitasking: My PC goes to the background (TV: another app or source; PC: window minimized or another window
        // focused; phone: another app) -> the game pauses (and its audio) under My PC's menu, Resume brings it back.
        // Apps with "allow_background_running": true keep running, no menu (GameHost.background).
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) {
                Input.releaseAll();
                GameHost.background();
            }
        });
        // a blur also fires when the focus only moves into the game's own frame (a click on a PC): then the page still has it
        var blurTimer = 0;
        window.addEventListener('blur', function () {
            clearTimeout(blurTimer);
            blurTimer = setTimeout(function () {
                if (document.hasFocus && document.hasFocus()) return;
                Input.releaseAll();
                GameHost.background();
            }, 150);
        });
        window.addEventListener('focus', function () { clearTimeout(blurTimer); });

        var playId = param('play');
        if (playId) return startGame(playId);

        // My PC was reinstalled or the TV was reset: bring back this TV's profiles, settings, apps and records
        if (Store.fresh()) {
            return Backup.restore(function (restored) {
                if (restored) return location.replace(page('?restored=1'));
                desktop();
            });
        }
        // a profile that is a My PC account: bring its progress from the other TV or phone first (not when a game closes)
        var cur = Profiles.current().id;
        if (!param('from') && !param('synced') && Accounts.signedIn(cur)) {
            return Accounts.pull(cur, 4000, function (changed) {
                if (changed) return location.replace(page('?synced=1'));
                desktop();
            });
        }
        desktop();
    }

    // Back from a game (?from=) the desktop page starts again: the store catalog, the AI services and the settings of every
    // My PC were read minutes ago. Read them again only every 30 min (and always at a real start): 3 Firestore reads and the
    // network less at every Quit (owner: quick and light app switches).
    var SYNC_EVERY = 30 * 60 * 1000;
    function syncDue(name) {
        var k = 'arc_sync_' + name, now = Date.now(), at = 0;
        try { at = +sessionStorage.getItem(k) || 0; } catch (e) {}
        if (param('from') && at && now - at < SYNC_EVERY && now >= at) return false;
        try { sessionStorage.setItem(k, String(now)); } catch (e) {}
        return true;
    }

    function desktop() {
        // the profile's music: back from a game, it plays on where it was (Music app > Settings)
        Music.init({ resume: !!param('from') });
        if (typeof MusicSaver !== 'undefined') MusicSaver.init();
        loadGames(function (games) {
            Desktop.init(games, play);
            ProfilesUI.init(profileChanged);
            Desktop.show();
            // apps installed from the computer: shown from the cache now, updated when Firebase answers
            if (syncDue('apps')) Cloud.refresh(function (err, list, changed) {
                if (!err) {
                    AppUsb.refresh(AppLive.withLive(list));
                    // new versions on the apps' own sites (no Manager Update needed): the USB copies follow them
                    AppLive.refresh(list, function (x) { return AppUsb.has ? AppUsb.has(x.id) : true; }, function (changed) { if (changed) AppUsb.refresh(AppLive.withLive(list)); });
                }
                if (err || !changed) return;
                var keep = Focus.current();
                Desktop.setInstalled(list);
                if (!document.getElementById('desktop').hidden) Focus.focus(keep && document.body.contains(keep) ? keep : document.querySelector('#desk-icons [data-focus]'));
            });
            // installed or uninstalled in the App Store
            Cloud.onChange(function () { Desktop.setInstalled(Cloud.apps()); });
            I18n.apply();
            AppBoot.ready();
            try { localStorage.setItem('boot_lang', I18n.lang()); } catch (eL) {}   // the start screen's language next time (js/boot/loader.js)
            Welcome.afterBoot();
            Xbox.look();                               // does this console give its name somewhere else? (build 222)
            Xbox.padHint();                            // an Xbox whose controller still moves Edge's pointer (js/core/xbox.js)
            Updater.background();                      // built-in copy because the server was slow at start: fetch the update now
            if (typeof BootCache !== 'undefined') BootCache.auto();   // keep this build on the TV / USB drive for weak-network starts
            Updater.watch();                           // a new build published while My PC stays open: downloaded, starts when idle
            // a profile that asks for its password (Settings > Accounts), or "Use on phone" (?signin=<username>)
            var signin = param('signin');
            if (!ProfilesUI.gate() && signin && Accounts.validName(Accounts.clean(signin))) {
                try { history.replaceState(null, '', page('')); } catch (e0) {}
                setTimeout(function () { ProfilesUI.signIn(Accounts.clean(signin)); }, 300);
            }
            // a TV's pairing QR code was scanned with the phone camera: straight to the Game controller, connecting
            var pair = param('pair');
            if (pair && /^[a-z0-9]{6,16}$/i.test(pair)) {
                try { history.replaceState(null, '', page('')); } catch (e) {}
                setTimeout(function () { Win.open('gamepad', { pair: pair.toLowerCase() }); }, 300);
            } else if (param('ctrl') === '1') {                   // the Android controller app (android-controller/) opens on it
                setTimeout(function () { Win.open('gamepad'); }, 300);
            }
            ShareRx.resume();                                    // Receiver was on before a game / app page in this session
            // a share from Android's share menu (the My PC app): its Send to TV screen
            // a TV's Receiver QR code (or link) opened on a phone: Send to TV adds that TV for sending over the internet
            var sendto = param('sendto');
            if (sendto && /^[2-9A-HJ-NP-Z]{10}$/i.test(sendto)) {
                try { history.replaceState(null, '', page('')); } catch (e3) {}
                setTimeout(function () { Win.open('sendtv', { add: sendto }); }, 300);
            } else if (window.ShareOut && (param('share') === '1' || ShareOut.pending())) {
                try { history.replaceState(null, '', page('')); } catch (e2) {}
                setTimeout(function () { Win.open('sendtv'); }, 300);
            }
            if (!ProfilesUI.screenOpen()) Shortcuts.resume();   // a shortcut pressed in a game
            Backup.start();
            Accounts.start();
            Push.start();                                        // push notifications of a signed-in player account (js/launcher/push.js)
            CalRemind.start();                                   // the profile's calendar reminders (js/launcher/cal-remind.js)
            GameMode.init();                                     // the TV's Game Mode stream, from the start (js/core/game-mode.js)
            CopyJobs.init();                                     // copies Google Drive <-> USB started earlier go on (js/core/copy-jobs.js)
            AppUsb.init();                                       // installed apps saved on a USB drive: newer versions saved (js/core/app-usb.js)
            AppUsb.refresh(AppLive.withLive(Cloud.apps()));
            World.flush();
            if (syncDue('ai')) Bridges.syncAi();                 // the AI services set in the App Store Manager
            GDrive.syncSoon();                                   // the Google client of every My PC (settings/google), twice a day at most
            if (syncDue('global')) GlobalSettings.sync(function (e, changed) { if (changed) Desktop.paintWallpaper(); });   // its Settings (backgrounds, events)
            // One-time device benchmark while the menu is idle.
            setTimeout(function () {
                if (!GameHost.active()) benchCancel = Perf.benchmark(function () { benchCancel = null; });
            }, 1500);
        });
    }

    // Version on the home screen, so it is easy to see that an online update arrived
    // (the hosted copy is picked up on the next start, no new package needed).
    function showVersion() {
        $('app-version').textContent = 'v' + AppBoot.version() + ' (' + I18n.t('build') + ' ' + AppBoot.build() + ')';
    }

    // after a language change: everything that is not data-i18n driven
    function refresh() { Desktop.render(); ProfilesUI.renderButton(); showVersion(); Desktop.tick(); }

    return { start: start, confirm: confirm, toast: toast, refresh: refresh, exitApp: exitApp, screenSize: screenSize, dialogOpen: function () { return dialogOpen; } };
})();

App.start();
