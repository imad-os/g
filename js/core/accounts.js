/* Player accounts: a profile can be a My PC account (a unique username and a password), the same on every TV
 * and phone. Its settings, saves and picture are kept in the cloud (Firestore "players/<uid>") and come back
 * wherever the player signs in.
 *
 * Sign-in is Firebase Authentication (REST, e-mail + password; the "e-mail" is <username>@players.mypc.app, no
 * mail is ever sent). Firebase checks the password and keeps it hashed; the rules let only that account read
 * or write its own document. This device keeps, per profile (arc_dev_acct, never in the TV backup):
 *   uid, rt     the account id and its refresh token (stays signed in, like a phone app)
 *   s, h        salt and an iterated SHA-256 of the password, so "Ask for the password" works offline
 *   at          time of the cloud copy this device has
 * The profile itself (arc_profiles) only gets the username (user) and the ask switch (ask).
 *
 *   Accounts.signUp(user, pw, pid|null, cb)   new account; pid: turn this local profile into it, null: a new profile
 *   Accounts.signIn(user, pw, cb)             existing account: adds (or finds) its profile on this device. cb(err, pid)
 *   Accounts.check(pid, pw, cb)               the password of a profile (offline first). cb(ok, err)
 *   Accounts.changePassword(pid, old, pw, cb)
 *   Accounts.pull(pid, timeout, cb)           brings the cloud copy if it is newer. cb(changed)
 *   Accounts.copies(pid) / restore(pid, i) / dropCopy(pid, i)   this device's versions the online copy replaced
 *   Accounts.start()                          desktop page: upload what changed a little after it changes
 * Errors: 'taken', 'wrong', 'weak', 'invalid', 'many', 'offline', 'full', 'error'. */
