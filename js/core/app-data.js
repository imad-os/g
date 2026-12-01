/* Each installed app's own data folder on a USB drive: <drive>/MyPC/Data/<id>/ (owner request 2026-12-01, SDK API 28, MyPC.files).
 *
 * The app sees ONLY that folder, as "/": every path it gives is read inside it ("/saves/slot1.json", "saves/slot1.json" and
 * "./saves/slot1.json" are the same file) and every path it gets back starts at "/". It never learns the drive or the real path.
 * ".." anywhere, names starting with a dot, names a USB drive (FAT32 / exFAT / NTFS) does not accept and control characters are
 * refused (bad-request), so nothing outside the folder can be named; error messages never carry the real path.
 * The app's code is next to it in MyPC/Apps/<id> (js/core/app-usb.js); the app's data folder is never touched by updates or by
 * removing the saved copy. No permission prompt: the folder is the app's own (like MyPC.save).
 *
 * Which drive: the one that already has MyPC/Data/<id>, else the one with the app's copy in MyPC/Apps/<id>, else the one with
 * the most room. Kept 10 s per app (an app reading many files does not ask the drives every time).
 *
 *   AppData.run(appId, op, args, cb(err, result))
 *     'info'   -> { drive, free, total }                         (free / total 0 = the TV did not say)
 *     'list'   { path }                -> [{ name, path, dir, size }]   folders first; a folder not made yet = []
 *     'stat'   { path }                -> { exists, dir, size, path }
 *     'read'   { path, start, end }    -> { buf: ArrayBuffer, size }    16 MB at most per call (start / end in bytes, end included)
 *     'write'  { path, data, append }  -> { name, path, dir: false, size }   data = ArrayBuffer (16 MB at most per call); the
 *                                         missing folders are made; append adds to the end (a new file when there is none)
 *     'mkdir'  { path }                -> { name, path, dir: true, size: 0 }   with any missing parent
 *     'remove' { path }                -> true     a file, or a folder with everything in it; "/" itself cannot be removed
 *   Errors { code, message }: nousb (no USB drive plugged in), unsupported (not a TV), bad-request, not-found, exists (a file is
 *   where a folder should be, or the other way), too-big, full, perm, io. */
