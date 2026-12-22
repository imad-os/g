/* When each game or app saved its progress, and ON WHICH DEVICE (owner requests 2026-12-03 and 2026-12-08: Control Panel >
 * Installed apps shows the last save and the last 10; "the saves history must say which device saved").
 *
 * Build 216: the list lives WITH the game's saves, in the profile key game_<id>__mypc = { log: [...] } (game_<id>_<key> keys
 * are the game's part of a player account: js/core/accounts.js syncs them together). So the history travels with the progress:
 * the copy that wins on a device brings the saves made on the TV, the phone or the PC, each with its device. Apps never see
 * this key (MyPC.save is game_<id>_data). Before build 216 it was the profile key save_log (read once, then left alone).
 * Each entry: { at, w: 'save' | 'file', k: key or path, b: bytes, dk: 'tv' | 'phone' | 'pc', dm: model, dv: device id }, newest
 * first, 10 kept. A save of the same key on the same device within 10 s replaces the newest entry (games that save often fill
 * no list). Written by game-host.js (MyPC.save, a built-in game's save) and bridges.js (MyPC.files 'write'); only the time,
 * the key, the size and the device, never the data itself.
 *   SaveLog.add(id, what, key, bytes)   SaveLog.list(id) -> [...]   SaveLog.last(id) -> entry | null   SaveLog.clear(id)
 *   SaveLog.mine(entry) -> true when this device made it   SaveLog.KEY(id) -> the Store key */
var SaveLog = (function () {
    'use strict';
    var OLD = 'save_log', MAX = 10, MERGE_MS = 10000;
    // the game's id as in its keys: store apps "app-<id>", built-in games their own id
    function gid(id) { return String(id || ''); }
    function key(id) { return 'game_' + gid(id) + '__mypc'; }
    function meta(id) { var v = Store.get(key(id), null); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }
    function here() {
        var d = typeof Device !== 'undefined' ? Device : null;
        return { dk: d && d.kind ? d.kind() : '', dm: d && d.model ? String(d.model()).slice(0, 40) : '', dv: d && d.id ? d.id() : '' };
    }
    function oldList(id) {
        var a = Store.get(OLD, {}), l = a && typeof a === 'object' ? a[String(id).replace(/^app-/, '')] : null;
        return Array.isArray(l) ? l : [];
    }
    function list(id) {
        var l = meta(id).log;
        return (Array.isArray(l) ? l : oldList(id)).slice();
    }
    function add(id, what, k, bytes) {
        if (!gid(id)) return;
        var m = meta(id), l = list(id), now = Date.now(), h = here();
        var e = { at: now, w: what === 'file' ? 'file' : 'save', k: String(k === undefined || k === null ? '' : k).slice(0, 80), b: Math.max(0, +bytes || 0), dk: h.dk, dm: h.dm, dv: h.dv };
        var top = l[0];
        if (top && top.w === e.w && top.k === e.k && top.dv === e.dv && now >= top.at && now - top.at < MERGE_MS) l[0] = e;
        else l.unshift(e);
        m.log = l.slice(0, MAX);
        Store.set(key(id), m);
    }
    function last(id) { return list(id)[0] || null; }
    function clear(id) {
        Store.remove(key(id));
        var a = Store.get(OLD, {}), s = String(id).replace(/^app-/, '');
        if (a && a[s]) { delete a[s]; Store.set(OLD, a); }
    }
    function mine(e) { return !!(e && e.dv && typeof Device !== 'undefined' && e.dv === Device.id()); }
    // who saved: "this device" / "TV (UE55...)" / "Phone" / "PC"
    function where(e) {
        if (!e) return '';
        if (mine(e)) return I18n.t('devHere');
        if (e.dk === 'xbox') return 'Xbox';                    // its model is the same word
        var n = I18n.t(e.dk === 'tv' ? 'devTv' : e.dk === 'phone' ? 'devPhone' : e.dk === 'pc' ? 'devPc' : 'devPc');
        if (!e.dk) return '';
        return e.dm ? n + ' (' + e.dm + ')' : n;
    }
    return { add: add, list: list, last: last, clear: clear, mine: mine, where: where, KEY: key, MAX: MAX };
})();
if (typeof module !== 'undefined') module.exports = SaveLog;
