/* Touch controls for every app and game: when My PC runs on a touch device (a phone or tablet app, or a touch browser),
 * the SHELL draws a customizable virtual pad above the app and feeds the same input path as the remote and gamepads
 * (Input.touch -> actions, device 'touch'). Apps and games need no touch code. The pad is the virtual-pad library
 * (js/core/virtual-pad.js, source: sdk/pad/virtual-pad.js). Never drawn on a TV, and not while a gamepad is the active input.
 * Owner rule: unless the app asks for other buttons, it is THE SAME pad as the phone controller (js/core/pad-spec.js: A B X Y,
 * L R, + and Home shown, the gear adds ZL ZR − Capture L3 R3, same sizes, Stick / D-pad, one saved layout shared with the
 * Game controller app); each button gives what the same button of a real pad gives (Input.touch('btn<N>')).
 *   Manifest / mypc-app.json:  "touch": false | { "buttons": [{ "label": "A", "action": "ok" }], "catalog": [...], "scale": { "stick": 1, "btn": 1 } }
 *   (false = the app has its own touch UI; labels are 3 characters at most; actions ok b run cancel menu, `place` right / bottom / top / left for the Nintendo diamond; 8 entries at most)
 *   MyPC.init({ pad: false | { ... } }) says the same from the app (it wins over the manifest; true = no preference);
 *   MyPC.pad.init({ force: true, buttons, onAction | send }) inside the app: the app wants a pad of its own (e.g. a phone that is
 *   only a controller). The shell draws THAT one instead (any action names, shown on any device while the app runs) and sends the
 *   presses back to the app (relay), so it has the right size, sits above the app and hides under My PC's menus too.
 * Hidden while My PC's own screens are open (pause menu, multiplayer): it is only shown while the app runs.
 *   TouchPad.begin(id, manifestTouch) / .end()          an app starts / ends
 *   TouchPad.app(padOption) / .own(bool)                from the app (hello, 'pad' message)
 *   TouchPad.state(s)                                   game-host state: shown only while 'running' (or while its settings are open)
 *   TouchPad.available() / .settings()                  pause menu entry "Touch pad settings"
 *   TouchPad.canShow() / .hidden() / .setHidden(bool)   pause menu entry "Hide / Show touch pad": the player hides it for this app
 *                                                       (e.g. to play by tapping), kept per app on the device (arc_dev_padhide)
 * The settings panel also offers Stick / D-pad (the D-pad leaves the left half free for taps), and +, Home and the microphone
 * (the Record key, like the phone controller's Buttons mode: the same pad) as movable buttons.
 *   TouchPad.clean(t)                                   validates a "touch" value (also used on what the store delivers) */
