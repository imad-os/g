/* My PC - the localStorage of an app opened from its copy on a USB drive (owner report 2026-12-03, build 213:
 * "I played a game and it did not save when I pressed Quit in My PC's menu").
 *
 * An installed app opens from its USB copy by default (build 194). That page has no origin of its own (srcdoc, sandbox
 * allow-scripts only: it must never reach My PC's storage), so the browser refuses it localStorage and until build 211
 * it got a memory copy: every save a game kept there was gone as soon as the game closed. Now My PC keeps that copy
 * (js/core/usb-page.js PRELUDE): the page starts with the saved values and sends each change ('ls' message, game-host.js).
 *
 * Per profile and per app: up to SMALL characters in the profile's Store key game_<id>_ls (backed up and synced with
 * the player account like MyPC.save); bigger = IndexedDB 'mypc-appls' on this device only (the key then holds { idb: n }).
 * The online version of the app has its own localStorage (its site's): the two are not the same (MyPC.save is).
 *
 * AppLs.load(id, cb(map))       map = { key: 'text' } ({} when nothing was saved)
 * AppLs.change(id, d)           d = { k, v } | { k, del: 1 } | { clear: 1 } from the page; written ~0.4 s later
 * AppLs.flush(cb)               write what is waiting now (Quit waits for it)
 * AppLs.forget(id)               delete this profile's copy (Control Panel > Installed apps > Delete saved data)
 */
var AppLs = (function () {
    'use strict';

    var SMALL = 64 * 1024, MAX = 5 * 1024 * 1024, WAIT = 400, DB = 'mypc-appls';
    var open = {}, timer = 0, dirty = {};       // open[id] = { map, pid } while the app runs; dirty[id] = 1 = not written yet

    function skey(id) { return 'game_' + id + '_ls'; }
    function plain(m) {
        var o = {};
        if (m && typeof m === 'object' && !Array.isArray(m)) for (var k in m) if (Object.prototype.hasOwnProperty.call(m, k) && typeof m[k] === 'string') o[k] = m[k];
        return o;
    }

    function db(cb) {
        var rq;
        try { rq = indexedDB.open(DB, 1); } catch (e) { return cb(null); }
        rq.onupgradeneeded = function () { try { rq.result.createObjectStore('ls'); } catch (e) {} };
        rq.onsuccess = function () { cb(rq.result); };
        rq.onerror = rq.onblocked = function () { cb(null); };
    }
    function idbGet(k, cb) {
        db(function (d) {
            if (!d) return cb(null);
            try {
                var r = d.transaction('ls', 'readonly').objectStore('ls').get(k);
                r.onsuccess = function () { d.close(); cb(r.result || null); };
                r.onerror = function () { d.close(); cb(null); };
            } catch (e) { d.close(); cb(null); }
        });
    }
    function idbPut(k, v, cb) {
        db(function (d) {
            if (!d) return cb(false);
            try {
                var t = d.transaction('ls', 'readwrite');
                if (v === null) t.objectStore('ls').delete(k); else t.objectStore('ls').put(v, k);
                t.oncomplete = function () { d.close(); cb(true); };
                t.onerror = t.onabort = function () { d.close(); cb(false); };
            } catch (e) { d.close(); cb(false); }
        });
    }

    function load(id, cb) {
        var pid = Store.profile(), v = Store.get(skey(id), null), o = { map: {}, pid: pid };
        open[id] = o;
        if (v && typeof v === 'object' && v.idb) return idbGet(pid + '|' + id, function (m) { if (open[id] === o) o.map = plain(m); cb(plain(m)); });
        o.map = plain(v);
        cb(plain(v));
    }

    function change(id, d) {
        var o = open[id];
        if (!o || !d || typeof d !== 'object') return;
        if (d.clear) o.map = {};
        else if (typeof d.k === 'string') { if (d.del) delete o.map[d.k]; else if (typeof d.v === 'string') o.map[d.k] = d.v; }
        dirty[id] = 1;
        clearTimeout(timer);
        timer = setTimeout(function () { flush(); }, WAIT);
    }

    function write(id, cb) {
        var o = open[id], text = JSON.stringify(o.map), k = o.pid + '|' + id, cur = Store.get(skey(id), null), was = !!(cur && cur.idb);
        delete dirty[id];
        if (o.pid !== Store.profile()) return cb();               // the profile changed meanwhile: never write into another one's
        if (text.length > MAX) { if (typeof Reports !== 'undefined') Reports.add(id, { kind: 'error', msg: 'localStorage over ' + (MAX >> 20) + ' MB: not kept' }); return cb(); }
        if (typeof SaveLog !== 'undefined') { try { SaveLog.add(id, 'save', 'localStorage', text.length); } catch (e) {} }
        if (text.length <= SMALL) {
            Store.set(skey(id), o.map);
            return was ? idbPut(k, null, function () { cb(); }) : cb();
        }
        idbPut(k, o.map, function (ok) { if (ok) Store.set(skey(id), { idb: text.length }); cb(); });
    }

    function flush(cb) {
        clearTimeout(timer);
        var ids = Object.keys(dirty).filter(function (id) { return open[id]; }), n = ids.length;
        if (!n) return cb && cb();
        ids.forEach(function (id) { write(id, function () { if (--n === 0 && cb) cb(); }); });
    }

    // the app is gone: write what is left, then forget it
    function close(id, cb) { flush(function () { delete open[id]; if (cb) cb(); }); }

    // Control Panel > Installed apps > Delete saved data: this profile's copy goes too
    function forget(id) { var o = open[id]; if (o) o.map = {}; delete dirty[id]; Store.remove(skey(id)); idbPut(Store.profile() + '|' + id, null, function () {}); }

    if (typeof window !== 'undefined') window.addEventListener('pagehide', function () { flush(); });

    return { load: load, change: change, flush: flush, close: close, forget: forget, SMALL: SMALL };
})();
