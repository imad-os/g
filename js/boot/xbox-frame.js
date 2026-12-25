/* My PC on an Xbox (Microsoft Edge), owner request 2026-12-22, build 220. Loaded by index.html before js/boot/loader.js.
 *
 * Why a frame: a page that goes to another address leaves full screen, and My PC loads a new page every time a game opens or
 * closes (?play=, ?from=, see CLAUDE.md "Two pages"). So on an Xbox the page Edge opened stays where it is and only holds one
 * frame of the same size; My PC runs inside it and changes page there. Full screen is asked for THIS page (js/core/xbox.js),
 * so it stays on until the player leaves it.
 *
 * Which device it is (build 222): Edge on an Xbox no longer always says so (the owner's One X, 2026-12-25: no "Xbox" in its name, no
 * gamepadInputEmulation), so the player can say it: arc_dev_xbox = "1" on this device (js/core/xbox.js, the same test there).
 *
 * Does nothing on TVs, phones and computers, and inside the frame itself. window.MYPC_XBOX = true / false forces it (tests). */
(function () {
    'use strict';
    var nav = window.navigator, told = null;
    try { told = localStorage.getItem('arc_dev_xbox'); } catch (e0) {}
    var xbox = window.MYPC_XBOX !== undefined ? !!window.MYPC_XBOX
        : /\bXbox\b/i.test(nav.userAgent || '') || 'gamepadInputEmulation' in nav || told === '1';       // that property exists only in Edge on Xbox
    if (!xbox || window.top !== window.self || !/^https?:$/.test(location.protocol)) return;

    window.MYPC_SHELL = true;                      // js/boot/loader.js: nothing to load here
    var path = location.pathname, q = location.search.replace(/^\?/, ''), hash = location.hash;
    try { if ('gamepadInputEmulation' in nav) nav.gamepadInputEmulation = 'gamepad'; } catch (e) {}

    var splash = document.getElementById('boot-splash');
    if (splash) splash.parentNode.removeChild(splash);             // the frame shows its own
    var f = document.createElement('iframe');
    f.id = 'mypc-frame';
    f.title = 'My PC';
    f.setAttribute('allow', 'autoplay; fullscreen; gamepad; microphone; camera; screen-wake-lock; clipboard-read; clipboard-write; encrypted-media; picture-in-picture');
    f.setAttribute('allowfullscreen', '');
    f.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;border:0;background:#000';
    // xb=1: never the exact address of the page around it (browsers refuse a page inside itself)
    f.src = path + '?xb=1' + (q ? '&' + q : '') + hash;
    document.body.appendChild(f);
    // ?pair=, ?sendto=... are used once: not again when the player reloads
    if (q) { try { history.replaceState(null, '', path); } catch (e1) {} }

    function child() { try { return f.contentWindow; } catch (e) { return null; } }
    // keys only reach the page that has the focus: it always goes to My PC
    function give() { try { f.contentWindow.focus(); } catch (e) {} }
    f.addEventListener('load', give);
    window.addEventListener('focus', function () { setTimeout(give, 0); });
    function key(e) {
        var c = child();
        give();
        try { if (c && c.Input) c.Input.onKey(e, e.type === 'keydown'); } catch (x) {}
    }
    document.addEventListener('keydown', key);
    document.addEventListener('keyup', key);

    // kept over My PC's page changes, for js/core/xbox.js: the history steps it added (B as the browser's Back), and until when
    // B is the browser's again ("Exit")
    window.MyPCShell = { steps: 0, freeUntil: 0 };
})();