var TouchPad = (function () {
    'use strict';

    var ACTIONS = { ok: 1, run: 1, cancel: 1, menu: 1, b: 1 };
    var PLACES = { right: 1, bottom: 1, top: 1, left: 1 };
    var MAX_ENTRIES = 8, LABEL_MAX = 3;
    var PAD_STORE = { get: function (k) { return Store.rawGet('arc_dev_' + k); }, set: function (k, v) { Store.rawSet('arc_dev_' + k, v); } };   // layouts kept in My PC's store
    var cur = null, appPad = null, own = false, ownCfg = null, relay = null, gameState = 'idle', settingsOpen = false, fromPause = false, held = false, listening = false;

    function hash(s) { var h = 7, i; for (i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 8999; return 1000 + h; }
    // [{ label, action }] -> the library's buttons { label, key, action }; the key is made from the content so a saved layout stays valid
    function list(a) {
        var out = [], seen = {}, i, b, k;
        if (!(a instanceof Array)) return null;
        for (i = 0; i < a.length && out.length < MAX_ENTRIES; i++) {
            b = a[i];
            if (!b || typeof b.label !== 'string' || !b.label.length || b.label.length > LABEL_MAX || !ACTIONS.hasOwnProperty(b.action)) continue;
            k = hash(b.label + '|' + b.action);
            if (seen[k]) continue;
            seen[k] = 1;
            out.push(PLACES.hasOwnProperty(b.place) ? { label: b.label, action: b.action, key: k, place: b.place } : { label: b.label, action: b.action, key: k });
        }
        return out.length ? out : null;
    }
    // owner rule: the buttons are A B X Y in the Nintendo places and each sends what the same button of a real Nintendo pad sends (owner decision 2026-11-11: A = OK / jump, B = Back / run, like a Nintendo Switch; was A right = run + back, B bottom = OK / jump, X top and Y left = run;
    // the + button is the pause menu), never A B C or a menu symbol
    var DEFAULT = list([{ label: 'A', action: 'ok', place: 'right' }, { label: 'B', action: 'b', place: 'bottom' }]);
    var CATALOG = list([{ label: 'A', action: 'ok', place: 'right' }, { label: 'B', action: 'b', place: 'bottom' }, { label: 'X', action: 'run', place: 'top' }, { label: 'Y', action: 'run', place: 'left' }]);

    // false -> { off: true }; true / nothing / garbage -> defaults; an object -> its valid parts
    function clean(t) {
        var out = {}, b, c, s;
        if (t === false) return { off: true };
        if (!t || typeof t !== 'object' || t instanceof Array) return { std: true, buttons: DEFAULT, catalog: CATALOG, scale: {} };
        b = list(t.buttons); c = list(t.catalog);
        if (!b && !c) out.std = true;                      // no buttons of its own: the phone controller's pad (js/core/pad-spec.js)
        out.buttons = b || (c ? c.slice(0, 2) : DEFAULT);
        out.catalog = c || (b ? b : CATALOG);
        out.scale = {};
        if (t.scale && typeof t.scale === 'object') {
            s = +t.scale.stick; if (s >= 0.5 && s <= 2.5) out.scale.stick = s;
            s = +t.scale.btn; if (s >= 0.5 && s <= 2.5) out.scale.btn = s;
        }
        return out;
    }

    // the app's own pad (MyPC.pad.init in the app; untrusted): any action names, key codes optional
    function cleanOwn(c) {
        if (!c || typeof c !== 'object') return null;
        function ownList(a) {
            var out = [], seen = {}, i, b;
            if (!(a instanceof Array)) return null;
            for (i = 0; i < a.length && out.length < MAX_ENTRIES; i++) {
                b = a[i];
                if (!b || typeof b.label !== 'string' || !b.label.length || b.label.length > LABEL_MAX || typeof b.key !== 'number' || b.key < 0 || b.key > 99999 || seen[b.key]) continue;
                seen[b.key] = 1;
                out.push(typeof b.action === 'string' && /^[a-z0-9_-]{1,16}$/i.test(b.action) ? { label: b.label, key: b.key, action: b.action } : { label: b.label, key: b.key });
            }
            return out.length ? out : null;
        }
        var buttons = ownList(c.buttons), catalog = ownList(c.catalog) || buttons;
        if (!buttons) return null;
        var scale = clean({ scale: c.scale }).scale;
        return { id: typeof c.id === 'string' ? c.id.slice(0, 24) : 'own', buttons: buttons, catalog: catalog, scale: scale, pause: c.pause !== false, customize: c.customize !== false };
    }

    function forced() {
        var m = /[?&]pad=(\d)/.exec(location.search);
        if (m) Store.rawSet('arc_dev_touchpad', m[1] === '1' ? 1 : 0);        // a debugging switch that is kept: ?pad=1 / ?pad=0
        return Store.rawGet('arc_dev_touchpad');
    }
    function coarse() { try { return window.matchMedia('(pointer:coarse)').matches; } catch (e) { return false; } }
    // a touch device, not a TV, no gamepad in use (or forced for debugging)
    function deviceWants() {
        var f = forced();
        if (f === 0) return false;
        if (f === 1) return true;
        return coarse() && !window.tizen && !(typeof Xbox !== 'undefined' && Xbox.on) && Input.device() !== 'pad';
    }

    function canShow() { return !!(cur && ((own && ownCfg) || (cur.cfg && !cur.cfg.off && !own && deviceWants()))); }
    function hiddenMap() { var m = Store.rawGet('arc_dev_padhide'); return m && typeof m === 'object' ? m : {}; }
    function isHidden() { return !!(cur && hiddenMap()[cur.id]); }
    function setHidden(v) {
        if (!cur) return;
        var m = hiddenMap();
        if (v) m[cur.id] = 1; else delete m[cur.id];
        Store.rawSet('arc_dev_padhide', m);
        sync();
    }
    function want() { return canShow() && !isHidden(); }

    function onAction(action, down) {
        if (fromPause) return;
        if (down) Haptics.buzz();                          // Vibration 0..3, set on the phone (js/core/haptics.js)
        if (own) { if (relay) relay({ action: action, down: down }); }
        else Input.touch(action === 'home' ? 'guide' : action === 'mic' ? 'record' : action, down);     // Home = a pad's Guide button: My PC's menu; the mic = the Record key
    }
    // the shared pad (PadSpec): every button by its standard gamepad index, the stick / D-pad as directions
    function onStd(action, down) {
        var i = PadSpec.index(action);
        onAction(i >= 0 ? 'btn' + i : action, down);
    }
    function onKey(code, down) { if (!fromPause && own && relay) { if (down) Haptics.buzz(); relay({ key: code, down: down }); } }
    function onSettings(open) {
        settingsOpen = open;
        if (open) held = GameHost.hold();                  // the game waits while the player arranges the pad
        else { GameHost.release(held); held = false; fromPause = false; sync(); }
    }
    function build() {
        var c = own ? ownCfg : cur.cfg;
        if (!own && c.std) { VirtualPad.init(PadSpec.options({ onAction: onStd, onSettings: onSettings, onHide: function () { setHidden(true); } })); return; }
        VirtualPad.init({ storage: PAD_STORE, id: 'app:' + cur.id + (own ? ':own' : ''), buttons: c.buttons, catalog: c.catalog, scale: c.scale, force: true, onAction: onAction, onSettings: onSettings,
                          dpadSwitch: true, onHide: function () { setHidden(true); }, mic: null,
                          send: own ? onKey : undefined, pause: own ? c.pause : undefined, customize: own ? c.customize : undefined });
    }
    function sync() {
        var show = want() && (gameState === 'running' || settingsOpen || fromPause);
        if (show && !VirtualPad.active()) build();
        else if (!show && VirtualPad.active()) VirtualPad.hide();
    }
    function resolve() { if (cur) cur.cfg = clean(appPad !== null && appPad !== undefined ? appPad : cur.manifest); }

    return {
        clean: clean,
        begin: function (id, manifestTouch) {
            cur = { id: id, manifest: manifestTouch, cfg: null }; appPad = null; own = false; ownCfg = null; settingsOpen = false; fromPause = false;
            resolve();
            if (!listening) { listening = true; Input.onDevice(function () { sync(); }); }
        },
        end: function () { if (VirtualPad.active()) VirtualPad.hide(); cur = null; appPad = null; own = false; ownCfg = null; relay = null; settingsOpen = false; fromPause = false; held = false; },
        app: function (pad) { appPad = pad === undefined || pad === true ? null : pad; resolve(); sync(); },
        relay: function (fn) { relay = fn; },
        // the app draws its own pad (cfg) or gives it back (on = false): rebuilt so the right one is shown
        own: function (on, cfg) {
            if (VirtualPad.active()) VirtualPad.hide();
            own = !!on; ownCfg = on ? cleanOwn(cfg) : null;
            if (own && !ownCfg) own = false;
            sync();
        },
        state: function (s) { gameState = s; sync(); },
        available: function () { return want(); },
        canShow: canShow,
        hidden: isHidden,
        setHidden: setHidden,
        settings: function () { if (!want()) return; fromPause = true; sync(); VirtualPad.openSettings(); }
    };
})();
