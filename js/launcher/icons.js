/* Inline SVG icons for the desktop shell (no image files: nothing to download or decode).
 * Icons.svg(name) returns markup for a 48x48 icon; size it with CSS. Original simple shapes. */
var Icons = (function () {
    'use strict';

    var P = {
        // 4 rounded tiles with a soft blue gradient
        start: '<defs><linearGradient id="gS" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7fd3ff"/><stop offset="1" stop-color="#1f7ae0"/></linearGradient></defs>' +
               '<rect x="6" y="6" width="17" height="17" rx="4" fill="url(#gS)"/><rect x="25" y="6" width="17" height="17" rx="4" fill="url(#gS)"/>' +
               '<rect x="6" y="25" width="17" height="17" rx="4" fill="url(#gS)"/><rect x="25" y="25" width="17" height="17" rx="4" fill="url(#gS)"/>',
        // My PC mark: monitor with two windows (same as the app icon)
        mypc: '<defs><linearGradient id="gM" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fd0ff"/><stop offset="1" stop-color="#2f6bff"/></linearGradient></defs>' +
              '<rect x="4" y="6" width="40" height="27" rx="4" fill="none" stroke="url(#gM)" stroke-width="3"/><rect x="9" y="11" width="13" height="10" rx="2" fill="url(#gM)"/>' +
              '<rect x="25" y="11" width="14" height="10" rx="2" fill="url(#gM)" opacity=".7"/><rect x="9" y="24" width="30" height="4" rx="2" fill="url(#gM)" opacity=".45"/>' +
              '<rect x="20" y="34" width="8" height="4" fill="url(#gM)"/><rect x="14" y="39" width="20" height="3" rx="1.5" fill="url(#gM)"/>',
        explorer: '<path d="M4 13a4 4 0 0 1 4-4h11l4 4h17a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#e8a83a"/>' +
                  '<path d="M4 19a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#ffd36b"/><rect x="10" y="31" width="28" height="4" rx="2" fill="#3d9be9"/>',
        folder: '<path d="M4 13a4 4 0 0 1 4-4h11l4 4h17a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#e8a83a"/>' +
                '<path d="M4 19a4 4 0 0 1 4-4h32a4 4 0 0 1 4 4v18a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z" fill="#ffd36b"/>',
        browser: '<circle cx="24" cy="24" r="19" fill="#1b9de2"/><path d="M24 5a19 19 0 0 1 0 38" fill="#36c6a3"/>' +
                 '<ellipse cx="24" cy="24" rx="8" ry="19" fill="none" stroke="#e9fbff" stroke-width="2.4"/><path d="M5 24h38M8 14h32M8 34h32" stroke="#e9fbff" stroke-width="2.4" fill="none"/>',
        // Share to the TV: a phone with an arrow down into it (Receiver / Send to TV)
        receiver: '<rect x="13" y="3" width="22" height="42" rx="5" fill="#2b3a55"/><rect x="16" y="8" width="16" height="30" rx="2" fill="#3fb7ff"/>' +
                  '<path d="M24 12v15M18 21l6 6 6-6" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="20" y="40" width="8" height="2.4" rx="1.2" fill="#9fb4d6"/>',
        // MyPhotos: a picture with a sun and hills
        photos: '<rect x="4" y="8" width="40" height="32" rx="5" fill="#f2f4f8"/><rect x="8" y="12" width="32" height="24" rx="2" fill="#5fb8ff"/>' +
                '<circle cx="31" cy="19" r="3.6" fill="#ffd54a"/><path d="M8 36l10-12 7 8 5-5 10 9z" fill="#2fbf71"/><path d="M8 36l10-12 7 8z" fill="#239a5a"/>',
        // MyNotes: a yellow note with lines and a folded corner
        notes: '<path d="M9 5h24l8 8v30H9z" fill="#ffd54a"/><path d="M33 5v8h8z" fill="#e6b32a"/>' +
               '<path d="M15 19h20M15 25h20M15 31h14" stroke="#7a5a12" stroke-width="2.6" stroke-linecap="round"/>',
        // MyVideos: a film frame with a play triangle
        videos: '<rect x="4" y="9" width="40" height="30" rx="5" fill="#e8384f"/><g fill="#ffb3bd"><rect x="7" y="12" width="4" height="4" rx="1"/><rect x="7" y="22" width="4" height="4" rx="1"/><rect x="7" y="32" width="4" height="4" rx="1"/>' +
                '<rect x="37" y="12" width="4" height="4" rx="1"/><rect x="37" y="22" width="4" height="4" rx="1"/><rect x="37" y="32" width="4" height="4" rx="1"/></g><path d="M20 16l11 8-11 8z" fill="#fff"/>',
        calculator: '<rect x="9" y="4" width="30" height="40" rx="5" fill="#3b3f4a"/><rect x="13" y="8" width="22" height="9" rx="2" fill="#9ad0ff"/>' +
                    '<g fill="#e6e6e6"><rect x="13" y="21" width="6" height="5" rx="1.5"/><rect x="21" y="21" width="6" height="5" rx="1.5"/><rect x="13" y="29" width="6" height="5" rx="1.5"/><rect x="21" y="29" width="6" height="5" rx="1.5"/><rect x="13" y="37" width="14" height="4" rx="1.5"/></g>' +
                    '<rect x="29" y="21" width="6" height="20" rx="1.5" fill="#4cc2ff"/>',
        // microphone (the Memo app)
        memo: '<rect x="16" y="4" width="16" height="26" rx="8" fill="#ff5a5f"/><rect x="20" y="9" width="8" height="2.5" rx="1.25" fill="#ffd0d1"/>' +
              '<path d="M10 22a14 14 0 0 0 28 0" fill="none" stroke="#e6e6e6" stroke-width="3.5" stroke-linecap="round"/><rect x="22" y="36" width="4" height="6" fill="#e6e6e6"/><rect x="14" y="41" width="20" height="4" rx="2" fill="#e6e6e6"/>',
        calendar: '<rect x="5" y="8" width="38" height="35" rx="5" fill="#f3f3f3"/><path d="M5 13a5 5 0 0 1 5-5h28a5 5 0 0 1 5 5v5H5z" fill="#2f7de1"/>' +
                  '<rect x="13" y="4" width="4" height="8" rx="2" fill="#555"/><rect x="31" y="4" width="4" height="8" rx="2" fill="#555"/>' +
                  '<g fill="#2f7de1"><rect x="11" y="23" width="6" height="5" rx="1"/><rect x="21" y="23" width="6" height="5" rx="1"/><rect x="31" y="23" width="6" height="5" rx="1"/><rect x="11" y="32" width="6" height="5" rx="1"/><rect x="21" y="32" width="6" height="5" rx="1"/></g>',
        settings: '<path d="M24 4l4 5 6-2 1 6 6 2-2 6 5 3-5 3 2 6-6 2-1 6-6-2-4 5-4-5-6 2-1-6-6-2 2-6-5-3 5-3-2-6 6-2 1-6 6 2z" fill="#8a96a8"/>' +
                  '<circle cx="24" cy="24" r="8" fill="#2b2f38"/><circle cx="24" cy="24" r="4" fill="#c9d1dd"/>',
        scores: '<path d="M14 6h20v12a10 10 0 0 1-20 0z" fill="#ffc83d"/><path d="M14 9H7v4a7 7 0 0 0 7 7M34 9h7v4a7 7 0 0 1-7 7" fill="none" stroke="#ffc83d" stroke-width="3"/>' +
                '<rect x="21" y="27" width="6" height="8" fill="#e0a21f"/><rect x="14" y="35" width="20" height="7" rx="2" fill="#a86f12"/>',
        pc: '<rect x="4" y="7" width="40" height="27" rx="3" fill="#2b6fd6"/><rect x="7" y="10" width="34" height="21" rx="1" fill="#7cc4ff"/>' +
            '<rect x="20" y="34" width="8" height="5" fill="#9aa3b0"/><rect x="13" y="39" width="22" height="3" rx="1.5" fill="#c3cad4"/>',
        drive: '<rect x="4" y="14" width="40" height="22" rx="4" fill="#9aa3b0"/><rect x="4" y="27" width="40" height="9" rx="3" fill="#6f7886"/><circle cx="37" cy="31.5" r="2" fill="#4cd97b"/>',
        picture: '<rect x="5" y="8" width="38" height="32" rx="4" fill="#2a8fd8"/><circle cx="16" cy="18" r="4" fill="#ffe27a"/><path d="M5 34l12-12 9 9 6-6 11 11v1a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4z" fill="#38c172"/>',
        document: '<path d="M11 4h18l10 10v28a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#e8eef7"/><path d="M29 4v10h10" fill="#b6c4d8"/>' +
                  '<path d="M14 22h20M14 28h20M14 34h14" stroke="#5b7aa6" stroke-width="2.5"/>',
        desktop: '<rect x="4" y="8" width="40" height="28" rx="3" fill="#0f6cbd"/><path d="M6 33c8-10 14-14 36-12v13H6z" fill="#4cc2ff"/><rect x="16" y="38" width="16" height="3" rx="1.5" fill="#9aa3b0"/>',
        game: '<path d="M14 15h20a10 10 0 0 1 9.6 12.8l-2.2 7.5a5 5 0 0 1-8.6 1.7L29 32H19l-3.8 5a5 5 0 0 1-8.6-1.7l-2.2-7.5A10 10 0 0 1 14 15z" fill="#7a5af8"/>' +
              '<path d="M15 21v8M11 25h8" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="23" r="2.3" fill="#ffd23f"/><circle cx="35" cy="27" r="2.3" fill="#4cd97b"/>',
        user: '<circle cx="24" cy="17" r="9" fill="#c3cad4"/><path d="M7 43a17 17 0 0 1 34 0z" fill="#c3cad4"/>',
        power: '<path d="M24 6v17" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M15 12a15 15 0 1 0 18 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
        close: '<path d="M13 13l22 22M35 13L13 35" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
        back: '<path d="M30 10L16 24l14 14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
        forward: '<path d="M18 10l14 14-14 14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
        up: '<path d="M10 30l14-14 14 14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
        rotate: '<rect x="8" y="14" width="20" height="28" rx="3" fill="none" stroke="#fff" stroke-width="3.5"/><path d="M24 7a15 15 0 0 1 15 15" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/><path d="M33 20l6 3 3-6" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
        reload: '<path d="M37 24a13 13 0 1 1-4-9.4" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><path d="M35 6v10H25" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
        home: '<path d="M8 22L24 8l16 14v18a2 2 0 0 1-2 2h-9V31h-10v11h-9a2 2 0 0 1-2-2z" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>',
        search: '<circle cx="21" cy="21" r="12" fill="none" stroke="#fff" stroke-width="4"/><path d="M30 30l10 10" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
        wifi: '<path d="M5 18a27 27 0 0 1 38 0M11 25a18 18 0 0 1 26 0M17 32a9 9 0 0 1 14 0" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="24" cy="38" r="3.5" fill="#fff"/>',
        wifiLocal: '<path d="M3 17a29 29 0 0 1 42 0" fill="none" stroke="#777" stroke-width="4" stroke-linecap="round"/><path d="M9 24.5a20 20 0 0 1 24-3.5M15.5 31.5a11 11 0 0 1 11-3" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"/><circle cx="20" cy="38" r="3.5" fill="#fff"/><circle cx="35" cy="34" r="13" fill="#f0a020"/><path d="M27.5 35l7.5-7 7.5 7M30 33v8h10v-8" fill="none" stroke="#1b1b1b" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>',
        wifiOff: '<path d="M5 18a27 27 0 0 1 38 0M11 25a18 18 0 0 1 26 0M17 32a9 9 0 0 1 14 0" fill="none" stroke="#777" stroke-width="4" stroke-linecap="round"/><path d="M8 8l32 32" stroke="#ff6b6b" stroke-width="4" stroke-linecap="round"/>',
        volume: '<path d="M6 18h8l11-9v30l-11-9H6z" fill="#fff"/><path d="M31 17a9 9 0 0 1 0 14M36 12a16 16 0 0 1 0 24" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
        mute: '<path d="M6 18h8l11-9v30l-11-9H6z" fill="#fff"/><path d="M32 18l10 12M42 18L32 30" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
        remote: '<rect x="15" y="3" width="18" height="42" rx="8" fill="#fff"/><circle cx="24" cy="15" r="5" fill="#202020"/><circle cx="24" cy="29" r="2" fill="#202020"/><circle cx="24" cy="36" r="2" fill="#202020"/>',
        mouse: '<rect x="13" y="4" width="22" height="40" rx="11" fill="#fff"/><path d="M24 4v16M13 20h22" stroke="#202020" stroke-width="2.5" fill="none"/><rect x="21.5" y="9" width="5" height="8" rx="2.5" fill="#202020"/>',
        keyboard: '<rect x="3" y="12" width="42" height="24" rx="4" fill="#fff"/><g fill="#202020"><rect x="8" y="17" width="5" height="4"/><rect x="16" y="17" width="5" height="4"/><rect x="24" y="17" width="5" height="4"/><rect x="32" y="17" width="5" height="4"/><rect x="12" y="27" width="24" height="4"/></g>',
        gamepad: '<path d="M14 15h20a10 10 0 0 1 9.6 12.8l-2.2 7.5a5 5 0 0 1-8.6 1.7L29 32H19l-3.8 5a5 5 0 0 1-8.6-1.7l-2.2-7.5A10 10 0 0 1 14 15z" fill="#fff"/>',
        system: '<rect x="4" y="7" width="40" height="27" rx="3" fill="#4cc2ff"/><rect x="20" y="34" width="8" height="5" fill="#9aa3b0"/><rect x="13" y="39" width="22" height="3" rx="1.5" fill="#c3cad4"/>',
        brush: '<path d="M33 5l10 10-17 17-10-10z" fill="#ff8a65"/><path d="M14 24l10 10c-2 7-8 10-18 9 3-3 2-8 3-12 1-4 3-6 5-7z" fill="#4cc2ff"/>',
        accounts: '<circle cx="24" cy="17" r="9" fill="#4cd97b"/><path d="M7 43a17 17 0 0 1 34 0z" fill="#4cd97b"/>',
        sound: '<path d="M6 18h8l11-9v30l-11-9H6z" fill="#4cc2ff"/><path d="M31 17a9 9 0 0 1 0 14M36 12a16 16 0 0 1 0 24" fill="none" stroke="#4cc2ff" stroke-width="3.5" stroke-linecap="round"/>',
        clock: '<circle cx="24" cy="24" r="19" fill="#c06cf0"/><path d="M24 12v13l8 5" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round"/>',
        shield: '<path d="M24 4l17 6v12c0 11-7 18-17 22C14 40 7 33 7 22V10z" fill="#3fb6a8"/><path d="M16 24l6 6 11-12" fill="none" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>',
        bell: '<path d="M12 33V22a12 12 0 0 1 24 0v11l4 4H8z" fill="#f2b84b"/><path d="M19 39a5 5 0 0 0 10 0z" fill="#e0952a"/><circle cx="35" cy="12" r="6" fill="#ff5a5f"/>',
        info: '<circle cx="24" cy="24" r="19" fill="#5b8def"/><rect x="21.5" y="20" width="5" height="15" rx="2.5" fill="#fff"/><circle cx="24" cy="13.5" r="3" fill="#fff"/>',
        // a phone with a download arrow: Get the app (the Android APK)
        // Full screen / Exit full screen (an Xbox, js/core/xbox.js): a green tile, four corners out / in
        fullscreen: '<defs><linearGradient id="gFs" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fdc6a"/><stop offset="1" stop-color="#138a3d"/></linearGradient></defs>' +
                    '<rect x="4" y="7" width="40" height="34" rx="6" fill="url(#gFs)"/><path d="M11 20v-6h7M30 14h7v6M37 28v6h-7M18 34h-7v-6" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
        fullexit: '<defs><linearGradient id="gFx" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#5fdc6a"/><stop offset="1" stop-color="#138a3d"/></linearGradient></defs>' +
                  '<rect x="4" y="7" width="40" height="34" rx="6" fill="url(#gFx)"/><path d="M18 13v7h-7M37 20h-7v-7M30 35v-7h7M11 28h7v7" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/>',
        getapp: '<rect x="13" y="4" width="22" height="40" rx="5" fill="#4cd97b"/><rect x="16" y="9" width="16" height="27" rx="2" fill="#173a26"/>' +
                '<path d="M24 13v13M18.5 21l5.5 5.5 5.5-5.5" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>',
        controller: '<path d="M14 15h20a10 10 0 0 1 9.6 12.8l-2.2 7.5a5 5 0 0 1-8.6 1.7L29 32H19l-3.8 5a5 5 0 0 1-8.6-1.7l-2.2-7.5A10 10 0 0 1 14 15z" fill="#4cd97b"/>',
        plus: '<path d="M24 10v28M10 24h28" stroke="#fff" stroke-width="4" stroke-linecap="round"/>',
        // App Store: a shopping bag with four coloured tiles (original art)
        store: '<path d="M16 15v-3a8 8 0 0 1 16 0v3" fill="none" stroke="#8fd3ff" stroke-width="3.2" stroke-linecap="round"/>' +
               '<path d="M7 15h34l-2.4 25a4 4 0 0 1-4 3.6H13.4a4 4 0 0 1-4-3.6z" fill="#2f6bff"/>' +
               '<rect x="15" y="21" width="8" height="8" rx="1.6" fill="#ff7a59"/><rect x="25" y="21" width="8" height="8" rx="1.6" fill="#4cd97b"/>' +
               '<rect x="15" y="31" width="8" height="8" rx="1.6" fill="#4fc3ff"/><rect x="25" y="31" width="8" height="8" rx="1.6" fill="#ffc83d"/>',
        library: '<rect x="8" y="8" width="8" height="32" rx="2" fill="#fff"/><rect x="19" y="8" width="8" height="32" rx="2" fill="#fff"/><path d="M30 10l7-2 6 30-7 2z" fill="#fff"/>',
        gamepadNav: '<path d="M14 15h20a10 10 0 0 1 9.6 12.8l-2.2 7.5a5 5 0 0 1-8.6 1.7L29 32H19l-3.8 5a5 5 0 0 1-8.6-1.7l-2.2-7.5A10 10 0 0 1 14 15z" fill="#fff"/>',
        appsNav: '<rect x="7" y="7" width="15" height="15" rx="3" fill="#fff"/><rect x="26" y="7" width="15" height="15" rx="3" fill="#fff"/><rect x="7" y="26" width="15" height="15" rx="3" fill="#fff"/><rect x="26" y="26" width="15" height="15" rx="3" fill="#fff"/>',
        globe: '<circle cx="24" cy="24" r="17" fill="none" stroke="#4fc3ff" stroke-width="3"/><path d="M7 24h34M24 7c6 6 6 28 0 34M24 7c-6 6-6 28 0 34" fill="none" stroke="#4fc3ff" stroke-width="3"/>',
        tv: '<rect x="5" y="9" width="38" height="25" rx="3" fill="#8fd3ff"/><rect x="16" y="37" width="16" height="3" rx="1.5" fill="#8fd3ff"/>',
        trash: '<path d="M10 12h28M19 12V8h10v4M13 12l2 29h18l2-29" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>',
        // desktop widgets (js/launcher/widgets.js) and the Music app
        widgets: '<rect x="5" y="5" width="17" height="22" rx="4" fill="#4fc3ff"/><rect x="26" y="5" width="17" height="12" rx="4" fill="#9a7bff"/>' +
                 '<rect x="26" y="21" width="17" height="22" rx="4" fill="#ffb84d"/><rect x="5" y="31" width="17" height="12" rx="4" fill="#4cd97b"/>',
        music: '<path d="M18 10l22-5v26" fill="none" stroke="#ff6fa8" stroke-width="4" stroke-linejoin="round"/><path d="M18 10v25" stroke="#ff6fa8" stroke-width="4"/>' +
               '<ellipse cx="12.5" cy="36" rx="7" ry="5.5" fill="#ff6fa8"/><ellipse cx="34.5" cy="32" rx="7" ry="5.5" fill="#ff6fa8"/>',
        radio: '<rect x="5" y="17" width="38" height="25" rx="5" fill="none" stroke="#ffb547" stroke-width="3.5"/><path d="M12 17L34 6" stroke="#ffb547" stroke-width="3.5" stroke-linecap="round"/>' +
               '<circle cx="31" cy="29.5" r="6.5" fill="none" stroke="#ffb547" stroke-width="3.5"/><path d="M11 25h9M11 31h9M11 37h9" stroke="#ffb547" stroke-width="3" stroke-linecap="round"/>',
        star: '<path d="M24 5l5.6 12.2 13.4 1.5-10 9 2.8 13.2L24 34.2 12.2 40.9 15 27.7l-10-9 13.4-1.5z" fill="#ffd54a"/>',
        staro: '<path d="M24 7l5 11 12 1.4-9 8 2.5 11.8L24 33.2l-10.5 6 2.5-11.8-9-8L19 18z" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>',
        weather: '<circle cx="18" cy="17" r="9" fill="#ffc83d"/><path d="M15 40a8 8 0 0 1 1-16 11 11 0 0 1 21 3 7 7 0 0 1 0 13z" fill="#e8f1ff"/>',
        sun: '<circle cx="24" cy="24" r="9" fill="#ffc83d"/><g stroke="#ffc83d" stroke-width="3.5" stroke-linecap="round"><path d="M24 4v6M24 38v6M4 24h6M38 24h6M9.9 9.9l4.2 4.2M33.9 33.9l4.2 4.2M9.9 38.1l4.2-4.2M33.9 14.1l4.2-4.2"/></g>',
        moon: '<path d="M30 6a17 17 0 1 0 12 26A14 14 0 0 1 30 6z" fill="#cfd8ff"/>',
        partly: '<circle cx="18" cy="17" r="9" fill="#ffc83d"/><path d="M15 40a8 8 0 0 1 1-16 11 11 0 0 1 21 3 7 7 0 0 1 0 13z" fill="#e8f1ff"/>',
        pnight: '<g transform="translate(-1 -2) scale(0.56)"><path d="M30 6a17 17 0 1 0 12 26A14 14 0 0 1 30 6z" fill="#cfd8ff"/></g><path d="M15 40a8 8 0 0 1 1-16 11 11 0 0 1 21 3 7 7 0 0 1 0 13z" fill="#d6deea"/>',   // partly cloudy at night
        cloud: '<path d="M13 38a9 9 0 0 1 1-18 13 13 0 0 1 25 3 7.5 7.5 0 0 1 0 15z" fill="#dfe7f2"/>',
        rain: '<path d="M13 30a9 9 0 0 1 1-18 13 13 0 0 1 25 3 7.5 7.5 0 0 1 0 15z" fill="#c9d4e4"/><g stroke="#4fa8ff" stroke-width="3.5" stroke-linecap="round"><path d="M16 35l-2 6M25 35l-2 6M34 35l-2 6"/></g>',
        snow: '<path d="M13 30a9 9 0 0 1 1-18 13 13 0 0 1 25 3 7.5 7.5 0 0 1 0 15z" fill="#dfe7f2"/><g fill="#fff"><circle cx="15" cy="38" r="2.5"/><circle cx="24" cy="41" r="2.5"/><circle cx="33" cy="38" r="2.5"/></g>',
        storm: '<path d="M13 30a9 9 0 0 1 1-18 13 13 0 0 1 25 3 7.5 7.5 0 0 1 0 15z" fill="#9aa6b8"/><path d="M26 28l-7 10h6l-3 8 9-11h-6l3-7z" fill="#ffd23d"/>',
        fog: '<g stroke="#dfe7f2" stroke-width="4" stroke-linecap="round"><path d="M8 16h32M5 24h38M10 32h30M14 40h20"/></g>',
        hourglass: '<path d="M13 5h22M13 43h22" stroke="#c6b6ff" stroke-width="3.5" stroke-linecap="round"/><path d="M15 6c0 10 9 12 9 18s-9 8-9 18h18c0-10-9-12-9-18s9-8 9-18z" fill="none" stroke="#c6b6ff" stroke-width="3"/>' +
                   '<path d="M18 40c1-5 6-7 6-9s5 4 6 9z" fill="#9a7bff"/>',
        // lightning bolt (Quick launch)
        bolt: '<path d="M28 4L10 27h12l-3 17 19-24H26z" fill="#ffc83d" stroke="#e08a00" stroke-width="1.5" stroke-linejoin="round"/>',
        chip: '<rect x="11" y="11" width="26" height="26" rx="4" fill="#3ad29f"/><rect x="18" y="18" width="12" height="12" rx="2" fill="#0f5b43"/>' +
              '<g stroke="#3ad29f" stroke-width="3" stroke-linecap="round"><path d="M18 4v5M24 4v5M30 4v5M18 39v5M24 39v5M30 39v5M4 18h5M4 24h5M4 30h5M39 18h5M39 24h5M39 30h5"/></g>',
        play: '<path d="M15 9l25 15-25 15z" fill="#fff"/>',
        pause: '<rect x="12" y="9" width="9" height="30" rx="2" fill="#fff"/><rect x="27" y="9" width="9" height="30" rx="2" fill="#fff"/>',
        next: '<path d="M9 10l20 14-20 14z" fill="#fff"/><rect x="32" y="10" width="6" height="28" rx="2" fill="#fff"/>',
        prev: '<path d="M39 10L19 24l20 14z" fill="#fff"/><rect x="10" y="10" width="6" height="28" rx="2" fill="#fff"/>',
        shuffle: '<g fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M6 15h7c9 0 13 18 22 18h6M6 33h7c3 0 6-2 8-5M27 20c2-3 5-5 8-5h6"/><path d="M36 10l5 5-5 5M36 28l5 5-5 5"/></g>',
        repeat: '<g fill="none" stroke="#fff" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 22v-3a6 6 0 0 1 6-6h22M39 26v3a6 6 0 0 1-6 6H11"/><path d="M32 8l5 5-5 5M16 30l-5 5 5 5"/></g>'
    };

    /* Icon packs of the Neon night and Quest themes (owner request 2026-11-12): the same line drawings (G) dressed two ways.
     * neon  = a dark glass tile, the drawing in a two-colour gradient over a soft wide stroke (the glow: no SVG filter, cheap to draw)
     * quest = a cyan diamond emblem, the drawing in gold over a dark outline
     * Only the app icons, Start and Get the app; any other name falls back to the normal icon. */
    var G = {
        pc: '<rect x="8" y="10" width="32" height="22" rx="3"/><path d="M24 32v6M16 39h16"/>',
        store: '<path d="M11 17h26l-2 23H13z"/><path d="M18 17v-3a6 6 0 0 1 12 0v3"/><path d="M19 27l5 5 5-5"/>',
        browser: '<circle cx="24" cy="24" r="16"/><path d="M8 24h32M24 8c-7 6-7 26 0 32M24 8c7 6 7 26 0 32"/>',
        calculator: '<rect x="13" y="6" width="22" height="36" rx="4"/><path d="M18 12h12v6H18zM18 26h0M24 26h0M30 26h0M18 34h0M24 34h0M30 34h0"/>',
        calendar: '<rect x="8" y="11" width="32" height="29" rx="4"/><path d="M8 19h32M16 7v8M32 7v8M16 27h0M24 27h0M32 27h0M16 34h0M24 34h0"/>',
        weather: '<circle cx="18" cy="17" r="6"/><path d="M18 5v2M6 17h2M9.5 8.5l1.4 1.4M26.5 8.5l-1.4 1.4M16 39h18a7 7 0 0 0 0-14 9 9 0 0 0-17 3 5.5 5.5 0 0 0-1 11z"/>',
        memo: '<rect x="18" y="6" width="12" height="21" rx="6"/><path d="M12 22a12 12 0 0 0 24 0M24 34v7M18 41h12"/>',
        music: '<path d="M18 34V12l20-5v23"/><circle cx="13" cy="34" r="5"/><circle cx="33" cy="30" r="5"/>',
        hourglass: '<path d="M14 7h20M14 41h20M16 7c0 10 8 12 8 17s-8 7-8 17M32 7c0 10-8 12-8 17s8 7 8 17"/>',
        scores: '<path d="M15 8h18v10a9 9 0 0 1-18 0zM15 11H9a6 6 0 0 0 6 8M33 11h6a6 6 0 0 1-6 8M24 27v7M17 41h14M19 34h10v7H19z"/>',
        controller: '<path d="M14 16h20a9 9 0 0 1 8.7 11.4l-1.8 6.4a4.5 4.5 0 0 1-7.8 1.5L30 32H18l-3.1 3.3a4.5 4.5 0 0 1-7.8-1.5l-1.8-6.4A9 9 0 0 1 14 16zM15 21v7M11.5 24.5h7M31 22h0M35 27h0"/>',
        settings: '<circle cx="24" cy="24" r="6"/><circle cx="24" cy="24" r="13"/><path d="M24 5v6M24 37v6M5 24h6M37 24h6M10.6 10.6l4.2 4.2M33.2 33.2l4.2 4.2M10.6 37.4l4.2-4.2M33.2 14.8l4.2-4.2"/>',
        getapp: '<rect x="14" y="5" width="20" height="38" rx="4"/><path d="M24 13v16M18 23l6 6 6-6M21 38h6"/>',
        fullscreen: '<path d="M8 18V9h10M30 9h10v9M40 30v9H30M18 39H8v-9"/><rect x="17" y="18" width="14" height="12" rx="2"/>',
        fullexit: '<path d="M18 8v10H8M40 18H30V8M30 40V30h10M8 30h10v10"/>',
        receiver: '<rect x="14" y="5" width="20" height="38" rx="4"/><path d="M24 11v15M18 20l6 6 6-6M21 37h6"/>',
        photos: '<rect x="6" y="10" width="36" height="28" rx="4"/><circle cx="31" cy="18" r="3"/><path d="M6 34l11-11 8 8 5-5 12 10"/>',
        notes: '<path d="M10 6h22l6 6v30H10z"/><path d="M16 19h16M16 26h16M16 33h10"/>',
        videos: '<rect x="6" y="10" width="36" height="28" rx="4"/><path d="M21 18l9 6-9 6z"/>',
        start: '<rect x="8" y="8" width="14" height="14" rx="3"/><rect x="26" y="8" width="14" height="14" rx="3"/><rect x="8" y="26" width="14" height="14" rx="3"/><rect x="26" y="26" width="14" height="14" rx="3"/>'
    };
    // neon: two colours per icon (gradient from, to)
    var NEON = { pc: ['#4fd8ff', '#7c6bff'], store: ['#ff6ad5', '#8a5cff'], browser: ['#3fe0ff', '#3d7bff'], calculator: ['#9be15d', '#00c2a8'],
                 calendar: ['#ff8a5c', '#ff4f9a'], weather: ['#ffd84d', '#ff8a3d'], memo: ['#ff5f7e', '#ff9a5c'], music: ['#ff5fc8', '#a95cff'],
                 hourglass: ['#b99cff', '#5ec8ff'], scores: ['#ffd84d', '#ff9f2e'], controller: ['#5effa8', '#2fc3ff'], settings: ['#c2d0ff', '#7c8cff'],
                 getapp: ['#5effa8', '#18c9b0'], fullscreen: ['#9be15d', '#2fd06a'], fullexit: ['#9be15d', '#2fd06a'],
                 receiver: ['#5fd0ff', '#5effa8'], photos: ['#5effa8', '#ffd84d'], notes: ['#ffd84d', '#ff9f2e'], videos: ['#ff5f7e', '#ff5fc8'], start: ['#5fd0ff', '#a65bff'] };
    function neon(n) {
        var c = NEON[n], id = 'nG' + n;
        return '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset="1" stop-color="' + c[1] + '"/></linearGradient></defs>' +
            (n === 'start' ? '' : '<rect x="2" y="2" width="44" height="44" rx="13" fill="#141842" fill-opacity="0.82" stroke="' + c[0] + '" stroke-opacity="0.55" stroke-width="1.5"/>') +
            '<g transform="' + (n === 'start' ? '' : 'translate(7.7 7.7) scale(0.68)') + '" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
            '<g stroke="' + c[1] + '" stroke-opacity="0.35" stroke-width="8">' + G[n] + '</g><g stroke="url(#' + id + ')" stroke-width="3.6">' + G[n] + '</g></g>';
    }
    function quest(n) {
        if (n === 'start') return '<path d="M24 3l21 21-21 21L3 24z" fill="#14110a" stroke="#14110a" stroke-width="2"/><g transform="translate(10 10) scale(0.58)" fill="none" stroke="#ffcc4d" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round">' + G.start + '</g>';
        return '<path d="M24 2l22 22-22 22L2 24z" fill="#0f1a22" stroke="#4de1d2" stroke-opacity="0.7" stroke-width="1.6"/><path d="M24 7l17 17-17 17L7 24z" fill="none" stroke="#4de1d2" stroke-opacity="0.22" stroke-width="1"/>' +
            '<g transform="translate(9.6 9.6) scale(0.6)" fill="none" stroke-linecap="round" stroke-linejoin="round"><g stroke="#05080c" stroke-width="9">' + G[n] + '</g><g stroke="#ffcc4d" stroke-width="4">' + G[n] + '</g></g>';
    }
    var PACKS = { neon: neon, quest: quest };
    function pack() { var id = window.Themes && Themes.current ? Themes.current() : ''; return PACKS[id] || null; }

    function svg(name) {
        var pk = G[name] ? pack() : null;
        return '<svg viewBox="0 0 48 48" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false">' + (pk ? pk(name) : P[name] || P.document) + '</svg>';
    }

    // fills an element with an icon
    function put(el, name) { el.innerHTML = svg(name); return el; }

    return { svg: svg, put: put };
})();
