/* MusicApi: MyMusic's songs, playlists and radio stations for installed apps and games (MyPC.music, SDK API 27, owner request
 * 2026-11-30: "a game that plays music and radio stations while driving: list the playlists and favourite stations, play them,
 * never load any UI, JSON only, the game shows its own controls").
 *
 * NO screen of MyMusic opens: the player is the same one that already plays under a game (js/core/music.js, started on the game
 * page by main.js startGame with Music.init({ resume, lite }): Samsung's AVPlay first, hardware decoding, nothing drawn, no tag
 * reading). This file only turns the profile's data into plain JSON (no paths, no Drive ids, no stream addresses) and the app's
 * commands into Music calls. Glue: js/launcher/bridges.js ('music'); SDK side: MyPC.music in sdk/mypc-sdk.js; docs: GUIDE.md section 25.
 *
 *   MusicApi.run(op, args, cb)     cb(err, result): err = { code, message }; every result is JSON (no functions, no ArrayBuffers)
 *     'state'                      -> state (below)
 *     'playlists'                  -> [{ id, name, kind: 'songs' | 'folder', count (songs; null for a folder: read when played), at }]
 *     'tracks' { list }            -> [track]  the songs of a playlist (a folder playlist is read now, kept 5 min)
 *     'stations' { which }         -> [station]  which = 'favs' (default) | 'recent' | 'mine' (added by hand)
 *     'queue'                      -> { at, list: [track] }  what plays now, in play order (at = the one playing)
 *     'play' { list, index, shuffle, restart } | { station, which, restart } | {}    a playlist (from its song index) / a station
 *                                  (its list is the queue: next / prev = the next station) / {} = play on   -> state
 *                                  The list / station already in the player goes on where it is (no second start) unless restart.
 *     'pause' | 'toggle' | 'next' | 'prev' | 'stop' -> state      'seek' { pos } | 'seekBy' { by } (seconds) -> state
 *     'shuffle' { on } | 'repeat' { mode: 'off' | 'all' | 'one' } -> state
 *   MusicApi.watch(fn) -> off()    fn(state, why) after each change of the player (at most every 150 ms; not the time: read
 *                                  state.pos + (Date.now() - state.ts) / 1000 while state.playing && !state.loading)
 *   MusicApi.quiet(on)             a game controls the music: no "cannot be played" card of My PC over it (state.error says it)
 *
 * track:   { title, artist, album, dur (s, 0 = not known yet), source: 'usb' | 'gd' | 'loc' | 'lan' | 'radio', live }
 * station: { id, name, genres, languages, country, logo, bitrate, codec, hls, own, works: 'ok' | 'bad' | 'no' | '' }
 * state:   { has, playing, loading, live, title, artist, album, pos, dur, ts, index, count, shuffle, repeat, error,
 *            from: { kind: 'playlist' | 'radio' | 'folder' | 'queue', name, id }, station (when live), logo } */
