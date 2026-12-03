/* When each installed app saved its progress (owner request 2026-12-03: Control Panel > Installed apps shows the last save and
 * the last 10). Per profile key `save_log` { <app id without "app-">: [{ at, w: 'save' | 'file', k: key or path, b: bytes }] },
 * newest first, 10 kept per app. A save of the same key within 10 s replaces the newest entry (games that save often fill
 * no list). Written by game-host.js (MyPC.save) and bridges.js (MyPC.files 'write'); only the time, the key and the size,
 * never the data itself.
 *   SaveLog.add(appId, what, key, bytes)   SaveLog.list(appId) -> [...]   SaveLog.last(appId) -> entry | null   SaveLog.clear(appId) */
var SaveLog = (function () {
    'use strict';
    var KEY = 'save_log', MAX = 10, MERGE_MS = 10000;
    function sid(id) { return String(id || '').replace(/^app-/, ''); }
    function all() { var a = Store.get(KEY, {}); return a && typeof a === 'object' && !Array.isArray(a) ? a : {}; }
    function add(appId, what, k, bytes) {
        var id = sid(appId);
        if (!id) return;
        var a = all(), l = Array.isArray(a[id]) ? a[id] : [], now = Date.now();
        var e = { at: now, w: what === 'file' ? 'file' : 'save', k: String(k === undefined || k === null ? '' : k).slice(0, 80), b: Math.max(0, +bytes || 0) };
        var top = l[0];
        if (top && top.w === e.w && top.k === e.k && now >= top.at && now - top.at < MERGE_MS) l[0] = e;
        else l.unshift(e);
        a[id] = l.slice(0, MAX);
        Store.set(KEY, a);
    }
    function list(appId) { var l = all()[sid(appId)]; return Array.isArray(l) ? l.slice() : []; }
    function last(appId) { return list(appId)[0] || null; }
    function clear(appId) { var a = all(); if (a[sid(appId)]) { delete a[sid(appId)]; Store.set(KEY, a); } }
    return { add: add, list: list, last: last, clear: clear, MAX: MAX };
})();
if (typeof module !== 'undefined') module.exports = SaveLog;
