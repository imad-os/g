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
    return { status: status, hasKey: hasKey, details: details, pkgVersion: pkgVersion, _newer: newer };
})();