var MusicApi = (function () {
    'use strict';

    var LISTS = 'music_lists', RECENT = 'music_recent', CACHE_MS = 5 * 60 * 1000, MAXT = 1000;
    var cache = {}, quietN = 0;

    function err(code, message) { return { code: code, message: message }; }
    function ready() {
        if (typeof Music === 'undefined') return false;
        Music.init({ lite: true });          // already done by the page (desktop or game page): nothing happens then
        return true;
    }
    function str(v, max) { return String(v === undefined || v === null ? '' : v).slice(0, max || 200); }
    function plainName(n) { return typeof MusicTags !== 'undefined' ? MusicTags.fromName(n).title || n : String(n || '').replace(/\.[a-z0-9]{2,5}$/i, ''); }

    /* ---------------- JSON shapes ---------------- */
    function track(e) {
        var live = !!(e && e.s === 'radio');
        return { title: str(e.t || (live ? e.n : plainName(e.n))), artist: str(e.a || (live ? e.g || '' : '')), album: str(e.b || ''), dur: +e.d || 0, source: str(e.s, 8), live: live };
    }
    function station(s) {
        return { id: str(s.p, 80), name: str(s.n, 80), genres: str(s.g), languages: str(s.l), country: str(s.cc, 4), logo: /^https?:\/\//i.test(s.i || '') ? str(s.i, 500) : '',
                 bitrate: +s.br || 0, codec: str(s.c, 12), hls: !!s.h, own: !!s.own, works: typeof Radio !== 'undefined' ? Radio.status(s) || '' : '' };
    }
    function fromOf(f, cur) {
        if (!f) return { kind: 'queue', name: '', id: '' };
        var l = String(f.list || '');
        if (f.s === 'radio' || /^radio:/.test(l)) return { kind: 'radio', name: str(f.n, 80), id: cur && cur.s === 'radio' ? str(cur.p, 80) : '' };
        if (l) return { kind: 'playlist', name: str(f.n, 80), id: l };
        if (f.p) return { kind: 'folder', name: str(f.n, 80), id: '' };
        return { kind: 'queue', name: str(f.n, 80), id: '' };
    }
    function state() {
        if (!ready()) return { has: false };
        var s = Music.state(), c = s.track;
        var o = { has: !!s.has, playing: !!s.playing, loading: !!s.loading, live: !!s.live, title: s.has ? str(s.title) : '', artist: str(s.artist), album: str(s.album),
                  pos: Math.round((s.pos || 0) * 10) / 10, dur: Math.round((s.dur || (c && c.d) || 0) * 10) / 10, ts: Date.now(), index: s.has ? s.at : -1, count: s.count || 0,
                  shuffle: !!s.shuffle, repeat: s.repeat || 'off', error: str(s.error, 300), from: fromOf(s.from, c), station: null, logo: '' };
        if (c && s.live) { o.station = station(c); o.logo = o.station.logo; }
        return o;
    }

    /* ---------------- the profile's playlists and stations (the same data as the MyMusic app) ---------------- */
    function lists() { var l = Store.get(LISTS, []); return Array.isArray(l) ? l : []; }
    function listById(id) { var l = lists(); for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
    function playlists() {
        return lists().map(function (p) {
            return { id: str(p.id, 40), name: str(p.n, 60), kind: p.dir ? 'folder' : 'songs', count: p.dir ? (cache[p.id] ? cache[p.id].tracks.length : null) : (p.tracks || []).length, at: +p.at || 0 };
        });
    }
    // the songs of a playlist; a folder playlist is read (sub-folders too when MyMusic's setting says so), kept 5 min
    function songsOf(p, cb) {
        if (!p.dir) return cb(null, (p.tracks || []).filter(function (e) { return e && e.s && e.p; }).slice(0, MAXT));
        var c = cache[p.id];
        if (c && Date.now() - c.at < CACHE_MS) return cb(null, c.tracks);
        var done = function (e, l) {
            if (e) return cb(e);
            cache[p.id] = { at: Date.now(), tracks: (l || []).slice(0, MAXT) };
            cb(null, cache[p.id].tracks);
        };
        if (typeof MusicSrc === 'undefined') return cb(err('unsupported', 'This My PC cannot read music folders.'));
        if (Music.prefs().sub) MusicSrc.walk(p.dir, MAXT, done);
        else MusicSrc.list(p.dir, function (e, r) { done(e, r ? r.tracks : []); });
    }
    function readErr(e) {
        var c = e && e.code;
        if (c === 'noconfig' || c === 'nouser' || c === 'reauth') return err('signed-out', 'This playlist is on Google Drive and Google asks to sign in (Control Panel > Google Drive).');
        if (c === 'gone') return err('gone', 'The folder of this playlist is not there any more (a USB drive unplugged?).');
        if (c === 'network' || c === 'timeout') return err('network', 'No internet: the playlist could not be read.');
        return err('failed', 'The playlist could not be read' + (e && e.message ? ' (' + str(e.message, 160) + ')' : '') + '.');
    }
    function stationList(which) {
        if (typeof Radio === 'undefined') return [];
        var l = which === 'recent' ? Radio.recent() : which === 'mine' ? Radio.custom() : Radio.favs();
        return l.filter(function (s) { return s && s.p && s.u; });
    }
    function addRecent(name, id) {
        var r = Store.get(RECENT, []);
        r = (Array.isArray(r) ? r : []).filter(function (x) { return x.list !== id; });
        r.unshift({ n: name, list: id });
        Store.set(RECENT, r.slice(0, 8));
    }

    /* ---------------- commands ---------------- */
    function run(op, a, cb) {
        a = a && typeof a === 'object' ? a : {};
        if (!ready()) return cb(err('unsupported', 'This My PC has no music player.'));
        switch (op) {
            case 'state': return cb(null, state());
            case 'playlists': return cb(null, playlists());
            case 'stations': {
                var w = a.which === 'recent' || a.which === 'mine' ? a.which : 'favs';
                return cb(null, stationList(w).map(station));
            }
            case 'queue': {
                var qq = Music.queue(), out = [];
                for (var i = 0; i < qq.order.length; i++) { var e = qq.list[qq.order[i]]; if (e) out.push(track(e)); }
                return cb(null, { at: qq.list.length ? qq.at : -1, list: out });
            }
            case 'tracks': {
                var p = listById(String(a.list || ''));
                if (!p) return cb(err('not-found', 'No playlist has this id. Read MyPC.music.playlists() again.'));
                return songsOf(p, function (e, l) { cb(e ? readErr(e) : null, e ? null : l.map(track)); });
            }
            case 'play': return play(a, cb);
            case 'pause': Music.pause(); break;
            case 'toggle': Music.toggle(); break;
            case 'next': Music.next(); break;
            case 'prev': Music.prev(); break;
            case 'stop': Music.stop(); break;
            case 'seek': if (!isFinite(+a.pos)) return cb(err('bad-request', 'seek needs a position in seconds.')); Music.seek(+a.pos); break;
            case 'seekBy': if (!isFinite(+a.by)) return cb(err('bad-request', 'seekBy needs seconds (negative = back).')); Music.seekBy(+a.by); break;
            case 'shuffle': Music.setShuffle(a.on !== false); break;
            case 'repeat': Music.setRepeat(a.mode); break;
            default: return cb(err('bad-request', 'Unknown music operation ' + op + '.'));
        }
        cb(null, state());
    }
    // the list / station asked for is the one already in the player (paused or playing): it goes on where it is, never a
    // second start of it (owner report 2026-11-30: pause, then play = two songs at once). restart: true starts it again.
    function resume(cb) { if (!Music.state().playing) Music.play(); cb(null, state()); }
    function play(a, cb) {
        var s0 = Music.state(), f0 = s0.from || {}, c0 = s0.track;
        if (a.station !== undefined && a.station !== null && a.station !== '' && a.restart !== true && c0 && c0.s === 'radio' && String(c0.p) === String(a.station)) return resume(cb);
        if (a.list !== undefined && a.list !== null && a.list !== '' && a.restart !== true && s0.has && f0.list === String(a.list) && (a.index === undefined || a.index === null) && a.shuffle !== true) return resume(cb);
        if (a.station !== undefined && a.station !== null && a.station !== '') {
            var which = a.which === 'recent' || a.which === 'mine' ? a.which : 'favs';
            var l = stationList(which), id = String(a.station), at = -1;
            for (var i = 0; i < l.length; i++) if (String(l[i].p) === id) { at = i; break; }
            if (at < 0) {
                // a station of another list of the profile (favourite, recent or added by hand): played alone
                ['favs', 'recent', 'mine'].some(function (w) { var x = stationList(w).filter(function (s) { return String(s.p) === id; })[0]; if (x) { l = [x]; at = 0; which = w; } return !!x; });
            }
            if (at < 0) return cb(err('not-found', 'No favourite, recent or own station has this id. Read MyPC.music.stations() again.'));
            if (Radio.status(l[at]) === 'no') return cb(err('unsupported', 'This device cannot play this station (its stream format).'));
            var name = I18n.t(which === 'recent' ? 'raRecent' : which === 'mine' ? 'raMine' : 'raFavs');
            Music.playList(l, at, { shuffle: false, from: { n: name, s: 'radio', p: '', list: 'radio:' + which } });
            Radio.played(l[at]);
            return cb(null, state());
        }
        if (a.list !== undefined && a.list !== null && a.list !== '') {
            var p = listById(String(a.list));
            if (!p) return cb(err('not-found', 'No playlist has this id. Read MyPC.music.playlists() again.'));
            return songsOf(p, function (e, tracks) {
                if (e) return cb(readErr(e));
                if (!tracks.length) return cb(err('empty', 'This playlist has no songs.'));
                var ix = a.index === undefined || a.index === null ? undefined : Math.max(0, Math.min(tracks.length - 1, Math.floor(+a.index) || 0));
                var sh = a.shuffle === true ? true : a.shuffle === false || ix !== undefined ? false : undefined;
                Music.playList(tracks, ix, { shuffle: sh, from: { n: p.n, s: p.dir ? p.dir.s : '', p: p.dir ? p.dir.p : '', list: p.id } });
                addRecent(p.n, p.id);
                cb(null, state());
            });
        }
        if (!Music.has()) return cb(err('empty', 'Nothing to play yet: start a playlist or a station.'));
        resume(cb);
    }

    /* ---------------- changes, for apps that watch ---------------- */
    function watch(fn) {
        if (!ready()) return function () {};
        var timer = 0, why = [];
        function flush() { timer = 0; var w = why.join(','); why = []; try { fn(state(), w); } catch (e) {} }
        function on(what) { if (why.indexOf(what) < 0) why.push(what); if (!timer) timer = setTimeout(flush, 150); }
        Music.onChange(on);
        return function () { Music.offChange(on); clearTimeout(timer); timer = 0; };
    }
    function quiet(on) { quietN = Math.max(0, quietN + (on ? 1 : -1)); if (Music.setQuiet) Music.setQuiet(quietN > 0); }

    return { run: run, state: state, watch: watch, quiet: quiet, _cache: cache };
})();
