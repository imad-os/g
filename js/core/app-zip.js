/* A zip on a USB drive unpacked into a folder of the same drive (owner request 2026-12-01: big apps and games ship a zip
 * in a GitHub release, "zip": true in their mypc-app.json; js/core/app-usb.js downloads it next to the copy and calls this).
 *
 * Plain zip (PKZIP 2.0): files stored (method 0) or deflated (method 8, unpacked with the engine's DecompressionStream
 * 'deflate-raw', Chrome 103+; every supported TV has it). No zip64 (the zip stays under 4 GB; app copies are 1 GB at most),
 * no encryption. Read from the drive 1 MB at a time, written 1 MB at a time: a 200 MB game never sits in memory.
 * Every file is checked (size + CRC-32) before the next one; a bad file = the whole copy fails (app-usb.js then never
 * switches to it). Names: '\' = '/', a leading './' or '/' is dropped, anything with '..' is refused, dot files and
 * __MACOSX/ are left out. When every file sits in one top folder (the folder itself was zipped: "quest/index.html"), that
 * folder is dropped, so the app's entry ends at the top of the copy.
 *
 *   AppZip.entries(zipPath, cb(err, { list: [{ p, method, csize, size, crc, at, flags }], prefix }))
 *   AppZip.extract(zipPath, destDir, { entry, stop(), gap(fn), progress(n compressed bytes), keepPrefix }, cb(err, { files: [{ p, size }], bytes }))
 *     keepPrefix: names kept exactly as zipped (a patch of fast updates: its files may all sit in one folder, js/...)
 *   AppZip.crc32(u8, crc?) */
