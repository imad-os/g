/* USB drives and hard disks plugged into the TV, for copying files (js/core/copy-jobs.js) and for apps (MyPC.usb, API 16).
 * Tizen filesystem API: privileges filesystem.read / filesystem.write / externalstorage (package 1.6.0 and newer).
 * Paths are real paths like /opt/media/USBDriveA1/Photos; only paths inside a plugged drive are accepted (inside()).
 * Reading reuses MyMusic's reader (MusicSrc.read); the drives are MusicSrc.drives (same firmware quirks).
 *
 *   UsbFs.supported()
 *   UsbFs.drives(cb)               cb(err, [{ path, name, free, total }])   bytes; 0 = the TV did not say
 *   UsbFs.list(path, cb)           cb(err, [{ name, path, dir, size }])     folders first, natural order, hidden / system entries left out
 *   UsbFs.stat(path, cb)           cb(err, { exists, dir, size })
 *   UsbFs.mkdir(path, cb)          the folder and any missing parent (already there is fine)
 *   UsbFs.read(path, at, len, cb)  cb(err, Uint8Array)
 *   UsbFs.writer(path, append, cb) cb(err, { write(u8, cb), close(cb) })     append false: a new (or emptied) file
 *   UsbFs.remove(path, cb)         a file
 *   UsbFs.removeAny(path, cb)      a file, or a folder with everything in it (MyPC.usb.remove); never a whole drive
 *   UsbFs.rename(path, newName, cb) a file or folder gets a new name in the same folder (MyPC/apps -> MyPC/Apps)
 *   UsbFs.moveInto(path, dir, cb)  a folder moved into another folder, keeping its name
 *   UsbFs.safeName(name)           a name FAT32 / exFAT / NTFS accept
 *   UsbFs.inside(path)             true when the path is inside a drive of the last drives() answer (no "..")
 * Errors { code, message }: perm (no privilege: older package), gone (not there / drive removed), full, too-big (FAT32: 4 GB
 * per file), io, unsupported, bad-request. */