var Accounts = (function () {
    'use strict';

    var SECRETS = 'arc_dev_acct', DIRTY = 'arc_dev_acct_dirty', DOMAIN = '@players.mypc.app';
    var AUTH = 'https://identitytoolkit.googleapis.com/v1/accounts:', TOKEN = 'https://securetoken.googleapis.com/v1/token';
    var MAX_BLOB = 800000, DEBOUNCE = 15000, ROUNDS = 3000;
    var tokens = {}, timer = 0, busy = false, started = false;

    /* ---------------- SHA-256 (small, no WebCrypto: works in any page, also file:// and http) ---------------- */
    var K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
        0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
        0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
        0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
        0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
        0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];
    var W = new Array(64);
    function sha256(str) {
        var bytes = unescape(encodeURIComponent(str)), n = bytes.length, words = [], i, j;
        for (i = 0; i < n; i++) words[i >> 2] |= bytes.charCodeAt(i) << (24 - (i % 4) * 8);
        words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
        var len = ((n + 8) >> 6) * 16 + 16;
        for (i = words.length; i < len; i++) words[i] = words[i] | 0;
        words[len - 1] = n * 8;
        var h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
        for (i = 0; i < len; i += 16) {
            var a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
            for (j = 0; j < 64; j++) {
                if (j < 16) W[j] = words[i + j] | 0;
                else {
                    var x = W[j - 15], y = W[j - 2];
                    W[j] = (((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)) + W[j - 7] + (((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)) + W[j - 16] | 0;
                }
                var t1 = k + (((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))) + ((e & f) ^ (~e & g)) + K[j] + W[j] | 0;
                var t2 = (((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))) + ((a & b) ^ (a & c) ^ (b & c)) | 0;
                k = g; g = f; f = e; e = d + t1 | 0; d = c; c = b; b = a; a = t1 + t2 | 0;
            }
            h[0] = h[0] + a | 0; h[1] = h[1] + b | 0; h[2] = h[2] + c | 0; h[3] = h[3] + d | 0;
            h[4] = h[4] + e | 0; h[5] = h[5] + f | 0; h[6] = h[6] + g | 0; h[7] = h[7] + k | 0;
        }
        var out = '';
        for (i = 0; i < 8; i++) out += ('0000000' + (h[i] >>> 0).toString(16)).slice(-8);
        return out;
    }
    function verifier(pw, salt) { var v = sha256(salt + ':' + pw); for (var i = 0; i < ROUNDS; i++) v = sha256(v + salt); return v; }
    function newSalt() { var s = ''; for (var i = 0; i < 4; i++) s += Math.floor(Math.random() * 4294967296).toString(16); return s; }

    /* ---------------- this device's secrets ---------------- */
    function all() { var m = Store.rawGet(SECRETS); return m && typeof m === 'object' ? m : {}; }
    function sec(pid) { return all()[pid] || null; }
    // written without the write hooks: the TV backup never sees it, and it is not a change of the profile
    function saveAll(m) { try { localStorage.setItem(SECRETS, JSON.stringify(m)); } catch (e) {} }
    function setSec(pid, v) { var m = all(); if (v) m[pid] = v; else delete m[pid]; saveAll(m); }
    function dirtyMap() { var m = Store.rawGet(DIRTY); return m && typeof m === 'object' ? m : {}; }
    function setDirty(pid, t) { var m = dirtyMap(); if (t) m[pid] = t; else delete m[pid]; try { localStorage.setItem(DIRTY, JSON.stringify(m)); } catch (e) {} }

    /* ---------------- usernames ---------------- */
    function clean(u) { return String(u || '').toLowerCase().replace(/\s+/g, ''); }
    // 3 to 16: letters, digits, _ and . (not first or last, never two dots)
    function validName(u) { return /^[a-z0-9][a-z0-9_.]{1,14}[a-z0-9_]$/.test(u) && u.indexOf('..') < 0; }
    function email(u) { return clean(u) + DOMAIN; }

    /* ---------------- Firebase Authentication (REST) ---------------- */
    function why(err, r) {
        if (err === 'network') return 'offline';
        var m = r && r.error && r.error.message ? String(r.error.message) : '';
        if (/EMAIL_EXISTS/.test(m)) return 'taken';
        if (/INVALID_LOGIN_CREDENTIALS|INVALID_PASSWORD|EMAIL_NOT_FOUND|USER_DISABLED/.test(m)) return 'wrong';
        if (/WEAK_PASSWORD/.test(m)) return 'weak';
        if (/INVALID_EMAIL/.test(m)) return 'invalid';
        if (/TOO_MANY_ATTEMPTS/.test(m)) return 'many';
        return 'error';
    }
    function auth(op, body, cb) {
        body.returnSecureToken = true;
        Cloud.request('POST', AUTH + op, body, 9000, function (err, r) {
            if (err || !r || !r.localId && !r.idToken) return cb(why(err, r), null);
            cb(null, r);
        });
    }
    function remember(pid, r) { tokens[pid] = { t: r.idToken, exp: Date.now() + ((parseInt(r.expiresIn, 10) || 3600) - 120) * 1000 }; }

    // a fresh ID token for a linked profile: cb(err, token)
    function token(pid, cb) {
        var s = sec(pid), c = tokens[pid];
        if (!s || !s.rt) return cb('signedout');
        if (c && c.exp > Date.now()) return cb(null, c.t);
        Cloud.request('POST', TOKEN, { grant_type: 'refresh_token', refresh_token: s.rt }, 8000, function (err, r) {
            if (err || !r || !r.id_token) {
                // the account was removed or its password changed somewhere else: sign in again
                // (never for "too many requests" or a refused key, 429 / 403: that is the server's state, not this account's)
                if (!err || /^http 40[01]$/.test(err)) { if (r && r.error) { s.rt = ''; setSec(pid, s); } return cb('signedout'); }
                return cb('offline');
            }
            tokens[pid] = { t: r.id_token, exp: Date.now() + ((parseInt(r.expires_in, 10) || 3600) - 120) * 1000 };
            if (r.refresh_token && r.refresh_token !== s.rt) { s.rt = r.refresh_token; setSec(pid, s); }
            cb(null, r.id_token);
        });
    }

    /* ---------------- the profile's cloud copy ---------------- */
    function prefix(pid) { return 'arc_' + pid + '_'; }
    function snapshot(pid) {
        var out = {}, pre = prefix(pid);
        try {
            for (var i = 0; i < localStorage.length; i++) {
                var k = localStorage.key(i);
                if (k && k.indexOf(pre) === 0 && !/_cloud_apps$/.test(k)) out[k.slice(pre.length)] = localStorage.getItem(k);
            }
        } catch (e) {}
        return out;
    }
    /* The cloud copy is browsable in the Firebase console: data.<game id>.<key> holds a game's saves (localStorage
     * "game_<id>_<key>", the value as stored), settings.<key> the rest of the profile. Older builds wrote all of it
     * as one JSON string "blob". A copy that still has one is merged (no key lost: the new fields win on the same
     * key, this device keeps what the copy does not have) and the next upload writes it without the blob. */
    var GAME_KEY = /^game_([a-z0-9-]+)_(.+)$/, RESERVED = /^__.*__$/;
    function split(keys) {
        var data = {}, settings = {}, m;
        for (var k in keys) {
            if ((m = GAME_KEY.exec(k)) && !RESERVED.test(m[2])) (data[m[1]] = data[m[1]] || {})[m[2]] = keys[k];
            else if (!RESERVED.test(k)) settings[k] = keys[k];      // Firestore refuses field names like __x__
        }
        return { data: data, settings: settings };
    }
    // the old single string, if the copy still has a real one (null: none, or the short mark of build 71)
    function legacyOf(d) {
        var o = null;
        if (typeof d.blob !== 'string' || d.blob.charAt(0) !== '{') return null;
        try { o = JSON.parse(d.blob); } catch (e) { return null; }
        return o && typeof o === 'object' ? o : null;
    }
    // the profile's keys from a cloud copy, old and new shape merged (null: nothing usable in it)
    function keysOf(d) {
        var out = legacyOf(d), k, id, any = !!out;
        out = out || {};
        if (d.settings && typeof d.settings === 'object') { any = true; for (k in d.settings) if (k !== '_pt') out[k] = d.settings[k]; }
        if (d.data && typeof d.data === 'object') {
            any = true;
            for (id in d.data) {
                var g = d.data[id];
                if (g && typeof g === 'object') for (k in g) out['game_' + id + '_' + k] = g[k];
            }
        }
        return any ? out : null;
    }
    function docFor(pid, legacy) {
        var p = Profiles.find(pid) || {}, keys = snapshot(pid), size = JSON.stringify(keys).length;
        var d = { user: p.user || '', name: p.name || '', color: p.color || '', size: size, at: Date.now(), from: Device.model() };
        if (legacy) d.blob = JSON.stringify(keys);
        else { var s = split(keys); d.data = s.data; d.settings = s.settings; }
        if (p.av) d.av = p.av;
        if (p.photo) d.photo = p.photo;
        return d;
    }
    // a time in ms (not "| 0": that cuts it to 32 bits, and a cut time against a whole one picks the wrong copy)
    function ms(v) { v = +v; return v > 0 ? v : 0; }
    // the time on the server's clock (Cloud.now: corrected by the last answer of Firestore, also offline), so times made on two
    // devices compare right even when one of them has its clock wrong
    function now() { return typeof Cloud !== 'undefined' && Cloud.now ? Cloud.now() : Date.now(); }
    // when a part was changed here (the parts map keeps it; 1 = written by a build before 217: time unknown)
    function partTime(v) { v = ms(v); return v > 1 ? v : 0; }
    function okKey(k, v) { return typeof v === 'string' && /^[a-z0-9_.-]{1,80}$/i.test(k); }
    // puts a newer cloud copy over this profile's data (without the write hooks: it is not a local change).
    // Keys this device has and the copy lacks are kept, so a copy that misses something never wipes progress.
    // skip: parts changed here and not uploaded yet (they stay as they are on this device)
    function apply(pid, data, skip) {
        var keys = keysOf(data);
        if (!keys) return false;
        var pre = prefix(pid), changed = {}, m;
        try {
            for (var key in keys) if (okKey(key, keys[key]) && !(skip && inParts(skip, key))) {
                if ((m = GAME_KEY.exec(key)) && localStorage.getItem(pre + key) !== keys[key]) changed[m[1]] = 1;
                localStorage.setItem(pre + key, keys[key]);
            }
            markNew(pid, changed);
            localStorage.setItem('arc_dev_backup_dirty', '1');          // the TV backup copies it later
        } catch (e2) {}
        Profiles.setMeta(pid, data);
        return true;
    }
    // an older copy that still has the old blob: what this device lacks comes from it (this device wins), then
    // the next upload writes the merged profile in the new shape, without the blob. 0: no blob, -1: nothing added
    function migrate(pid, data) {
        if (!legacyOf(data)) return 0;
        var keys = keysOf(data), pre = prefix(pid), added = 0;
        try {
            for (var key in keys) if (okKey(key, keys[key]) && localStorage.getItem(pre + key) === null) { localStorage.setItem(pre + key, keys[key]); added++; }
            var cur = sec(pid);
            if (cur && cur.v2) { cur.v2 = false; setSec(pid, cur); }          // the next upload writes the whole merged copy
            if (added) localStorage.setItem('arc_dev_backup_dirty', '1');
        } catch (e) {}
        setDirty(pid, Date.now());                 // uploaded soon (also after a reload: Accounts.start)
        return added || -1;
    }

    /* What changed on this device since the last upload, per profile (arc_dev_acct_parts, kept over page changes:
     * the game page writes, the desktop uploads): { g: { <game id>: ms }, s: { <settings key>: ms } }, ms = when it last
     * changed here (server clock, now()); builds before 217 wrote 1 (time unknown). An upload writes
     * only those (updateMask data.<id> / settings.<key>), so an old copy of another game here never overwrites the
     * cloud. The whole document is written only when it does not exist yet or still has the old blob. */
    var PARTS = 'arc_dev_acct_parts';
    function partsMap() { var m = Store.rawGet(PARTS); return m && typeof m === 'object' ? m : {}; }
    function getParts(pid) { var p = partsMap()[pid]; return p && typeof p === 'object' ? { g: p.g || {}, s: p.s || {} } : { g: {}, s: {} }; }
    function setParts(pid, v) { var m = partsMap(); if (v) m[pid] = v; else delete m[pid]; try { localStorage.setItem(PARTS, JSON.stringify(m)); } catch (e) {} }
    function addParts(pid, more) {
        var p = getParts(pid), k;
        for (k in more.g) p.g[k] = Math.max(ms(p.g[k]), ms(more.g[k]) || 1);
        for (k in more.s) p.s[k] = Math.max(ms(p.s[k]), ms(more.s[k]) || 1);
        setParts(pid, p);
    }
    function partOf(key) {
        var m = GAME_KEY.exec(key);
        if (m && !RESERVED.test(m[2])) return { g: m[1] };
        return RESERVED.test(key) ? null : { s: key };
    }
    function inParts(parts, key) { var w = partOf(key); return !!w && (w.g ? !!parts.g[w.g] : !!parts.s[w.s]); }
    function quote(name) { return '`' + String(name).replace(/[\\`]/g, '\\$&') + '`'; }
    var META = ['user', 'name', 'color', 'av', 'photo', 'size', 'at', 'from'];

    /* ---------------- which copy wins (owner report 2026-12-07, build 215) ----------------
     * imad: "when I connected to my PC it used my PC's progress instead of the newest, my data was overwritten and lost".
     * Before build 215 a change made here counted as newer than the cloud copy when its TIME was later, so a PC that still had
     * last week's save (and a game that writes its save when it starts) put that old save over the progress made on the TV.
     * Now each part of the profile (a game's saves, a setting) remembers which cloud copy this device's value came from
     * ("base", arc_dev_acct_base, kept over page changes). Before anything goes up My PC reads the cloud copy first:
     *   - a part changed here whose cloud copy did NOT change since its base: this device's change goes up (progress made here,
     *     also offline, is never lost);
     *   - a part whose cloud copy changed since (played on another device too, e.g. this one offline): THE MOST RECENT PROGRESS
     *     WINS (owner request 2026-12-09, build 217: "if they played offline it must save locally, and when connected use the most
     *     recent one, online vs local"). Build 215 always let the online copy win here, so progress made offline AFTER the other
     *     device's was replaced. Compared: when the part last changed here (parts map, server clock) and when it was PLAYED on the
     *     other device (_pt.pg / _pt.ps, not when it was uploaded: a phone that played offline at 11:00 and uploaded at 13:00 played
     *     before a TV that played at 12:00). The losing version of a game is kept on this device (arc_dev_acct_prev, Control
     *     Panel > Accounts > Earlier copies, Restore): this device's when the online copy wins, the online one when this device's
     *     goes up; a card says which. A write of the same value again (a game that saves what it loaded) is no change (Store hooks).
     * The cloud document keeps the time of each part in settings._pt = { at, base, g: { <game>: ms }, s: { <setting>: ms },
     * pg: { <game>: played ms }, ps: { <setting>: changed ms } }
     * (inside settings so the published rules accept it as they are; never a profile key, it is not a string). _pt.at = the
     * document's at when _pt was written: a copy written later by an older build counts as "everything changed at at";
     * a part _pt does not list changed at _pt.base at the latest. */
    var BASE = 'arc_dev_acct_base', PREV = 'arc_dev_acct_prev', PREV_MAX = 12, PREV_CHARS = 1500000;
    var PT = '_pt', lastSync = 0, prevHooks = [];
    function baseMap() { var m = Store.rawGet(BASE); return m && typeof m === 'object' ? m : {}; }
    function nameOf(w) { return w.g ? 'g:' + w.g : 's:' + w.s; }
    function baseOf(pid, w) {
        var b = baseMap()[pid], v = b ? b[nameOf(w)] : undefined;
        return v !== undefined ? ms(v) : ms((sec(pid) || {}).at);
    }
    function setBase(pid, name, v) {
        var m = baseMap(), b = m[pid] || {};
        if (v === null) delete b[name]; else b[name] = v;
        if (Object.keys(b).length) m[pid] = b; else delete m[pid];
        try { localStorage.setItem(BASE, JSON.stringify(m)); } catch (e) {}
    }
    // the cloud copy's pt, when it still describes this document (an older build wrote after it otherwise)
    function ptOf(data) { var pt = data && data.settings && data.settings[PT]; return pt && typeof pt === 'object' && ms(pt.at) === ms(data.at) ? pt : null; }
    // when the cloud copy of a part last changed (at the latest)
    function stampOf(data, w) {
        var pt = ptOf(data);
        if (!pt) return ms(data.at);
        var m = w.g ? pt.g : pt.s, v = m && typeof m === 'object' ? m[w.g || w.s] : undefined;
        return v !== undefined ? ms(v) : ms(pt.base);
    }
    // when the cloud copy of a part was played / changed (on the device that wrote it), for "the most recent wins"
    // (pg / ps entries are "<played>@<stamp>": valid only while the part's stamp is still that one; a build before 217 that
    // wrote the part later left the old entry behind, and then the stamp is all there is)
    function madeOf(data, w) {
        var pt = ptOf(data), m = pt ? (w.g ? pt.pg : pt.ps) : null, v = m && typeof m === 'object' ? m[w.g || w.s] : undefined;
        var st = stampOf(data, w), p = /^(\d+)@(\d+)$/.exec(String(v));
        return p && ms(p[2]) === st && ms(p[1]) ? Math.min(ms(p[1]), st) : st;
    }
    function pick(keys, w) {
        var out = {}, n = 0;
        for (var k in keys) { var x = partOf(k); if (x && (w.g ? x.g === w.g : x.s === w.s)) { out[k] = keys[k]; n++; } }
        return n ? out : null;
    }
    function same(a, b) {
        var ka = Object.keys(a || {}).sort(), kb = Object.keys(b || {}).sort();
        if (ka.join('\n') !== kb.join('\n')) return false;
        for (var i = 0; i < ka.length; i++) if (String(a[ka[i]]) !== String(b[ka[i]])) return false;
        return true;
    }

    // this device's version of a game, kept before the online copy replaces it (newest first, on this device only)
    function prevAll() { var m = Store.rawGet(PREV); return m && typeof m === 'object' ? m : {}; }
    function prevSave(m) {
        // past PREV_CHARS the oldest copies go first (a save is at most 64 KB, so this keeps many)
        for (;;) {
            var json = JSON.stringify(m);
            if (json.length <= PREV_CHARS) { try { localStorage.setItem(PREV, json); return; } catch (e) {} }
            var oldest = null, op = null;
            for (var p in m) for (var i = 0; i < m[p].length; i++) if (!oldest || m[p][i].at < oldest.at) { oldest = m[p][i]; op = p; }
            if (!oldest) return;
            m[op].splice(m[op].indexOf(oldest), 1);
            if (!m[op].length) delete m[op];
        }
    }
    // src: 'here' = this device's version (the online one won), 'online' = the account's version (this device's won)
    function keepCopy(pid, w, keys, cloudAt, src) {
        var m = prevAll(), l = m[pid] || [], name = nameOf(w);
        for (var i = 0; i < l.length; i++) if (l[i].part === name && same(l[i].keys, keys)) return;     // already kept (a retry)
        l.unshift({ part: name, game: w.g || '', at: Date.now(), cloud: cloudAt, keys: keys, src: src || 'here' });
        if (l.length > PREV_MAX) l.length = PREV_MAX;
        m[pid] = l;
        prevSave(m);
    }
    function copies(pid) { var l = prevAll()[pid] || []; return l.map(function (c) { return { part: c.part, game: c.game, at: c.at, cloud: c.cloud, src: c.src || 'here', size: JSON.stringify(c.keys).length }; }); }
    // puts an earlier copy back (it becomes this device's newest change, so it goes up and wins); the version it replaces is kept
    function restore(pid, i) {
        var m = prevAll(), l = m[pid] || [], c = l[i];
        if (!c) return false;
        var w = c.game ? { g: c.game } : { s: c.part.slice(2) }, cur = pick(snapshot(pid), w), pre = prefix(pid), k;
        l.splice(i, 1);
        if (l.length) m[pid] = l; else delete m[pid];
        prevSave(m);
        if (cur && !same(cur, c.keys)) keepCopy(pid, w, cur, ms((sec(pid) || {}).at), 'here');
        try {
            // the copy's keys come back, keys it did not have go: the game sees exactly the version kept
            for (k in (cur || {})) if (!(k in c.keys)) localStorage.removeItem(pre + k);
            for (k in c.keys) if (okKey(k, c.keys[k])) localStorage.setItem(pre + k, c.keys[k]);
            localStorage.setItem('arc_dev_backup_dirty', '1');
        } catch (e) {}
        // asked for by the player: it goes up even over a newer online copy (based on "the end of time")
        setBase(pid, nameOf(w), 9e15);
        var add = { g: {}, s: {} };
        if (w.g) add.g[w.g] = now(); else add.s[w.s] = now();
        addParts(pid, add);
        setDirty(pid, Date.now());
        if (pid === Store.profile()) schedule(pid, 1000);
        return true;
    }
    function dropCopy(pid, i) { var m = prevAll(), l = m[pid] || []; if (!l[i]) return false; l.splice(i, 1); if (l.length) m[pid] = l; else delete m[pid]; prevSave(m); return true; }

    /* The cloud copy (just read) meets this device. Returns { took, replaced: [game ids], kept: [game ids] }.
     * A part changed here whose cloud copy changed too since its base: the most recent wins. This device's older one loses
     * (kept first when it is a game's saves: replaced); this device's newer one goes up (the online version kept first: kept).
     * The cloud copy then comes here when it is newer than the one this device had (parts still changed here stay). */
    function reconcile(pid, data) {
        var s = sec(pid), out = { took: false, replaced: [], kept: [] };
        if (!s) return out;
        var parts = getParts(pid), cloud = keysOf(data) || {}, local = null, lost = 0, k;
        var fresh = !ms(s.at);                         // first copy on this device (sign in on a device with its own profile)
        function decide(w, here) {
            if (!(stampOf(data, w) > baseOf(pid, w))) return false;      // nobody changed it online since: this device's goes up
            if (w.g && holdG[w.g]) return false;       // the player is asked on the game page: neither goes anywhere meanwhile
            var cv = pick(cloud, w);
            if (!cv) return false;                     // the cloud never had this part: nothing newer online, this device's goes up
            local = local || snapshot(pid);
            var lv = pick(local, w);
            if (partTime(here) > madeOf(data, w)) {
                // progress made here (offline, or while the other device's upload waited) is the most recent: it goes up
                if (w.g && !same(lv, cv)) { keepCopy(pid, w, cv, stampOf(data, w), 'online'); out.kept.push(w.g); }
                setBase(pid, nameOf(w), stampOf(data, w));            // decided against this online copy: no question again
                return false;
            }
            if (w.g && lv && !same(lv, cv)) { keepCopy(pid, w, lv, stampOf(data, w), 'here'); out.replaced.push(w.g); }
            setBase(pid, nameOf(w), null);
            lost++;
            return true;
        }
        for (k in parts.g) if (decide({ g: k }, parts.g[k])) delete parts.g[k];
        for (k in parts.s) if (decide({ s: k }, parts.s[k])) delete parts.s[k];
        if (lost) setParts(pid, parts);
        if (fresh) {
            // nothing on this device was based on the account: every game that differs is kept before the account's comes
            local = local || snapshot(pid);
            var seen = {};
            for (k in cloud) {
                var w = partOf(k);
                if (!w || !w.g || seen[w.g] || parts.g[w.g]) continue;
                seen[w.g] = 1;
                var lv = pick(local, w);
                if (lv && !same(lv, pick(cloud, w))) { keepCopy(pid, w, lv, stampOf(data, w), 'here'); out.replaced.push(w.g); }
            }
        }
        if (ms(data.at) > ms(s.at) || lost) {
            var any = Object.keys(parts.g).length || Object.keys(parts.s).length;
            out.took = apply(pid, data, any ? parts : null);
            var cur = sec(pid);
            if (cur) { cur.at = Math.max(ms(cur.at), ms(data.at)); cur.v2 = !legacyOf(data); setSec(pid, cur); }
            if (legacyOf(data)) setDirty(pid, Date.now());          // written again in the new shape, without the blob
            else if (!any) { setParts(pid, null); setDirty(pid, 0); }
        }
        if (out.replaced.length) told(pid, out.replaced);
        if (out.kept.length) toldKept();
        return out;
    }
    function told(pid, games) {
        for (var i = 0; i < prevHooks.length; i++) try { prevHooks[i](pid, games); } catch (e) {}
        if (typeof Notify === 'undefined' || typeof I18n === 'undefined') return;
        try { Notify.show({ id: 'acct-sync', kind: 'info', title: I18n.t('syncNewerTitle'), text: I18n.t('syncNewerText') }); } catch (e2) {}
    }
    function toldKept() {
        if (typeof Notify === 'undefined' || typeof I18n === 'undefined') return;
        try { Notify.show({ id: 'acct-sync', kind: 'info', title: I18n.t('syncLocalTitle'), text: I18n.t('syncLocalText') }); } catch (e2) {}
    }

    // The cloud copy first, then what changed here (only the parts that won). cb(err, took, replaced). gone(): the caller
    // stopped waiting (the game opened with what this device had): nothing is applied any more.
    function sync(pid, cb, gone, again) {
        cb = cb || function () {};
        gone = gone || function () { return false; };
        var s = sec(pid);
        if (!s || !s.uid) return cb('signedout');
        token(pid, function (err, t) {
            if (err) return cb(err);
            var path = 'players/' + s.uid;
            Cloud.get(path, 8000, function (e2, data, ut) {
                // the caller stopped waiting (a game opened with what this device had): nothing is applied under it, but the
                // game page is told when the online copy of a game changed since this device's (it offers to restart with it)
                if (gone()) { if (!e2 && data) lateCheck(pid, data); return cb('late'); }
                if (e2 && e2 !== 'notfound') return cb(e2 === 'network' ? 'offline' : e2);
                lastSync = Date.now();
                var r = { took: false, replaced: [] };
                if (!e2 && data) {
                    if (legacyOf(data) && !(ms(data.at) > ms(s.at)) && migrate(pid, data) > 0) r.took = true;
                    var r2 = reconcile(pid, data);
                    r.took = r.took || r2.took; r.replaced = r2.replaced;
                }
                var parts = upParts(pid), held = Object.keys(getParts(pid).g).length > Object.keys(parts.g).length;
                var want = e2 === 'notfound' || (!!dirtyMap()[pid] && !held) || Object.keys(parts.g).length || Object.keys(parts.s).length || (data && legacyOf(data));
                if (!want) return cb(null, r.took, r.replaced);
                write(pid, t, path, e2 === 'notfound' ? null : data, ut, function (e3) {
                    // someone wrote between the read and the write: read again (once) and decide again
                    if (e3 === 'conflict' && !again) return sync(pid, function (e4, took2, rep2) { cb(e4, r.took || took2, r.replaced.concat(rep2 || [])); }, gone, true);
                    cb(e3 || null, r.took, r.replaced);
                });
            }, t);
        });
    }

    // writes this device's parts that won (data: the cloud copy just read, null: there is none)
    function write(pid, t, path, data, ut, cb) {
        // the parts stay on the "to upload" list until the server answered (audit 2, build 220): a game that opens or closes loads
        // another page, which cuts the request; taken off before, that progress was never uploaded and looked saved online
        // (a game held back while a choice waits on the game page is not in upParts: it stays on the list too)
        var parts = upParts(pid), started = Date.now();
        // every write is later than the copy it follows, whatever this device's clock says (a clock behind would make the next
        // device think nothing changed): at = past the copy just read and every time in it
        var pt0 = ptOf(data), after = data ? Math.max(ms(data.at), pt0 ? ms(pt0.base) : 0) : 0, k0;
        if (pt0) for (k0 in (pt0.g || {})) after = Math.max(after, ms(pt0.g[k0]));
        if (pt0) for (k0 in (pt0.s || {})) after = Math.max(after, ms(pt0.s[k0]));
        function stampNow() { return Math.max(now(), after + 1); }
        // when a part was played here (not later than the write; unknown = the write)
        function made(v, at) { v = partTime(v); return (v && v < at ? v : at) + '@' + at; }
        function fail(e) { cb(e === 'network' ? 'offline' : e); }
        function saved(d, v2) {
            var cur = sec(pid), k;
            if (cur) { cur.at = d.at; cur.v2 = v2; setSec(pid, cur); }
            // uploaded parts leave the list and are based on this copy now; one written again meanwhile (another time) stays on
            // it, with this copy as its base
            var left = getParts(pid);
            function sent(l, p, pre) {
                for (k in p) { var newer = l[k] !== undefined && l[k] !== p[k]; if (!newer) delete l[k]; setBase(pid, pre + k, newer ? d.at : null); }
            }
            sent(left.g, parts.g, 'g:'); sent(left.s, parts.s, 's:');
            setParts(pid, Object.keys(left.g).length || Object.keys(left.s).length ? left : null);
            if ((dirtyMap()[pid] || 0) <= started) setDirty(pid, 0);
            cb(null);
        }
        function whole() {
            var d = docFor(pid);
            if (d.size > MAX_BLOB) return fail('too big');
            d.at = stampNow();
            d.settings[PT] = { at: d.at, base: d.at, g: {}, s: {}, pg: {}, ps: {} };
            for (var k1 in parts.g) d.settings[PT].pg[k1] = made(parts.g[k1], d.at);
            for (var k2 in parts.s) d.settings[PT].ps[k2] = made(parts.s[k2], d.at);
            Cloud.patch(path, d, ut ? { updateTime: ut } : (data ? null : { exists: false }), 10000, function (e2) {
                if (e2 === 'conflict') return fail('conflict');
                // rules from before data / settings (not published again): the old single-blob shape
                if (e2 === 'http 403') {
                    var old = docFor(pid, true); old.at = d.at;
                    return Cloud.patch(path, old, null, 10000, function (e3) { if (e3) return fail(e3); saved(old, false); }, t);
                }
                if (e2) return fail(e2);
                saved(d, true);
            }, t);
        }
        function some() {
            var keys = snapshot(pid), full = docFor(pid), d = {}, fields = META.slice(), i, k, w, at = full.at = stampNow();
            if (full.size > MAX_BLOB) return fail('too big');
            for (i = 0; i < META.length; i++) if (full[META[i]] !== undefined) d[META[i]] = full[META[i]];
            d.data = {}; d.settings = {};
            var pt = ptOf(data), np = { g: {}, s: {}, pg: {}, ps: {} }, ptPath = 'settings.' + quote(PT);
            for (k in parts.g) { fields.push('data.' + quote(k)); if (full.data[k]) d.data[k] = full.data[k]; np.g[k] = at; np.pg[k] = made(parts.g[k], at); }
            for (k in parts.s) { fields.push('settings.' + quote(k)); if (keys[k] !== undefined && (w = partOf(k)) && w.s) d.settings[k] = keys[k]; np.s[k] = at; np.ps[k] = made(parts.s[k], at); }
            if (pt) {
                d.settings[PT] = { at: at };
                fields.push(ptPath + '.at');
                for (k in np.g) { fields.push(ptPath + '.g.' + quote(k)); fields.push(ptPath + '.pg.' + quote(k)); }
                for (k in np.s) { fields.push(ptPath + '.s.' + quote(k)); fields.push(ptPath + '.ps.' + quote(k)); }
                if (Object.keys(np.g).length) { d.settings[PT].g = np.g; d.settings[PT].pg = np.pg; }
                if (Object.keys(np.s).length) { d.settings[PT].s = np.s; d.settings[PT].ps = np.ps; }
            } else {
                // first _pt on this document (or an older build wrote after it): a part it does not list changed at the latest
                // when the copy just read was written
                d.settings[PT] = { at: at, base: ms(data.at), g: np.g, s: np.s, pg: np.pg, ps: np.ps };
                fields.push(ptPath);
            }
            if (!Object.keys(d.data).length) delete d.data;              // nothing in the body that is not in the mask
            Cloud.patchMask(path, d, fields, ut ? { updateTime: ut } : { exists: true }, 10000, function (e2) {
                if (e2 === 'conflict') return fail('conflict');
                if (e2 === 'notfound' || e2 === 'http 403') return whole();
                if (e2) return fail(e2);
                saved(d, true);
            }, t);
        }
        if (!data || legacyOf(data) || !data.data) return whole();
        some();
    }

    function upload(pid, cb) { sync(pid, function (err) { (cb || function () {})(err || null); }); }

    // newer copy in the cloud (played on another device) -> it comes here, then what changed here goes up. cb(changed).
    // Past timeout the caller goes on with what this device has, and this answer is dropped (nothing applied late).
    function pull(pid, timeout, cb) {
        var s = sec(pid);
        if (!s || !s.uid || !s.rt) return cb(false);
        var done = false, tm = setTimeout(function () { finish(false); }, timeout || 3000);
        function finish(v) { if (done) return; done = true; clearTimeout(tm); cb(v); }
        sync(pid, function (err, took) { finish(!!took); }, function () { return done; });
    }

    // offline (or Firestore busy): the progress stays on this device and goes up as soon as it can: tried again after
    // 30 s, 1, 2, 4, 8 min, then every 10 min while something waits, and at once when the network comes back ('online')
    var retryMs = 0, RETRY_MIN = 30000, RETRY_MAX = 600000;
    function schedule(pid, delay) {
        if (!started) return;
        clearTimeout(timer);
        timer = setTimeout(function () {
            if (busy) return schedule(pid, 5000);
            busy = true;
            runSync(pid, function (err) {
                busy = false;
                if (err && err !== 'signedout' && err !== 'too big' && pending(pid) && pid === Store.profile()) {
                    retryMs = Math.min(RETRY_MAX, retryMs ? retryMs * 2 : RETRY_MIN);
                    schedule(pid, retryMs);
                } else if (!err) retryMs = 0;
            });
        }, delay === undefined ? DEBOUNCE : delay);
    }

    // a change in a linked profile's data (also on the game page: uploaded later from the desktop)
    Store.onWrite(function (k, changed) {
        if (changed === false) return;              // the same value written again: not progress made here
        var m = /^arc_(p\d+)_/.exec(k), pid = m ? m[1] : (k === 'arc_profiles' ? Store.profile() : null);
        if (!pid || !sec(pid) || /_cloud_apps$/.test(k)) return;
        var w = m ? partOf(k.slice(m[0].length)) : null;
        if (w) {
            var p = getParts(pid), b = baseMap()[pid], t = now(), was = w.g ? p.g[w.g] : p.s[w.s];
            if (t === was) t++;                    // twice in one millisecond: still two changes (write() tells them apart by the time)
            if (w.g) p.g[w.g] = t; else p.s[w.s] = t;
            setParts(pid, p);
            // the copy this change is based on: the one this device has now
            if (!b || b[nameOf(w)] === undefined) setBase(pid, nameOf(w), ms((sec(pid) || {}).at));
        }
        var d = dirtyMap()[pid] || 0, tNow = Date.now();
        if (tNow - d > 2000) setDirty(pid, tNow);
        if (pid === Store.profile()) schedule(pid);
        if (w && w.g) stateChanged();
    });

    var RECHECK = 2 * 60 * 1000;
    function start() {
        started = true;
        var pid = Store.profile();
        if (sec(pid) && dirtyMap()[pid]) schedule(pid, 5000);
        // the network is back: what was played offline goes up now (compared with the online copy first)
        window.addEventListener('online', function () { var p = Store.profile(); if (signedIn(p) && pending(p)) { retryMs = 0; schedule(p, 2000); } });
        // a page left open (a PC's browser tab): back to it, the online copy is read again before anything goes up
        document.addEventListener('visibilitychange', function () {
            var p = Store.profile();
            if (document.hidden || !signedIn(p) || busy || Date.now() - lastSync < RECHECK) return;
            busy = true;
            runSync(p, function () { busy = false; });
        });
    }

    /* ---------------- every device, the newest progress (owner request 2026-12-08, build 216) ----------------
     * imad: "true multi device cloud saving: play on the TV, go on on the phone, then the PC, always where I was; upload on every pause
     * and on exit; on open the newest copy first (this device's when it is the newest: uploaded and used); a badge on the icons".
     * flush(pid, timeout, cb): upload what changed here now (the cloud copy is read first, sync above: the newer online copy still wins);
     * game-host.js calls it at every pause of My PC's menu, main.js before leaving a game's page. One sync at a time (runSync).
     * Icons (desktop.js): gameStates(pid) = { <game id>: 'synced' | 'pending' | 'syncing' | 'new' } for the games with saves on this
     * profile; 'new' = progress that came from another device and was not opened here yet (arc_dev_acct_new, cleared by seen()). */
    var NEWK = 'arc_dev_acct_new', stateHooks = [], syncing = {}, waiters = null, stateTimer = 0;
    function newMap() { var m = Store.rawGet(NEWK); return m && typeof m === 'object' ? m : {}; }
    function saveNew(m) { try { localStorage.setItem(NEWK, JSON.stringify(m)); } catch (e) {} }
    function markNew(pid, games) {
        var m = newMap(), n = m[pid] || {}, any = false, tNow = Date.now();
        for (var g in games) { n[g] = tNow; any = true; }
        if (!any) return;
        m[pid] = n; saveNew(m); stateChanged();
        incoming(pid, Object.keys(games), false);
    }
    function seen(pid, g) {
        var m = newMap(), n = m[pid];
        if (!n || !n[g]) return;
        delete n[g];
        if (Object.keys(n).length) m[pid] = n; else delete m[pid];
        saveNew(m); stateChanged();
    }
    function stateChanged() {
        clearTimeout(stateTimer);
        stateTimer = setTimeout(function () { for (var i = 0; i < stateHooks.length; i++) try { stateHooks[i](); } catch (e) {} }, 60);
    }
    function gameStates(pid) {
        var out = {};
        if (!signedIn(pid)) return out;
        var pre = prefix(pid), parts = getParts(pid), n = newMap()[pid] || {}, m, k;
        try {
            for (var i = 0; i < localStorage.length; i++) {
                k = localStorage.key(i);
                if (k && k.indexOf(pre) === 0 && (m = GAME_KEY.exec(k.slice(pre.length))) && !RESERVED.test(m[2])) out[m[1]] = 'synced';
            }
        } catch (e) {}
        for (k in n) out[k] = 'new';
        for (k in parts.g) out[k] = syncing[pid] ? 'syncing' : 'pending';
        return out;
    }
    /* A game open on the game page while its online copy changes (owner request 2026-12-09, build 217): its saves are already in the
     * game's memory, so newer online progress cannot just be put under it. incoming(pid, games, late): newer online progress of
     * these games arrived (late: it was found after the game opened and NOT applied). main.js offers to restart the game with it;
     * useOnline() then puts the account's copy of that game here (this device's is kept in Earlier copies). */
    var inHooks = [], holdG = {};
    // this page holds a game's saves back (neither uploaded nor replaced) while the player has the choice (main.js)
    function hold(gid, on) { if (on) holdG[gid] = 1; else delete holdG[gid]; }
    function upParts(pid) { var p = getParts(pid); for (var g in holdG) delete p.g[g]; return p; }
    // reads the account's copy without changing anything here: tells incoming(..., late) about games changed online since
    // this device's copy (the game page, at every pause of My PC's menu and back from the background). cb() when answered / timeout
    function peek(pid, timeout, cb) {
        cb = cb || function () {};
        var done = false, tm = setTimeout(end, timeout || 4000);
        function end() { if (done) return; done = true; clearTimeout(tm); cb(); }
        if (!signedIn(pid)) return end();
        sync(pid, end, function () { return true; });
    }
    function incoming(pid, games, late) { for (var i = 0; i < inHooks.length; i++) try { inHooks[i](pid, games, !!late); } catch (e) {} }
    function lateCheck(pid, data) {
        var cloud = keysOf(data) || {}, local = snapshot(pid), seen = {}, out = [];
        for (var k in cloud) {
            var w = partOf(k);
            if (!w || !w.g || seen[w.g]) continue;
            seen[w.g] = 1;
            if (stampOf(data, w) > baseOf(pid, w) && !same(pick(local, w), pick(cloud, w))) out.push(w.g);
        }
        if (out.length) incoming(pid, out, true);
    }
    // the account's copy of one game, now, over this device's (cb(ok)); this device's version is kept in Earlier copies
    function useOnline(pid, gid, cb) {
        cb = cb || function () {};
        var s = sec(pid);
        if (!s || !s.uid) return cb(false);
        token(pid, function (err, t) {
            if (err) return cb(false);
            Cloud.get('players/' + s.uid, 8000, function (e2, data) {
                var w = { g: gid }, cv = !e2 && data ? pick(keysOf(data) || {}, w) : null;
                if (!cv) return cb(false);
                var lv = pick(snapshot(pid), w), pre = prefix(pid), k;
                if (lv && !same(lv, cv)) keepCopy(pid, w, lv, stampOf(data, w), 'here');
                try {
                    for (k in (lv || {})) if (!(k in cv)) localStorage.removeItem(pre + k);
                    for (k in cv) if (okKey(k, cv[k])) localStorage.setItem(pre + k, cv[k]);
                    localStorage.setItem('arc_dev_backup_dirty', '1');
                } catch (e3) {}
                var parts = getParts(pid);
                delete parts.g[gid];
                setParts(pid, parts);
                setBase(pid, nameOf(w), null);
                stateChanged();
                cb(true);
            }, t);
        });
    }

    // one sync at a time; a call meanwhile waits for it (and its callback says how that one ended)
    function runSync(pid, cb) {
        if (waiters) { waiters.push(cb); return; }
        waiters = [cb];
        syncing[pid] = 1; stateChanged();
        sync(pid, function (err) {
            var w = waiters; waiters = null;
            delete syncing[pid]; stateChanged();
            for (var i = 0; i < w.length; i++) try { w[i](err || null); } catch (e) {}
        });
    }
    function pending(pid) { var p = getParts(pid); return !!(dirtyMap()[pid] || Object.keys(p.g).length || Object.keys(p.s).length); }
    // cb(ok): true = nothing of this device waits for the cloud any more; past timeout cb(false) and the upload goes on
    function flush(pid, timeout, cb) {
        cb = cb || function () {};
        if (!signedIn(pid)) return cb(false);
        if (!pending(pid)) return cb(true);
        var done = false, tm = timeout ? setTimeout(function () { end(false); }, timeout) : 0;
        function end(v) { if (done) return; done = true; clearTimeout(tm); cb(v); }
        runSync(pid, function (err) {
            if (!err && pending(pid)) return runSync(pid, function (e2) { end(!e2 && !pending(pid)); });       // changed while it uploaded
            end(!err && !pending(pid));
        });
    }

    /* ---------------- the account flows ---------------- */
    function link(pid, user, pw, r) {
        var salt = newSalt();
        setSec(pid, { uid: r.localId, rt: r.refreshToken, s: salt, h: verifier(pw, salt), at: 0 });
        remember(pid, r);
        Profiles.setAccount(pid, user);
    }
    function findUid(uid) { var m = all(); for (var pid in m) if (m[pid].uid === uid && Profiles.find(pid)) return pid; return null; }
    function findUser(user) { var l = Profiles.list(); for (var i = 0; i < l.length; i++) if (l[i].user === user) return l[i].id; return null; }

    function signUp(user, pw, pid, cb) {
        user = clean(user);
        if (!validName(user)) return cb('invalid');
        if (String(pw).length < 6) return cb('weak');
        if (!pid && Profiles.list().length >= Profiles.MAX) return cb('full');
        auth('signUp', { email: email(user), password: pw }, function (err, r) {
            if (err) return cb(err);
            var p = pid ? Profiles.find(pid) : Profiles.create(user);
            if (!p) return cb('full');
            if (pid && !p.name) Profiles.rename(p.id, user);
            link(p.id, user, pw, r);
            upload(p.id, function () { cb(null, p.id); });
        });
    }

    function signIn(user, pw, cb) {
        user = clean(user);
        if (!validName(user)) return cb('wrong');
        auth('signInWithPassword', { email: email(user), password: pw }, function (err, r) {
            if (err) return cb(err);
            var pid = findUid(r.localId) || findUser(user), fresh = !pid;
            if (fresh) {
                if (Profiles.list().length >= Profiles.MAX) return cb('full');
                pid = Profiles.create(user).id;
            }
            var before = sec(pid);
            link(pid, user, pw, r);
            if (before && before.uid === r.localId) { var s = sec(pid); s.at = ms(before.at); setSec(pid, s); }
            // the account's copy first (it wins over this device's, which is kept when it differs), then what is only here goes up
            sync(pid, function () { cb(null, pid); });
        });
    }

    // the password of a profile: this device's copy first (works offline), then Firebase (changed elsewhere)
    function check(pid, pw, cb) {
        var s = sec(pid), p = Profiles.find(pid);
        if (s && s.h && s.s && verifier(pw, s.s) === s.h) return cb(true);
        if (!p || !p.user) return cb(false, 'wrong');
        auth('signInWithPassword', { email: email(p.user), password: pw }, function (err, r) {
            if (err) return cb(false, err === 'offline' && s && s.h ? 'wrong' : err);
            var keep = s && s.uid === r.localId ? ms(s.at) : 0;
            link(pid, p.user, pw, r);
            var n = sec(pid); n.at = keep; setSec(pid, n);
            cb(true);
        });
    }

    function changePassword(pid, old, pw, cb) {
        var p = Profiles.find(pid);
        if (!p || !p.user) return cb('signedout');
        if (String(pw).length < 6) return cb('weak');
        auth('signInWithPassword', { email: email(p.user), password: old }, function (err, r) {
            if (err) return cb(err);
            auth('update', { idToken: r.idToken, password: pw }, function (e2, r2) {
                if (e2) return cb(e2);
                var keep = ms((sec(pid) || {}).at);
                link(pid, p.user, pw, { localId: r.localId, refreshToken: r2.refreshToken || r.refreshToken, idToken: r2.idToken || r.idToken, expiresIn: r2.expiresIn });
                var n = sec(pid); n.at = keep; setSec(pid, n);
                cb(null);
            });
        });
    }

    // this device forgets the account (the profile and the cloud copy stay)
    function forget(pid) { setSec(pid, null); setDirty(pid, 0); delete tokens[pid]; }

    function isAccount(pid) { var p = Profiles.find(pid); return !!(p && p.user); }
    function signedIn(pid) { var s = sec(pid); return !!(s && s.uid && s.rt); }
    // "Ask for the password" for this profile (needs an account)
    function asks(pid) { var p = Profiles.find(pid); return !!(p && p.user && p.ask); }

    // this page's session already passed the password (switching profile, or the start screen)
    var UNLOCK = 'mypc_unlocked';
    function unlocked(pid) { try { return sessionStorage.getItem(UNLOCK) === pid; } catch (e) { return false; } }
    function unlock(pid) { try { sessionStorage.setItem(UNLOCK, pid); } catch (e) {} }

    return {
        signUp: signUp, signIn: signIn, check: check, changePassword: changePassword, forget: forget,
        pull: pull, upload: upload, sync: sync, flush: flush, gameStates: gameStates, seen: seen, onState: function (fn) { stateHooks.push(fn); }, start: start, copies: copies, restore: restore, dropCopy: dropCopy,
        onReplaced: function (fn) { prevHooks.push(fn); }, onIncoming: function (fn) { inHooks.push(fn); }, useOnline: useOnline, hold: hold, peek: peek, isAccount: isAccount, signedIn: signedIn, asks: asks,
        unlocked: unlocked, unlock: unlock, validName: validName, clean: clean,
        token: token, uid: function (pid) { var s = sec(pid); return s && s.uid && s.rt ? s.uid : ''; }, _sha256: sha256, _secrets: all
    };
})();