var AppData = (function () {
    'use strict';

    var ROOT = 'MyPC/Data', APPS = 'MyPC/Apps', MAX = 16 * 1024 * 1024, KEEP = 10000;
    var picked = {};            // app id -> { at, base, drive }

    function err(code, message) { return { code: code, message: message || code }; }
    function later(fn) { setTimeout(fn, 0); }
    function safeId(id) { return UsbFs.safeName(String(id).replace(/^app-/, '')); }

    // the app's path -> the list of names under its folder, or null (refused)
    function parts(p) {
        if (p === undefined || p === null || p === '') p = '/';
        if (typeof p !== 'string' || p.length > 1000 || /[\u0000-\u001f\u007f]/.test(p)) return null;
        var out = [], raw = p.replace(/\\/g, '/').split('/');
        for (var i = 0; i < raw.length; i++) {
            var s = raw[i];
            if (!s || s === '.') continue;
            if (s === '..' || s.charAt(0) === '.' || UsbFs.safeName(s) !== s) return null;
            out.push(s);
        }
        return out.length > 32 ? null : out;
    }
    function bad(p) { return err('bad-request', 'Not a path of this app\'s folder: ' + String(p).slice(0, 120) + ' (no "..", no names starting with a dot, no \\ / : * ? " < > |).'); }
    function vpath(ps) { return '/' + ps.join('/'); }
    // an error from the drive, with the real folder taken out of its message
    function clean(e, base) {
        e = e || err('io');
        var m = String(e.message || e.code || '');
        if (base) m = m.split(base).join('');
        m = m.replace(/\/opt\/media\/[^\s'"]*/g, '').replace(/\/(?:mnt|media|storage)\/[^\s'"]*/g, '');
        return err(e.code || 'io', m || e.code);
    }

    function pick(id, cb) {
        var p = picked[id];
        if (p && Date.now() - p.at < KEEP) return later(function () { cb(null, p); });
        UsbFs.drives(function (e, ds) {
            if (e) return cb(e);
            if (!ds || !ds.length) return cb(err('nousb', 'No USB drive is plugged into the TV.'));
            var sid = safeId(id), i = 0, withApp = null;
            (function look() {
                if (i >= ds.length) {
                    var d = withApp || ds.slice().sort(function (x, y) { return (y.free || 0) - (x.free || 0); })[0];
                    return done(d);
                }
                var d0 = ds[i++];
                UsbFs.stat(d0.path + '/' + ROOT + '/' + sid, function (e1, s) {
                    if (!e1 && s.exists && s.dir) return done(d0);
                    if (withApp) return look();
                    UsbFs.stat(d0.path + '/' + APPS + '/' + sid, function (e2, s2) { if (!e2 && s2.exists && s2.dir) withApp = d0; look(); });
                });
            })();
            function done(d) {
                picked[id] = { at: Date.now(), base: d.path + '/' + ROOT + '/' + sid, drive: d.name, free: d.free || 0, total: d.total || 0 };
                cb(null, picked[id]);
            }
        });
    }

    function run(appId, op, args, cb) {
        var a = args && typeof args === 'object' ? args : {};
        if (typeof UsbFs === 'undefined' || !UsbFs.supported()) return later(function () { cb(err('unsupported', 'This device has no USB drives (only a TV has them).')); });
        if (!appId) return later(function () { cb(err('bad-request', 'No app.')); });
        var ps = op === 'info' ? [] : parts(a.path);
        if (!ps) return later(function () { cb(bad(a.path)); });
        pick(appId, function (e, where) {
            if (e) return cb(clean(e));
            var base = where.base, real = ps.length ? base + '/' + ps.join('/') : base, vp = vpath(ps);
            function fail(x) { if (x && (x.code === 'gone')) delete picked[appId]; cb(clean(x, base)); }
            switch (op) {
                case 'info':
                    return cb(null, { drive: where.drive, free: where.free, total: where.total });
                case 'list':
                    return UsbFs.stat(real, function (x, s) {
                        if (x) return fail(x);
                        if (!s.exists) return ps.length ? fail(err('not-found', 'Not found: ' + vp)) : cb(null, []);
                        if (!s.dir) return fail(err('exists', 'Not a folder: ' + vp));
                        UsbFs.list(real, function (x2, items) {
                            if (x2) return fail(x2);
                            cb(null, items.map(function (it) { return { name: it.name, path: vpath(ps.concat(it.name)), dir: !!it.dir, size: it.dir ? 0 : +it.size || 0 }; }));
                        });
                    });
                case 'stat':
                    return UsbFs.stat(real, function (x, s) {
                        if (x) return fail(x);
                        if (!ps.length) return cb(null, { exists: true, dir: true, size: 0, path: '/' });
                        cb(null, { exists: !!s.exists, dir: !!s.dir, size: s.exists && !s.dir ? s.size : 0, path: vp });
                    });
                case 'read':
                    if (!ps.length) return fail(err('exists', 'Not a file: /'));
                    return UsbFs.stat(real, function (x, s) {
                        if (x) return fail(x);
                        if (!s.exists) return fail(err('not-found', 'Not found: ' + vp));
                        if (s.dir) return fail(err('exists', 'Not a file: ' + vp));
                        var at = Math.max(0, Math.floor(+a.start || 0)), end = a.end === undefined || a.end === null ? s.size - 1 : Math.min(s.size - 1, Math.floor(+a.end));
                        if (at >= s.size || end < at) return cb(null, { buf: new ArrayBuffer(0), size: s.size });
                        if (end - at + 1 > MAX) return fail(err('too-big', 'Read 16 MB at most at a time (give start and end).'));
                        UsbFs.read(real, at, end - at + 1, function (x2, u8) {
                            if (x2) return fail(x2);
                            cb(null, { buf: u8.byteOffset === 0 && u8.byteLength === u8.buffer.byteLength ? u8.buffer : u8.slice().buffer, size: s.size });
                        });
                    });
                case 'write':
                    if (!ps.length) return fail(err('exists', 'Not a file: /'));
                    var data = a.data;
                    if (data instanceof ArrayBuffer) data = new Uint8Array(data);
                    else if (data && data.buffer instanceof ArrayBuffer && typeof data.byteLength === 'number') data = new Uint8Array(data.buffer, data.byteOffset || 0, data.byteLength);
                    else if (typeof data === 'string') data = new TextEncoder().encode(data);
                    else return fail(err('bad-request', 'Give the data as text, an ArrayBuffer or a typed array.'));
                    if (data.length > MAX) return fail(err('too-big', 'Write 16 MB at most at a time (then append).'));
                    return UsbFs.stat(real, function (x, s) {
                        if (x) return fail(x);
                        if (s.exists && s.dir) return fail(err('exists', 'A folder has this name: ' + vp));
                        UsbFs.mkdir(UsbFs.parent(real), function (x2) {
                            if (x2) return fail(x2.code === 'exists' ? err('exists', 'A file is where a folder should be: ' + vp) : x2);
                            UsbFs.writer(real, !!a.append && s.exists, function (x3, w) {
                                if (x3) return fail(x3);
                                w.write(data, function (x4) {
                                    w.close(function () {
                                        if (x4) return fail(x4);
                                        UsbFs.stat(real, function (x5, s5) { cb(null, { name: ps[ps.length - 1], path: vp, dir: false, size: !x5 && s5 ? s5.size : data.length }); });
                                    });
                                });
                            });
                        });
                    });
                case 'mkdir':
                    return UsbFs.mkdir(real, function (x) {
                        if (x) return fail(x.code === 'exists' ? err('exists', 'A file has this name: ' + vp) : x);
                        cb(null, { name: ps.length ? ps[ps.length - 1] : '', path: vp, dir: true, size: 0 });
                    });
                case 'remove':
                    if (!ps.length) return fail(err('bad-request', 'The app\'s folder itself cannot be removed: remove what is in it.'));
                    return UsbFs.stat(real, function (x, s) {
                        if (x) return fail(x);
                        if (!s.exists) return fail(err('not-found', 'Not found: ' + vp));
                        UsbFs.removeAny(real, function (x2) { if (x2) return fail(x2); cb(null, true); });
                    });
            }
            cb(err('bad-request', 'Unknown files operation ' + op + '.'));
        });
    }

    return { run: run, ROOT: ROOT, _parts: parts, forget: function () { picked = {}; } };
})();
if (typeof module !== 'undefined') module.exports = AppData;
