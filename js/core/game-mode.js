/* The TV's Game Mode (owner request 2026-11-28, package 3.2.0).
 * Samsung lets an app use the TV's Game Mode (low latency picture, like a console on HDMI) with ONE line in config.xml:
 *   <tizen:metadata key="http://samsung.com/tv/metadata/use.game.mode" value="true"/>
 * (developer.samsung.com, Smart TV > Cloud Gaming > "Implementing a web app": public, no privilege, 2022 and newer TVs,
 * Web Engine M85+). There is NO JavaScript call to switch it on or off while the app runs, so it is a fact of the installed
 * package, for the whole of My PC, not a setting: Control Panel > Gaming only tells what this TV has (GameMode.status()).
 *   'on'      = a Samsung TV from 2022 or newer (Tizen 6.5+) running package 3.2.0 or newer
 *   'package' = the package is older than 3.2.0: install the new .wgt
 *   'tv'      = a Samsung TV older than 2022
 *   'none'    = not a TV (browser, phone app) */
var GameMode = (function () {
    'use strict';
    var PKG = [3, 2, 0];
    function pkgVersion() {
        try { return String(tizen.application.getAppInfo().version || ''); } catch (e) { return ''; }
    }
    function newer(v, min) {
        var p = String(v).split('.'), i, a;
        for (i = 0; i < min.length; i++) { a = parseInt(p[i], 10) || 0; if (a !== min[i]) return a > min[i]; }
        return true;
    }
    function platform() {
        try { return parseFloat(tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')) || 0; } catch (e) { return 0; }
    }
    // the installed package's own metadata (owner report 2026-11-29: "Game Mode does nothing"): true / false, or null when the TV
    // can not tell. This is what the TV reads at launch, so it beats the version number (Apps2Samsung or an old .wgt may lack it).
    var KEY = 'http://samsung.com/tv/metadata/use.game.mode';
    function hasKey() {
        try {
            var id = tizen.application.getCurrentApplication().appInfo.id, md = tizen.application.getAppMetaData(id) || [], i;
            for (i = 0; i < md.length; i++) if (md[i] && md[i].key === KEY) return String(md[i].value).toLowerCase() === 'true';
            return false;
        } catch (e) { return null; }
    }
    function status() {
        if (!window.tizen) return 'none';
        var pv = platform();
        if (pv && pv < 6.5) return 'tv';
        var k = hasKey();
        if (k === false) return 'package';
        var v = pkgVersion();
        if (k === null && v && !newer(v, PKG)) return 'package';
        return 'on';
    }
    // shown under the row: the installed package and the TV's Tizen version, so the owner can tell which one he runs
    function details() {
        var v = pkgVersion(), pv = platform();
        return (v ? 'My PC ' + v : '') + (pv ? (v ? ' · ' : '') + 'Tizen ' + pv : '');
    }

    /* ---------- the Game Mode stream (owner request 2026-11-29, build 199: "make it start Game Mode as soon as My PC starts") ----------
     * The key alone did nothing on imad's TV (package 3.2.0 installed). Samsung's guide says "Game mode uses WebRTC to enable Web
     * applications to implement low-latency streaming": the TV's game path is a WebRTC video in a <video>, which is what GeForce NOW
     * plays. So My PC plays one itself, from its own start: a loopback pair of RTCPeerConnections in the page (nothing leaves the TV,
     * no server), a canvas that barely changes (15 fps, one 8 px square moves), one silent audio track so the <video> holds the single
     * audio + single video track the guide asks for, and the guide's `a=imageattr` lines (FHD / UHD panel) on the offer. The <video>
     * is 2 x 2 px in the bottom right corner, nearly transparent. Tracks are disabled while My PC is hidden (the guide's multitasking
     * rule), and the stream stops while the TV's own player (webapis.avplay: MyMusic, MyVideos, video apps) is open, since both use
     * the TV's video decoder. Switch: Control Panel > Gaming > Game Mode (TV-wide `arc_dev_gamemode`, on by default).
     * Not proven on a real TV: Samsung documents no way to read the TV's picture mode, so the row only says whether the stream plays. */
    var PREF = 'arc_dev_gamemode';
    var st = { state: 'off', why: '' }, live = null, hooks = [], avBusy = false, patched = false;
    function enabled() { var v = Store.rawGet(PREF); return v !== false; }
    function setEnabled(v) { Store.rawSet(PREF, !!v); if (v) start(); else stop(); }
    function set(state, why) { st = { state: state, why: why || '' }; for (var i = 0; i < hooks.length; i++) { try { hooks[i](st); } catch (e) {} } }
    // only where the installed package really carries the key (tests: window.MYPC_GM_FORCE)
    function want() { return enabled() && ((status() === 'on' && hasKey() === true) || window.MYPC_GM_FORCE === true) && !avBusy; }
    function uhd() { try { return !!webapis.productinfo.isUdPanelSupported(); } catch (e) { return false; } }
    function imageattr(sdp) {
        var big = uhd(), attr = '[x=[960:' + (big ? 3840 : 1920) + '],y=[540:' + (big ? 2160 : 1080) + '],fps=[60:60]]';
        var out = [], lines = String(sdp).split(/\r\n/), inVideo = false, i, m;
        for (i = 0; i < lines.length; i++) {
            if (/^m=/.test(lines[i])) inVideo = /^m=video/.test(lines[i]);
            if (/^a=imageattr:/.test(lines[i])) continue;
            out.push(lines[i]);
            if (inVideo && (m = /^a=rtpmap:(\d+) (VP8|VP9|H264)\//i.exec(lines[i]))) out.push('a=imageattr:' + m[1] + ' send ' + attr);
        }
        return out.join('\r\n');
    }
    function stop() {
        var l = live; live = null;
        if (l) {
            clearInterval(l.timer); clearTimeout(l.check);
            try { l.pc1.close(); } catch (e) {} try { l.pc2.close(); } catch (e2) {}
            try { l.src.getTracks().forEach(function (t) { t.stop(); }); } catch (e3) {}
            try { if (l.ac) l.ac.close(); } catch (e4) {}
            if (l.video) { try { l.video.srcObject = null; } catch (e5) {} if (l.video.parentNode) l.video.parentNode.removeChild(l.video); }
        }
        if (st.state !== 'failed') set(avBusy && enabled() ? 'paused' : 'off');
    }
    function fail(why) { stop(); set('failed', String(why && (why.message || why.name) || why || '').slice(0, 80)); }
    function start() {
        if (live || !want()) return;
        if (typeof RTCPeerConnection === 'undefined') return set('failed', 'no WebRTC');
        set('starting');
        var l = live = { n: 0 };
        try {
            var cv = document.createElement('canvas'); cv.width = 960; cv.height = 540;
            var g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 960, 540);
            if (!cv.captureStream) throw new Error('no captureStream');
            l.src = cv.captureStream(15);
            l.timer = setInterval(function () {            // one small square moves: a real frame for the encoder, almost no work
                var x = (l.n++ % 60) * 16; g.fillStyle = '#000'; g.fillRect(0, 0, 960, 8); g.fillStyle = '#010101'; g.fillRect(x, 0, 8, 8);
            }, 66);
            try {                                          // the guide's "single audio track": silence, never heard
                var AC = window.AudioContext || window.webkitAudioContext;
                if (AC) {
                    l.ac = new AC(); var gain = l.ac.createGain(); gain.gain.value = 0; var osc = l.ac.createOscillator();
                    var dst = l.ac.createMediaStreamDestination(); osc.connect(gain); gain.connect(dst); osc.start();
                    dst.stream.getAudioTracks().forEach(function (t) { l.src.addTrack(t); });
                }
            } catch (e) {}
            l.pc1 = new RTCPeerConnection(); l.pc2 = new RTCPeerConnection();
            l.pc1.onicecandidate = function (e) { if (e.candidate && live === l) l.pc2.addIceCandidate(e.candidate).catch(function () {}); };
            l.pc2.onicecandidate = function (e) { if (e.candidate && live === l) l.pc1.addIceCandidate(e.candidate).catch(function () {}); };
            var got = new MediaStream();
            l.pc2.ontrack = function (e) {
                if (live !== l) return;
                got.addTrack(e.track);
                if (!l.video) {
                    var v = l.video = document.createElement('video');
                    v.muted = true; v.autoplay = true; v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true'); v.id = 'gm-stream';
                    v.style.cssText = 'position:fixed;right:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:0';
                    v.srcObject = got; document.body.appendChild(v);
                    var p = v.play(); if (p && p.catch) p.catch(function () {});
                }
            };
            l.src.getTracks().forEach(function (t) {
                if (t.kind === 'video') { try { t.contentHint = 'detail'; } catch (e) {} }
                var snd = l.pc1.addTrack(t, l.src);
                if (t.kind === 'video') l.vsnd = snd;
            });
            l.pc1.createOffer().then(function (o) { return l.pc1.setLocalDescription(o).then(function () { return o; }); })
                .then(function (o) { return l.pc2.setRemoteDescription({ type: 'offer', sdp: imageattr(o.sdp) }); })
                .then(function () { return l.pc2.createAnswer(); })
                .then(function (a) { return l.pc2.setLocalDescription(a).then(function () { return l.pc1.setRemoteDescription(a); }); })
                .then(function () {                        // keep 960 x 540 (the guide's minimum): never scaled down to save bits
                    try {
                        var p = l.vsnd.getParameters(); p.degradationPreference = 'maintain-resolution';
                        if (p.encodings && p.encodings[0]) { p.encodings[0].scaleResolutionDownBy = 1; p.encodings[0].maxBitrate = 2000000; }
                        return l.vsnd.setParameters(p).catch(function () {});
                    } catch (e) {}
                })
                .catch(function (e) { if (live === l) fail(e); });
            l.check = setTimeout(function () {             // playing = the <video> has a picture and its time moves
                if (live !== l) return;
                var v = l.video, t0 = v ? v.currentTime : 0;
                setTimeout(function () {
                    if (live !== l) return;
                    if (v && v.videoWidth > 0 && v.currentTime > t0) set('playing'); else fail(v ? 'no picture' : 'no video track');
                }, 1500);
            }, 3000);
        } catch (e) { fail(e); }
    }
    function visible(on) {
        if (!live || !live.src) return;
        try { live.src.getTracks().forEach(function (t) { t.enabled = on; }); } catch (e) {}
    }
    function patchAv() {                                   // the TV's own player wants the decoder: the stream waits for it
        if (patched || typeof webapis === 'undefined' || !webapis.avplay) return;
        patched = true;
        var av = webapis.avplay, open = av.open, close = av.close;
        try {
            av.open = function () { avBusy = true; stop(); return open.apply(av, arguments); };
            av.close = function () { var r = close.apply(av, arguments); avBusy = false; setTimeout(start, 500); return r; };
        } catch (e) {}
    }
    function init() {
        patchAv();
        document.addEventListener('visibilitychange', function () { visible(!document.hidden); });
        if (enabled()) setTimeout(start, 400);             // as soon as My PC is up, on the desktop and on a game's page
    }
    function stream() { return st; }
    function onChange(fn) { hooks.push(fn); }

    return { status: status, hasKey: hasKey, details: details, pkgVersion: pkgVersion, _newer: newer, _imageattr: imageattr,
        init: init, start: start, stop: stop, enabled: enabled, setEnabled: setEnabled, stream: stream, onChange: onChange };
})();