var AppZip = (function () {
    'use strict';

    var CHUNK = 1024 * 1024, MAX_FILES = 4000, MAX_BYTES = 1024 * 1024 * 1024;
    function err(code, message) { return { code: code, message: message || code }; }
    function later(fn) { setTimeout(fn, 0); }

    var TABLE = null;
    function crc32(u8, crc) {
        if (!TABLE) {
            TABLE = new Int32Array(256);
            for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TABLE[n] = c; }
        }
        var x = (crc === undefined ? 0 : crc) ^ -1;
        for (var i = 0; i < u8.length; i++) x = TABLE[(x ^ u8[i]) & 255] ^ (x >>> 8);
        return (x ^ -1) >>> 0;
    }

    function read(p, at, len) {
        return new Promise(function (ok, no) {
            UsbFs.read(p, at, len, function (e, u8) {
                if (e) return no(e);
                if (!u8 || u8.length !== len) return no(err('bad', 'The zip is shorter than it says: ' + p));
                ok(u8);
            });
        });
    }
    function size(p) { return new Promise(function (ok, no) { UsbFs.stat(p, function (e, s) { if (e || !s.exists || s.dir) return no(e || err('gone', 'No zip: ' + p)); ok(s.size); }); }); }
    function mkdirs(p) { return new Promise(function (ok, no) { UsbFs.mkdir(p, function (e) { if (e) no(e); else ok(); }); }); }
    function openW(p) { return new Promise(function (ok, no) { UsbFs.writer(p, false, function (e, w) { if (e) no(e); else ok(w); }); }); }
    function write(w, u8) { return new Promise(function (ok, no) { w.write(u8, function (e) { if (e) no(e); else ok(); }); }); }
    function close(w) { return new Promise(function (ok) { w.close(function () { ok(); }); }); }
    function u16(b, o) { return b[o] | (b[o + 1] << 8); }
    function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }
    function utf8(b) { try { return new TextDecoder('utf-8').decode(b); } catch (e) { var s = ''; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); return s; } }

    // the clean name inside the copy, or '' for what is left out; null = refused (a name that climbs out of the folder)
    function clean(name) {
        var n = String(name).replace(/\\/g, '/').replace(/^(\.\/)+/, '').replace(/^\/+/, '');
        if (!n) return '';
        var parts = n.split('/');
        for (var i = 0; i < parts.length; i++) if (parts[i] === '..') return null;
        if (/^__MACOSX\//.test(n)) return '';
        return n;
    }

    async function listOf(zipPath, keepPrefix) {
        var total = await size(zipPath);
        if (total < 22) throw err('bad', 'Not a zip file.');
        var tail = Math.min(total, 22 + 65535), b = await read(zipPath, total - tail, tail), at = -1;
        for (var i = b.length - 22; i >= 0; i--) if (b[i] === 0x50 && b[i + 1] === 0x4b && b[i + 2] === 5 && b[i + 3] === 6) { at = i; break; }
        if (at < 0) throw err('bad', 'Not a zip file (no end record).');
        var count = u16(b, at + 10), cdSize = u32(b, at + 12), cdAt = u32(b, at + 16);
        if (count === 0xFFFF || cdSize === 0xFFFFFFFF || cdAt === 0xFFFFFFFF) throw err('bad', 'Zip64 files are not supported: keep the zip under 4 GB.');
        if (count > MAX_FILES) throw err('too-big', count + ' files in the zip (' + MAX_FILES + ' at most).');
        if (cdAt + cdSize > total) throw err('bad', 'The zip is cut short.');
        var cd = await read(zipPath, cdAt, cdSize), o = 0, list = [], bytes = 0;
        for (var k = 0; k < count; k++) {
            if (o + 46 > cd.length || u32(cd, o) !== 0x02014b50) throw err('bad', 'Broken zip directory.');
            var flags = u16(cd, o + 8), method = u16(cd, o + 10), crc = u32(cd, o + 16), csize = u32(cd, o + 20), usize = u32(cd, o + 24);
            var nl = u16(cd, o + 28), xl = u16(cd, o + 30), cl = u16(cd, o + 32), lo = u32(cd, o + 42);
            var raw = utf8(cd.subarray(o + 46, o + 46 + nl));
            o += 46 + nl + xl + cl;
            if (/\/$/.test(raw.replace(/\\/g, '/'))) continue;                           // a folder: made with its files
            var p = clean(raw);
            if (p === null) throw err('bad', 'A file in the zip points outside its folder: ' + raw);
            if (!p) continue;
            if (flags & 1) throw err('bad', 'Encrypted zips are not supported.');
            if (method !== 0 && method !== 8) throw err('bad', 'Zip method ' + method + ' is not supported (use stored or deflate): ' + p);
            if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF) throw err('bad', 'Zip64 files are not supported.');
            list.push({ p: p, method: method, csize: csize, size: usize, crc: crc, at: lo, flags: flags });
            bytes += usize;
            if (bytes > MAX_BYTES) throw err('too-big', Math.round(bytes / 1048576) + ' MB unpacked (1 GB at most).');
        }
        // the zipped folder itself ("quest/index.html", "quest/js/..."): its name is dropped
        var prefix = '';
        if (list.length && !keepPrefix) {
            var first = list[0].p.split('/')[0] + '/';
            if (list[0].p.indexOf('/') > 0 && list.every(function (f) { return f.p.indexOf(first) === 0; })) prefix = first;
        }
        if (prefix) list.forEach(function (f) { f.p = f.p.slice(prefix.length); });
        // dot files are left out (as for apps saved file by file); their folder name may be a dot folder too
        list = list.filter(function (f) { return !/(^|\/)\./.test(f.p); });
        return { list: list, prefix: prefix, zipSize: total };
    }

    async function unpack(zipPath, destDir, f, o) {
        var lh = await read(zipPath, f.at, 30);
        if (u32(lh, 0) !== 0x04034b50) throw err('bad', 'Broken zip entry: ' + f.p);
        var from = f.at + 30 + u16(lh, 26) + u16(lh, 28), dest = destDir + '/' + f.p.split('/').map(UsbFs.safeName).join('/');
        await mkdirs(UsbFs.parent(dest));
        var w = await openW(dest), crc = 0, out = 0, buf = [], bufN = 0;
        async function flush() {
            if (!bufN) return;
            var u8 = buf.length === 1 ? buf[0] : new Uint8Array(bufN), x = 0;
            if (buf.length > 1) buf.forEach(function (c) { u8.set(c, x); x += c.length; });
            buf = []; bufN = 0;
            await write(w, u8);
        }
        async function emit(u8) {
            crc = crc32(u8, crc); out += u8.length;
            if (out > f.size) throw err('bad', 'A file in the zip is bigger than it says: ' + f.p);
            buf.push(u8); bufN += u8.length;
            if (bufN >= CHUNK) await flush();
        }
        function pause() { return new Promise(function (ok) { o.gap(ok); }); }
        try {
            var at = 0;
            if (f.method === 0) {
                while (at < f.csize) {
                    if (o.stop()) throw err('stopped');
                    var n = Math.min(CHUNK, f.csize - at);
                    await emit(await read(zipPath, from + at, n));
                    at += n; o.progress(n);
                    await pause();
                }
            } else {
                if (typeof DecompressionStream !== 'function') throw err('unsupported', 'This TV cannot unpack deflated zips.');
                var ds = new DecompressionStream('deflate-raw'), dw = ds.writable.getWriter(), dr = ds.readable.getReader();
                var pumping = (async function () {
                    for (;;) { var r = await dr.read(); if (r.done) return; await emit(r.value instanceof Uint8Array ? r.value : new Uint8Array(r.value)); }
                })();
                pumping.catch(function () {});
                // the writing side waits while nothing reads: a failure while writing the file must not leave it waiting forever
                var broke = pumping.then(function () { return new Promise(function () {}); });
                broke.catch(function () {});
                try {
                    while (at < f.csize) {
                        if (o.stop()) throw err('stopped');
                        var m = Math.min(CHUNK, f.csize - at);
                        var piece = await read(zipPath, from + at, m);
                        await Promise.race([dw.write(piece), broke]);
                        at += m; o.progress(m);
                        await pause();
                    }
                    await Promise.race([dw.close(), pumping]);
                } catch (e) { try { dw.abort(e); } catch (x) {} throw e; }
                try { await pumping; } catch (e2) { throw e2 && e2.code ? e2 : err('bad', 'Broken deflate data: ' + f.p); }
            }
            await flush();
        } finally { await close(w); }
        if (out !== f.size) throw err('bad', 'Wrong size after unpacking: ' + f.p);
        if (crc !== f.crc) throw err('bad', 'Wrong checksum after unpacking: ' + f.p);
    }

    function entries(zipPath, cb) { listOf(zipPath).then(function (r) { cb(null, r); }, function (e) { cb(e && e.code ? e : err('bad', String(e && e.message || e))); }); }

    function extract(zipPath, destDir, opts, cb) {
        var o = {
            stop: opts && opts.stop || function () { return false; },
            gap: opts && opts.gap || later,
            progress: opts && opts.progress || function () {}
        };
        (async function () {
            var z = await listOf(zipPath, !!(opts && opts.keepPrefix));
            var entry = opts && opts.entry;
            if (entry && !z.list.some(function (f) { return f.p === entry; })) throw err('bad', 'The zip has no ' + entry + ' at its top (zip the app\'s root folder).');
            await mkdirs(destDir);
            for (var i = 0; i < z.list.length; i++) {
                if (o.stop()) throw err('stopped');
                await unpack(zipPath, destDir, z.list[i], o);
            }
            return { files: z.list.map(function (f) { return { p: f.p, size: f.size }; }), bytes: z.list.reduce(function (s, f) { return s + f.size; }, 0) };
        })().then(function (r) { cb(null, r); }, function (e) { cb(e && e.code ? e : err('bad', String(e && e.message || e))); });
    }

    return { entries: entries, extract: extract, crc32: crc32 };
})();
if (typeof module !== 'undefined') module.exports = AppZip;