var UsbFs = (function () {
    'use strict';

    var SKIP = /^(\.|\$recycle\.bin$|system volume information$|lost\+found$|found\.\d+$)/i;
    var FAT_MAX = 4294967295;
    // names that are files for sure (no "is it a folder?" call for them): video, sound, pictures, subtitles, documents, archives
    var FILE_EXT = /\.(mp4|m4v|mkv|avi|mov|wmv|asf|ts|m2ts|mts|mpg|mpeg|vob|flv|webm|3gp|divx|ogv|rmvb|tp|trp|mp3|m4a|aac|flac|wav|ogg|opus|wma|jpe?g|png|gif|webp|bmp|heic|srt|vtt|ass|ssa|sub|idx|nfo|txt|pdf|docx?|xlsx?|pptx?|zip|rar|7z|apk|exe|iso)$/i;
    var known = [];          // the drive paths of the last drives() answer

    function err(code, message) { return { code: code, message: message || code }; }
    function tz() { return typeof tizen !== 'undefined' && tizen.filesystem ? tizen.filesystem : null; }
    function later(fn) { setTimeout(fn, 0); }
    function tzErr(e) {
        var n = (e && (e.name || e.type)) || '', m = (e && e.message) || String(e || '');
        if (/Security/i.test(n)) return err('perm', 'This TV package cannot use USB drives (it needs My PC 1.6.0 or newer).');
        if (/NotFound/i.test(n)) return err('gone', 'Not found: the USB drive may have been removed.');
        if (/Quota|no space|ENOSPC|full/i.test(n + ' ' + m)) return err('full', 'The USB drive is full.');
        return err('io', m || 'The USB drive could not be used.');
    }
    function base(p) { var i = String(p).lastIndexOf('/'); return i >= 0 ? p.slice(i + 1) : p; }
    function parent(p) { var i = String(p).lastIndexOf('/'); return i > 0 ? p.slice(0, i) : p; }
    function join(a, b) { return a.charAt(a.length - 1) === '/' ? a + b : a + '/' + b; }
    function supported() { return !!tz(); }

    var collator = null;
    try { collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); } catch (e) {}
    function byName(a, b) {
        if (a.dir !== b.dir) return a.dir ? -1 : 1;
        return collator ? collator.compare(a.name, b.name) : (a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1);
    }

    function clean(p) {
        p = String(p || '').replace(/\/+$/, '');
        if (!p || p.charAt(0) !== '/' || /(^|\/)\.\.?(\/|$)/.test(p) || /[\u0000]/.test(p)) return '';
        return p.replace(/\/{2,}/g, '/');
    }
    function inside(p) {
        p = clean(p);
        if (!p) return false;
        for (var i = 0; i < known.length; i++) if (p === known[i] || p.indexOf(known[i] + '/') === 0) return true;
        return false;
    }

    // FAT32 / exFAT / NTFS: no \ / : * ? " < > | or control characters, no dot / space at the end, no DOS device names
    function safeName(n) {
        n = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/, '').trim();
        if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = '_' + n;
        if (n.length > 200) {
            var dot = n.lastIndexOf('.'), ext = dot > 0 && n.length - dot <= 10 ? n.slice(dot) : '';
            n = n.slice(0, 200 - ext.length) + ext;
        }
        return n || '_';
    }

    // how much is free: the TV says it per storage unit (systeminfo STORAGE); matched only when there is one USB unit
    function space(cb) {
        try {
            tizen.systeminfo.getPropertyValueArray('STORAGE', function (units) {
                var usb = (units || []).filter(function (u) { return u && /USB|MMC|EXTERNAL/i.test(u.type || '') || (u && u.isRemovable); });
                cb(usb.length === 1 ? { free: +usb[0].availableCapacity || 0, total: +usb[0].capacity || 0 } : null);
            }, function () { cb(null); });
        } catch (e) { cb(null); }
    }
    function drives(cb) {
        if (!tz() || typeof MusicSrc === 'undefined') { known = []; return later(function () { cb(null, []); }); }
        MusicSrc.drives(function (e, list) {
            list = list || [];
            known = list.map(function (d) { return clean(d.p); }).filter(Boolean);
            if (!list.length) return cb(e && e.code === 'perm' ? e : null, []);
            space(function (sp) {
                cb(null, list.map(function (d) { return { path: clean(d.p), name: d.n, free: sp && list.length === 1 ? sp.free : 0, total: sp && list.length === 1 ? sp.total : 0 }; }));
            });
        });
    }

    function sizeOf(fs, p) {
        var fh = null;
        try { fh = fs.openFile(p, 'r'); var n = fh.seek(0, 'END'); try { fh.close(); } catch (x) {} return n >= 0 ? n : 0; }
        catch (e) { try { if (fh) fh.close(); } catch (x2) {} return -1; }
    }
    function list(path, cb) {
        var fs = tz(), p = clean(path);
        if (!fs) return later(function () { cb(err('unsupported', 'No USB drives here.')); });
        if (!p) return later(function () { cb(err('bad-request', 'Not a folder of a USB drive.')); });
        function old(e0) {
            if (!fs.resolve) return cb(e0 || err('unsupported'));
            try {
                fs.resolve(p, function (d) {
                    d.listFiles(function (files) {
                        var out = [];
                        for (var i = 0; i < files.length; i++) if (!SKIP.test(files[i].name)) out.push({ name: files[i].name, path: join(p, files[i].name), dir: !!files[i].isDirectory, size: files[i].isDirectory ? 0 : (+files[i].fileSize || 0) });
                        cb(null, out.sort(byName));
                    }, function (e) { cb(tzErr(e)); });
                }, function (e) { cb(e0 || tzErr(e)); }, 'r');
            } catch (e) { cb(e0 || tzErr(e)); }
        }
        if (!fs.listDirectory) return old();
        // each entry costs calls that wait for the drive (is it a folder? how big?): a few at a time, then the TV breathes, so a folder of
        // 500 films never stops My PC (and the film playing from the same drive) for seconds; a name with a file extension is a file
        try {
            fs.listDirectory(p, function (names) {
                var out = [], i = 0;
                (function slice() {
                    var t0 = Date.now();
                    for (; i < names.length; i++) {
                        if (Date.now() - t0 > 12) return setTimeout(slice, 4);
                        if (SKIP.test(names[i])) continue;
                        var q = join(p, names[i]), dir = false;
                        if (!FILE_EXT.test(names[i])) { try { dir = fs.isDirectory(q); } catch (x) { continue; } }
                        out.push({ name: names[i], path: q, dir: !!dir, size: dir ? 0 : Math.max(0, sizeOf(fs, q)) });
                    }
                    cb(null, out.sort(byName));
                })();
            }, function (e) { old(tzErr(e)); });
        } catch (e) { old(tzErr(e)); }
    }
    function stat(path, cb) {
        var fs = tz(), p = clean(path);
        if (!fs) return later(function () { cb(err('unsupported', 'No USB drives here.')); });
        if (!p) return later(function () { cb(err('bad-request', 'Not a path of a USB drive.')); });
        if (fs.isDirectory) {
            var dir;
            try { dir = fs.isDirectory(p); } catch (e) { return later(function () { cb(null, { exists: false, dir: false, size: 0 }); }); }
            var n = dir ? 0 : sizeOf(fs, p);
            return later(function () { cb(null, { exists: true, dir: !!dir, size: Math.max(0, n) }); });
        }
        try {
            fs.resolve(p, function (f) { cb(null, { exists: true, dir: !!f.isDirectory, size: f.isDirectory ? 0 : (+f.fileSize || 0) }); },
                       function (e) { var x = tzErr(e); if (x.code === 'gone') cb(null, { exists: false, dir: false, size: 0 }); else cb(x); }, 'r');
        } catch (e) { var x = tzErr(e); later(function () { if (x.code === 'gone') cb(null, { exists: false, dir: false, size: 0 }); else cb(x); }); }
    }
    function mkdir(path, cb) {
        var fs = tz(), p = clean(path);
        if (!fs) return later(function () { cb(err('unsupported', 'No USB drives here.')); });
        if (!p) return later(function () { cb(err('bad-request', 'Not a path of a USB drive.')); });
        stat(p, function (e, st) {
            if (e) return cb(e);
            if (st.exists) return cb(st.dir ? null : err('exists', 'A file has this name: ' + base(p)));
            if (fs.createDirectory) {
                try { return fs.createDirectory(p, true, function () { cb(null); }, function (x) { cb(tzErr(x)); }); } catch (x) { if (!fs.resolve) return cb(tzErr(x)); }
            }
            // the older File API: one level at a time
            mkdir(parent(p), function (e2) {
                if (e2) return cb(e2);
                try {
                    fs.resolve(parent(p), function (d) {
                        try { d.createDirectory(base(p)); cb(null); } catch (x) { cb(tzErr(x)); }
                    }, function (x) { cb(tzErr(x)); }, 'rw');
                } catch (x) { cb(tzErr(x)); }
            });
        });
    }
    function read(path, at, len, cb) {
        var p = clean(path);
        if (!p || typeof MusicSrc === 'undefined') return later(function () { cb(err('bad-request', 'Not a file of a USB drive.')); });
        MusicSrc.read({ s: 'usb', p: p, n: base(p) }, at, len, function (e, d) { cb(e, e ? null : (d instanceof Uint8Array ? d : new Uint8Array(d || 0))); });
    }

    function b64(u8) {
        var s = '';
        for (var i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
        return btoa(s);
    }
    // Tizen's writeData turns every byte into a string one by one on the page's own thread before it reaches the drive: a 4 MB
    // piece froze My PC for seconds and a 4 MB file took minutes (imad 2026-11-20). writeString with 'iso-8859-1' takes the same bytes
    // as one string built 32 KB at a time (one char = one byte). Checked once on the drive (256 bytes, every value written and read
    // back): a TV where it does not give the same bytes keeps writeData (arc_dev_usbw = 'data'). Pieces go 1 MB at a time with a
    // pause between them, so the remote keeps answering during a copy.
    var SLICE = 1024 * 1024, GAP = 15, W_KEY = 'arc_dev_usbw';
    function latin1(u8) {
        var s = '';
        for (var i = 0; i < u8.length; i += 32768) s += String.fromCharCode.apply(null, u8.subarray(i, i + 32768));
        return s;
    }
    function strOk(fs, dir) {
        var v = null;
        try { v = localStorage.getItem(W_KEY); } catch (e) {}
        if (v === 'str') return true;
        if (v === 'data') return false;
        var t = join(dir, '.mypc-w' + Date.now().toString(36)), ok = false, h = null;
        try {
            var ref = new Uint8Array(256);
            for (var i = 0; i < 256; i++) ref[i] = i;
            h = fs.openFile(t, 'w');
            if (!h.writeString) throw new Error('no writeString');
            h.writeString(latin1(ref), 'iso-8859-1');
            h.close(); h = null;
            h = fs.openFile(t, 'r');
            var back = h.readData(256);
            h.close(); h = null;
            ok = !!back && back.length === 256;
            for (var j = 0; ok && j < 256; j++) if (back[j] !== j) ok = false;
        } catch (e2) { ok = false; }
        try { if (h) h.close(); } catch (e3) {}
        try { if (fs.deleteFile) fs.deleteFile(t, function () {}, function () {}); } catch (e4) {}
        try { localStorage.setItem(W_KEY, ok ? 'str' : 'data'); } catch (e5) {}
        return ok;
    }
    function writer(path, append, cb) {
        var fs = tz(), p = clean(path);
        if (!fs) return later(function () { cb(err('unsupported', 'No USB drives here.')); });
        if (!p) return later(function () { cb(err('bad-request', 'Not a path of a USB drive.')); });
        var written = append && fs.openFile ? Math.max(0, sizeOf(fs, p)) : 0;
        // FAT32 refuses a file past 4 GB: say so instead of a plain write error
        function wErr(x, n) { var e = tzErr(x); if (e.code !== 'gone' && e.code !== 'perm' && written + (n || 0) > FAT_MAX) e = err('too-big', 'This USB drive (FAT32) cannot hold a file bigger than 4 GB. Format it as exFAT to copy it.'); return e; }
        if (fs.openFile) {
            var fh = null;
            try { fh = fs.openFile(p, append ? 'a' : 'w'); } catch (x) { if (!fs.resolve) return later(function () { cb(tzErr(x)); }); fh = null; }
            if (fh) {
                var useStr = !!(fh.writeStringNonBlocking || fh.writeString) && strOk(fs, parent(p));
                // a write still running when the copy is paused / stopped lands anyway: close() waits for it, so the next run
                // (which goes on from the file's real size) never sees a size that grows behind its back
                var busy = 0, onIdle = null;
                var settled = function () { busy--; if (!busy && onIdle) { var f = onIdle; onIdle = null; f(); } };
                var closeNow = function (done) {
                    try {
                        if (fh.closeNonBlocking) return fh.closeNonBlocking(function () { if (done) done(null); }, function (x) { if (done) done(tzErr(x)); });
                        fh.close();
                    } catch (x) {}
                    if (done) later(function () { done(null); });
                };
                return later(function () {
                    cb(null, {
                        write: function (all, done) {
                            var off = 0;
                            (function slice() {
                                if (off >= all.length) return done(null);
                                var u8 = all.subarray(off, Math.min(all.length, off + SLICE));
                                function ok() { written += u8.length; off += u8.length; settled(); if (off >= all.length) done(null); else setTimeout(slice, GAP); }
                                function bad(x) { settled(); done(wErr(x, u8.length)); }
                                try {
                                    busy++;
                                    if (useStr && fh.writeStringNonBlocking) fh.writeStringNonBlocking(latin1(u8), ok, bad, 'iso-8859-1');
                                    else if (useStr) { fh.writeString(latin1(u8), 'iso-8859-1'); later(ok); }
                                    else if (fh.writeDataNonBlocking) fh.writeDataNonBlocking(u8, ok, bad);
                                    else { fh.writeData(u8); later(ok); }
                                } catch (x) { if (busy) settled(); var e = wErr(x, u8.length); later(function () { done(e); }); }
                            })();
                        },
                        close: function (done) {
                            if (!busy) return closeNow(done);
                            // a write that never answers (drive pulled out) must not hold the copies forever
                            var t = setTimeout(function () { if (onIdle) { onIdle = null; closeNow(done); } }, 60000);
                            onIdle = function () { clearTimeout(t); closeNow(done); };
                        }
                    });
                });
            }
        }
        // the older File API: a FileStream (bytes as base64, much faster than a plain array)
        function open(f) {
            f.openStream(append ? 'a' : 'w', function (st) {
                cb(null, {
                    write: function (u8, done) {
                        try { st.writeBase64(b64(u8)); written += u8.length; later(function () { done(null); }); }
                        catch (x) { var e = wErr(x, u8.length); later(function () { done(e); }); }
                    },
                    close: function (done) { try { st.close(); } catch (x) {} if (done) later(function () { done(null); }); }
                });
            }, function (x) { cb(tzErr(x)); });
        }
        try {
            fs.resolve(parent(p), function (d) {
                var f = null;
                try { f = d.resolve(base(p)); } catch (x) { f = null; }
                if (!f) { try { f = d.createFile(base(p)); } catch (x2) { return cb(tzErr(x2)); } }
                open(f);
            }, function (x) { cb(tzErr(x)); }, 'rw');
        } catch (x) { later(function () { cb(tzErr(x)); }); }
    }
    function remove(path, cb) {
        var fs = tz(), p = clean(path);
        cb = cb || function () {};
        if (!fs || !p) return later(function () { cb(err('bad-request')); });
        try {
            if (fs.deleteFile) return fs.deleteFile(p, function () { cb(null); }, function (x) { cb(tzErr(x)); });
            fs.resolve(parent(p), function (d) { d.deleteFile(p, function () { cb(null); }, function (x) { cb(tzErr(x)); }); }, function (x) { cb(tzErr(x)); }, 'rw');
        } catch (x) { later(function () { cb(tzErr(x)); }); }
    }

    // MyPC.usb.remove (API 25): a file, or a folder with everything in it. Never a drive itself (its top folder).
    function removeAny(path, cb) {
        var fs = tz(), p = clean(path);
        cb = cb || function () {};
        // a folder with everything in it: only inside a plugged drive, whoever asks (MyPC.usb.remove, MyPC.files, AppUsb)
        if (!fs || !p || !inside(p)) return later(function () { cb(err('bad-request', 'Not a path of a USB drive.')); });
        for (var i = 0; i < known.length; i++) if (p === known[i]) return later(function () { cb(err('bad-request', 'A whole USB drive cannot be deleted.')); });
        stat(p, function (e, st) {
            if (e) return cb(e);
            if (!st.exists) return cb(err('not-found', 'Not found: ' + base(p)));
            if (!st.dir) return remove(p, cb);
            try {
                if (fs.deleteDirectory) return fs.deleteDirectory(p, true, function () { cb(null); }, function (x) { cb(tzErr(x)); });
                fs.resolve(parent(p), function (d) { d.deleteDirectory(p, true, function () { cb(null); }, function (x) { cb(tzErr(x)); }); }, function (x) { cb(tzErr(x)); }, 'rw');
            } catch (x) { later(function () { cb(tzErr(x)); }); }
        });
    }

    // a new name in the same folder (Tizen 5.0+ rename, else the older File API's moveTo). Never a drive itself.
    function rename(path, newName, cb) {
        var fs = tz(), p = clean(path), n = String(newName || '');
        cb = cb || function () {};
        if (!fs || !p || !n || n !== safeName(n) || /^\.\.?$/.test(n)) return later(function () { cb(err('bad-request')); });
        for (var i = 0; i < known.length; i++) if (p === known[i]) return later(function () { cb(err('bad-request', 'A whole USB drive cannot be renamed.')); });
        var q = join(parent(p), n);
        try {
            if (fs.rename) return fs.rename(p, n, function () { cb(null); }, function (x) { cb(tzErr(x)); });
            fs.resolve(parent(p), function (d) { d.moveTo(p, q, false, function () { cb(null); }, function (x) { cb(tzErr(x)); }); }, function (x) { cb(tzErr(x)); }, 'rw');
        } catch (x) { later(function () { cb(tzErr(x)); }); }
    }
    // a folder moved into the folder dir (its name kept): Tizen 5.0+ moveDirectory, else moveTo with the whole new path
    function moveInto(path, dir, cb) {
        var fs = tz(), p = clean(path), d0 = clean(dir);
        cb = cb || function () {};
        if (!fs || !p || !d0) return later(function () { cb(err('bad-request')); });
        try {
            if (fs.moveDirectory) return fs.moveDirectory(p, d0, false, function () { cb(null); }, function (x) { cb(tzErr(x)); });
            fs.resolve(parent(p), function (d) { d.moveTo(p, join(d0, base(p)), false, function () { cb(null); }, function (x) { cb(tzErr(x)); }); }, function (x) { cb(tzErr(x)); }, 'rw');
        } catch (x) { later(function () { cb(tzErr(x)); }); }
    }

    return { supported: supported, drives: drives, list: list, stat: stat, mkdir: mkdir, read: read, writer: writer, remove: remove, removeAny: removeAny, rename: rename, moveInto: moveInto,
             safeName: safeName, inside: inside, join: join, base: base, parent: parent, FAT_MAX: FAT_MAX };
})();
if (typeof module !== 'undefined') module.exports = UsbFs;
