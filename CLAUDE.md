# Notes for Claude (project memory)

## Owner decisions
- **Supported TVs: Samsung 2024 and newer only (Tizen 8.0+, Chromium 108+).** Don't spend effort
  on 2018–2023 TVs (Tizen 4–7). New code may use anything Chrome 108 supports (ES2022, grid, `gap`,
  `:has()`, container queries); **not** CSS nesting (Chrome 112+). Existing code is ES5 and plain
  CSS; that's fine, no need to rewrite it. This is a working rule for us: don't advertise it in
  the app UI and don't change `config.xml` `required_version` unless the owner asks.
- The app is called **My PC** (formerly "Arcade"): a dark, Windows 11 style desktop for the TV.
- Apps and games are **published** from a computer with the **App Store Manager** (`installer/`,
  Firebase sign-in, admins only) into the store catalog (Firestore `apps`). Each TV installs what its
  users pick in the **App Store** app. The TV itself never signs in (only player accounts do, below).
- **Cloud backup:** each TV is identified by a hash of its DUID (`Device.id()`); profiles, settings,
  saves, installed apps and records go to Firestore `tvs/<id>` and come back after a reinstall or a
  reset. World records in `records/<game>`. Users can turn both off (Settings > Privacy & security);
  keep the privacy text in i18n true whenever this changes.
- Original names and art only (no Nintendo/Tetris look-alikes).
- **Package id (owner request 2026-11-10, package 3.0.0):** Tizen package `MyPCgeeks1`, app id `MyPCgeeks1.MyPC`, widget id
  `https://pc.geekspro.us/mypc` (was the placeholder `XXXXXXXXXX.arcade`). Never change them again: a TV treats another id as another
  app (empty storage; profiles come back from the cloud backup). Android applicationId stays `us.geekspro.mypc.controller` until the
  owner asks (planned `us.geekspro.mypc`, also a separate app on the phone). **Icon** = the classic monitor drawn by `tools/make-icons.mjs`
  (every size: icon.png 512x423 24-bit, favicons, web app 192 / 512 / maskable, apple-touch, Seller Office logo, Android adaptive
  mipmaps); edit the art there and run it, never hand-made PNGs. `UNSIGNED=1 sh tools/build-wgt.sh` = unsigned .wgt for Apps2Samsung; copy it to `downloads/MyPC.wgt` (shared link https://pc.geekspro.us/downloads/MyPC.wgt).

## Where things are
- `index.html` + `js/boot/loader.js`: picks the hosted copy (pc.geekspro.us; packages before 1.6.1 ask imad-os.github.io/g, which redirects there) or the bundled
  one, then loads `app.html` and the JS/CSS listed in `app-manifest.json`. TVs get updates from
  the hosted copy at the next start: **bump `build` in `app-manifest.json`** (and a game's
  `game-manifest.json` `build` when it changes). Don't change `shell` unless `config.xml`/loader
  changes need a new package.
- **Updates:** `js/boot/loader.js` lives in the **package** (a change there reaches TVs only with a
  new .wgt; bump `config.xml` version, **never** bump `shell`: old packages would stop accepting
  online builds). It waits 4 s for the hosted manifest; if the server is slow it runs the last
  hosted build that worked (`boot_good`, saved at ready / by Settings > Update) before falling back
  to the built-in copy. **Package 1.6.1 (2026-11-08, imad: "the TV opens the local files")**: the loader asks
  `https://pc.geekspro.us/` directly (`imad-os.github.io/g` only redirects there: an extra round trip inside the 4 s; a
  `boot_good` saved under the old address still counts), waits 5 s, and a hosted build that failed at start is only set
  aside for 30 min (`boot_bad_build` = `{ b, n, at }`; skipped for good after 3 failures in a row; before 1.6.1 ONE failure,
  even a network hiccup on one of ~90 files, kept that build away until a newer one was published). Why it failed:
  `boot_last_fail`, shown in Control Panel > My PC Update ("What went wrong"). The built-in copy that ran because the
  server did not answer downloads the update in the background (`Updater.background()`, Notify card). Settings > Update's
  Restart clears the bad mark. Tests: `MYPC_ONLY=boot node tests/run-tests.mjs`. `js/launcher/updater.js` + Settings > Update (check, download with progress,
  restart) are hosted code and reach TVs as a normal online update.
- **Two pages:** opening a game or installed app loads `index.html?play=<id>` (no desktop is built
  there); quitting loads `index.html?from=<id>` (fresh desktop). Same packaged index.html/loader.
  **Kept on purpose (owner asked 2026-11-09 "is the reload really best?")**: one page with the game framed over the desktop would
  switch faster but keep the desktop and the session's memory under every game on small TVs, and a same-origin built-in game
  still referenced by the desktop keeps its whole window alive; a page change frees everything for sure. What made switches slow
  is cut instead: the loader reuses the copy picked at start for `?play=` / `?from=` (sessionStorage `boot_pick`, **package 1.6.2**),
  the game list is kept for the session (`arc_games_<source>_<build>`), and back from a game the store list / AI services /
  settings of every My PC are read again only after 30 min (`syncDue` in main.js). The game menu's last item is **Quit** (key `quit`,
  never "Quit to menu": this is a PC). **While My PC's menu (or any screen that `hold()`s) is over an app, the app gets no input**
  (owner rule 2026-11-09): the frame is `inert` and loses the focus, and the SDK (API 15, `freeze`) stops keys before the app's
  listeners, makes `navigator.getGamepads()` empty, pauses its media; an app with no `onPause` also has its rAF held and its
  AudioContexts suspended. Tests: `MYPC_ONLY=flow node tests/run-tests.mjs`.
- **Saved copy of My PC for weak networks (owner request 2026-11-28, package 3.1.0, build 191)**: the loader (package) reads, hosted
  `js/core/boot-cache.js` (`BootCache`) writes the running hosted build's code (app.html + manifest CSS / JS, ~2.5 MB) ONCE per build
  into IndexedDB `mypc-boot` and, with a USB drive, `<drive>/MyPC/boot/mypc-<build>.json` + `current.json` (format = `AppBoot.cacheInfo`,
  `CACHE_V`). Same build online = code from the copy, nothing downloaded (`reason` 'cached', source remote); no answer / build set
  aside / hosted files fail = the copy with the packaged pictures and games (`saved`, source local, `SS_FORCE_CACHE`); a copy that
  fails = `boot_cache_bad`. `Updater.install` saves what it downloaded; `Updater.watch()` (desktop) checks the manifest every 3 h /
  on resume, downloads quietly and restarts only when idle (desktop, no window, no key 10 min, no music). Older packages ignore it.
  **Installed apps follow their own site** (`js/core/app-live.js`, `AppLive`): before an app opens the TV reads its `mypc-app.json`
  (2.5 s, in parallel with `Cloud.fetchApp`) and opens the higher version (`AppLive.newer`); USB copies follow (every 6 h, `arc_dev_applive`).
  Manager Update is only needed for name / icon / entry / services / widgets. Tests: `MYPC_ONLY=boot` (4b-4d).
  **Installed apps update like a PC (owner 2026-11-28, build 194)**: an app with a copy in `MyPC/apps` whose site has a newer version asks
  "Update available" (`App.confirm`, Update focused); Update = `AppUsb.install` (full speed, `run.fast`) with the start screen's bar
  (`GameHost.loadingStatus`), "Installed · version X", then it opens; Later / Back = the installed version from the drive (`copy.chosen`, no
  "no internet" card). `want()` never replaces an installed version in 'ask' mode (only notes `nv`). The version before stays as `prev` (rollback).
  Control Panel > System > App updates: Ask me (default) / Install automatically (`AppLive.updMode`, `arc_dev_appupd`).
  **Opens from (owner 2026-11-28)**: by default an installed app opens from its installed USB copy (first open = installed with the progress
  bar, then opened from the drive; file:// frame, no own origin); `"run": "online"` in its mypc-app.json (read by `AppLive.check`, `runDefault`)
  = it opens from its site (needed for service workers: MyDrive's Drive video streaming). Per person in My PC's menu > App settings > "Opens
  from" (`app_prefs[id].run` 'usb' | 'online', reopens the app at once; `GameHost.runMode`). Shown on the start screen chips. No USB drive =
  online. **An installed copy that does not start falls back to online (imad's TV, build 194: Tangier TAXI stayed on "Getting things ready",
  then "check your connection"; build 195)**: no message at all from its page in 30 s (`USB_SILENT_MS`, was 10 s) or a load failure = `GameHost.usbToOnline`:
  report (Manager > Errors, with the file:// address and whether the SDK ran), card `auUsbFailed`, the online version opens; that version is noted
  in `arc_dev_appusb_fail` (`AppUsb.failed / setFailed / clearFailed`) so it opens online at once next time; two apps "silent" = this TV opens no
  USB page, all online. "Opens from: USB" in App settings clears it. **Build 196 (imad's error report: "the SDK never answered in 20 s
  [copy saved on USB 0.7.0]")**: the TV runs no file:// page in a frame, so USB copies open as **srcdoc** built by `js/core/usb-page.js`
  (`UsbPage.build`: files read with `AppUsb.readFile`, scripts / stylesheets inline, `url()` + `<img>` as data:, My PC's current SDK,
  `<base href="https://mypc-usb.invalid/...">` + `PRELUDE` serving fetch / src setters / Audio / addModule through `usbfile` messages,
  `window.MYPC_USB`; the SDK then skips its own shims). Real Tangier TAXI reaches ready this way in a browser. Notes in
  `arc_dev_appusb_fail` from before build 196 are forgotten. **Start limits (owner 2026-11-28: "progressing, then timeout")**: the start screen
  fails only after `LOAD_TIMEOUT_MS` (60 s) with NO progress (`kickLoad`: app progress, hello, `loadingStatus`, each file a USB copy reads), `LOAD_MAX_MS` 60 min
  counted again from each install progress (`armMax`), none while "Update available" waits (`GameHost.loadingWait`); `AppUsb` downloads: 60 s with no byte (`STALL_MS`), 30 min per request,
  a piece retried 6 times (owner 2026-12-02: "my game got even bigger": every limit raised, was 20 s / 15 min / 20 s / 10 min / 3; a USB page's file read 120 s), bytes on the way move the bar (`onBytes`).
  Tests: `MYPC_ONLY=appusb` (section 54).
- `js/launcher/`: desktop shell (`desktop.js`), full-screen app window (`window.js`), apps
  (`apps/*.js`: settings, explorer, browser, calculator, calendar, scores), on-screen keyboard,
  profiles, `game-host.js` (bundled games in a same-origin iframe; installed apps in a sandboxed
  cross-origin iframe through the SDK protocol), `main.js` (router: the only place handling Back).
- **Profiles are users:** every profile has its own settings (language, clock, background, volumes, graphics, saves: `arc_<profile>_*`); only hardware facts and the top-10 records are TV-wide (`arc_dev_*`). Switching profile goes through `js/launcher/welcome.js` (sign-in screen, then the app restarts as that profile). Records are saved automatically under the profile name (no initials screen). A profile's picture (`av` drawn avatar from `js/launcher/avatars.js`, or `photo`) lives in `arc_profiles` and is backed up with it. `Welcome.afterBoot()` also shows "My PC is up to date" once per new build.
- **Roles** (owner decision): each profile is `role: 'admin'` or `'user'` in `arc_profiles` (per TV, in the TV backup, never in
  the account). Only an admin installs / uninstalls apps, adds / removes users, changes roles and the TV-wide rows of the
  Control Panel (`admin()` in settings.js shows them as "Administrator only" to a user). Always at least one admin; profiles from
  before roles: the first is admin. A new profile is a user once the TV has a named or signed-in admin. Switching from a user to an
  admin that has an account asks its password. API: `Profiles.isAdmin(id?)`, `setRole`, `canRemove`; Control Panel > Accounts > Other users.
- **Themes** (per profile, `Store` key `theme`): `js/launcher/themes.js` puts `th-<id>` on `<html>`; looks are CSS only in
  `css/themes.css` (win11 = launcher.css itself, win7, xp, mac, android, ios, **neon** "Neon night" and **quest** "Quest" (owner request 2026-11-12, build 160:
  neon = glass cards glowing on a night lake, floating rounded taskbar, "My PC" title top left; quest = original game-menu look: gold slanted Start tab, item
  slots with notched corners, HUD widgets, A / B hints above the taskbar `#th-hints`); no images, no blur). Neon glass (build 163, owner: "the glow is not even, not just a border"): rim = a masked gradient ring (`:before`, bright on the top-left and bottom-right corners), corner blooms = radial gradients on `:after` (z-index -1, `isolation`), widget column padded 24 px so the scroll box does not cut them. Picking one also sets its wallpaper; **the built-in apps, dialogs, menus and notifications follow neon / quest too** (build 164, owner request 2026-11-12: window background, panels, rows, focus, Control Panel, File Explorer, Music / Playtime / Weather hooks, `.nt` cards, the loading screen of games / apps: the game page now runs `Themes.apply()` in `startGame` (build 165), so My PC's menu and cards there follow too; one block at the end of themes.css using `:where()` so app states such as `.set-primary` / `.cal-today` still win); **a theme never shows or hides a widget** (owner rule 2026-11-12). **Speed (owner report 2026-11-12, build 167: "Neon night is very laggy on the TV")**: proof `node tests/theme-perf-proof.mjs [dir]` (CPU x6, raster / paint ms per screen, win11 vs neon vs quest); the theme backgrounds are pictures `wallpapers/nightlake.jpg` / `quest.jpg` rendered from the `.wps-*` CSS by `node tools/render-wallpapers.mjs` (edit the CSS, run it); never-changing glass parts (`#wallpaper`, rims, glows, an app's sky `.window:before`) are on their own layers (`will-change: transform`); glows are gradients sized to their own small box (`/ 68px 68px no-repeat`); rows, keys and the focus have no blurred shadow. Quest focus on keys / menu items = solid gold. Own **icon packs** (build 162, flag `icons`; `PACKS` in `js/launcher/icons.js`: the app icons, Start and Get the app as line drawings `G`, neon = glowing tile, quest = gold on a cyan diamond; `Themes.set` re-renders the desktop). Theme flags `clock` (none of the themes sets it since build 161, owner: "remove the date and time from the weather widget"; Weather widget's setting "Show the clock" = with the theme / on / off; ticks
  from `Desktop.tick` -> `Widgets.tick`, no timer of its own) and `rings` (System Monitor draws CPU / RAM / disk rings, conic-gradient + mask, Tizen systeminfo STORAGE once a minute).
  Built-in widget **Quick launch** (`quick`, off by default): 4 buttons (last game + apps, its settings). Tests: `MYPC_ONLY=themes node tests/run-tests.mjs`.
- **Control Panel** (was Settings; the app id stays `settings`): opens on a grid of categories (`Win.open('settings')`), a page
  with `Win.open('settings', '<page>')`; Back: row > page list > grid > close. **Rows that only show information** (kind `info` / `text`, owner
  request 2026-11-30, build 201) are class `set-passive`: still focusable (the arrows scroll to them) but no card and no 4 px ring; a faint
  wash + 1 px soft edge + 3 px accent bar (theme vars `--pf` / `--pf-bg` / `--pf-line`); info rows = label left (dim), value right. Test in `MYPC_ONLY=themes`. Its strings, roles and themes are in `js/core/i18n-users.js` (`I18n.add`).
- **Player accounts** (owner decision): a profile is created with a **unique username** (plain, like `imad12`, not tied to a TV) and a
  **required password**; Profiles > **Sign in** adds an existing account to a TV or phone with its progress. Per profile switch "Ask for the
  password" (Settings > Accounts). `js/core/accounts.js` = Firebase Auth REST (`<username>@players.mypc.app`), cloud copy Firestore
  `players/<uid>` (only that account) as `data.<game id>.<key>` + `settings.<key>` (uploads write only the parts changed on this device, `arc_dev_acct_parts`, with an updateMask `data.\`<id>\`` / `settings.\`<key>\``, never the whole map; the whole doc only when missing or still old; a part changed online since this device's copy of it wins over a local change (see "Which copy wins"); an old single `blob` string is merged in and removed; a newer cloud copy never deletes local keys it lacks; upload falls back to the old shape on 403 with rules older than build 71), secrets in `arc_dev_acct` (never in the TV backup), newest online copy wins (pulled at start and before a game opens, pushed
  after changes). Old local profiles keep working; Settings > Accounts > "Create an account for this profile" turns one into an account.
- **Which copy wins (owner report 2026-12-07, build 215: "when I connected to my PC it used my PC's progress instead of the newest,
  my data was lost")**: a local change used to count as newer by its TIME, so a device with an old save (a PC tab left open, a game
  that writes its save at start) put it over the account. Now (`js/core/accounts.js` `sync` / `reconcile`) every upload READS the cloud
  copy first; each part (a game's saves `g:<id>`, a setting `s:<key>`) remembers the cloud copy its local value is based on
  (`arc_dev_acct_base`); the cloud keeps each part's time in `settings._pt` { at, base, g, s } (inside settings: no rules change; never a
  profile key). A part changed online since its base = **the online copy wins**, even over a later local write; this device's version of
  a game is kept first (`arc_dev_acct_prev`, 12 per profile, 1.5 MB; Control Panel > Accounts > Earlier copies, Restore = it goes up and
  wins; the replaced one is kept) + Notify card `acct-sync`. A copy an older build wrote (`_pt.at != at`) = compared by the whole copy's
  time. Writes are later than the copy they follow whatever the device clock (`stampNow`), with an `updateTime` precondition (a write
  between read and write = read again). The game page (`?play=`) pulls (6 s) BEFORE the game opens; desktop start 4 s; a desktop
  page left open syncs again when shown after 2 min. A pull past its timeout is dropped (never applied under a running game).
  Tests: `MYPC_ONLY=accounts` (section 36).
  **The most recent progress wins (owner request 2026-12-09, build 217: "if they played offline it must save locally, and when connected use
  the most recent one, online vs local")**: replaces "the online copy wins" above for a part changed on both sides: compared by when it was
  PLAYED (`arc_dev_acct_parts` keeps the time of the last real change, server clock `Cloud.now()` learned from Firestore's `updateTime` /
  `readTime`, kept in `arc_dev_clock_off`; the cloud's `_pt.pg` / `_pt.ps` = `"<played>@<stamp>"`), the loser kept in Earlier copies (`src`
  'here' / 'online'). A write of the same value is no change (Store hooks `(key, changed)`). Desktop retries uploads (30 s .. 10 min, `online`
  event). Game page: newer online progress of the running game is never put under it (`Accounts.peek` at every pause, late pulls, back from
  the background): card + My PC's menu item "Load the newer progress" (`GameHost.offerNewer`, `Accounts.useOnline` + restart), that game's
  saves held meanwhile (`Accounts.hold`). Tests: `accounts`, `multisave`. See AUDIT_LOG.md.
- **Game controllers first** (owner decision): apps must use every controller button. `Input.onPadRaw` reports every button / axis
  change; `game-host.js` forwards it to installed apps (`gp` messages, only while running) as `MyPC.gamepad` (API 9; standalone the
  SDK polls the pads itself and maps them to actions like `Input`).
- **Clock** (fix 2026-11-07, imad's TV showed 19:15 at 18:15): Chromium's own time zone data is old (TV and PC alike): it still puts
  Africa/Casablanca at GMT+1, but Morocco is plain UTC since 2026-09-20. `js/core/clock.js` (FIRST in app-manifest.json js) moves Date's local
  getters / setters / local constructor / toLocale*String (never getTime / Date.now) to the right offset: Control Panel > Time & language > Time zone
  set by hand (`arc_dev_clock_adj`, UTC offset minutes) > the TV's own clock (`tizen.time.getCurrentDateTime()`) > known changes (`RULES`, per date).
  Nothing patched when the engine is right. Tests: `MYPC_ONLY=clock node tests/run-tests.mjs`. Tests that pin a Moroccan local time after
  2026-09-20 use `Z`, not `+01:00`. Intl.DateTimeFormat objects are not corrected.
- `js/core/`: storage (per-profile keys `arc_<profile>_*`, TV-wide `arc_dev_*`), i18n (en, fr,
  es, ar + RTL), input, focus, perf, scores, `cloud.js` (Firestore REST: store catalog, installed list
  `arc_dev_installed`, counters), `backup.js` (Device id, backup/restore), `world.js` (world records).
- `games/`: built-in games on `games/shared/gamekit.js`. Super Jumper stages come from
  `tools/gen-levels.mjs`; after any change to chunks, the generator or the hero's physics
  (`Actors.TUNE` in `games/jumper/js/actors.js`) run `node tools/play-levels.mjs`: it plays every stage
  with a handicapped hero and must finish all of them with no traps.
- **Focus memory**: `Desktop.hide()` saves the focused desktop item (profile key `last_focus`; a launcher button's own click wins); `Desktop.show()` focuses it again when an app closes or the game page reloads the desktop. A Start tile falls back to the item's desktop icon, then its taskbar button, then Start; a game started inside an app falls back to the game's icon, then that app's taskbar button.
- **Home screen shortcuts**: hold OK (600 ms), long-press or right-click a desktop icon or Start tile -> menu Open / Remove from
  (or Add to) home screen / Uninstall (installed apps, admins only: `Profiles.isAdmin()`). Short OK on a shortcut opens it on release
  (`main.js` passes the OK release to `Desktop.action`). Removed ids per profile in `home_hidden` (`Desktop.onHome` / `setOnHome`);
  too many icons scroll sideways in `#desk-icons`.
- **Memo** (`apps/memo.js`, voice memos): list screen, then a memo screen; each recording is up to 15 s (`Mic`, Opus WebM or 16 kHz WAV;
  owner decision 2026-10-31: Samsung keeps the remote's mic for Bixby, so the TV's microphone is a phone in the Game controller's
  **Buttons mode** (owner request 2026-11-04: the separate Microphone mode was removed; old `mic` = `pad`): the VirtualPad + a mic button (VirtualPad option `mic`, also offered in the shell's
  touch pad: the same pad, never a separate design) = the Record key; while one is connected `Mic` records from it (`Mic.source`,
  set by `controllers.js`; messages `mic` / `ms` / `au` / `me`, 16 kHz PCM). The APK needs 2.3.0+ (RECORD_AUDIO + WebView permission))
  and the record key on a memo's screen adds a part to it. Record key = Input action `record` (remote Record key, or a voice / mic
  key when `getSupportedKeys()` lists one; Samsung keeps the Smart Remote's mic button for Bixby) + red button / R (`runToggle`) + X / Y.
  Memos are per profile in IndexedDB through `js/core/memo-store.js` (`MemoStore.use(adapter)` swaps in a cloud store later; not in
  the TV backup yet). Mic needs the `mediacapture` privilege (package 1.5.0+, already in `config.xml`).
- **Notifications** (owner request 2026-11-04): ONE look for every notice, `js/launcher/notify.js` (`Notify.show({ text, title, kind:
  'ok' | 'err' | 'warn' | 'info', image, id, timeout, onClick })`, `hide(id)`, `clear()`; `App.toast(text, opts)` wraps it). Windows style
  cards in `#toast` (bottom right, newest at the bottom, max 3): rise in, slide down on timeout; green = connected, red = disconnected /
  failed (role alert). Same `id` updates a card in place (`net`, `pad`, `ctrl1` / `ctrl2`). **Every card is the same size** (owner request 2026-11-30, build 203): 720 x 172, title 1 line, text at most 3 lines (`-webkit-line-clamp`), the rest cut with "..." (full text kept in the DOM for Voice Guide). Reuse it for push notifications; never add another popup.
  Sound: `AudioPrefs.notify()` on each new card (not `silent: true`, once per 400 ms), the profile's choice in Control Panel > Sound (`notif_sound`:
  None (`off`, silent, first in the list; owner request 2026-11-30, build 203) / crystal (default) / glass / bubble / marimba; `sounds/notify-*.wav`, synthesized for My PC, one `<audio>`, no AudioContext).
- **Push notifications** (owner request 2026-11-04, plan doc https://claude.ai/artifact/SQK1PHrBMrFvkzJkHJcwT3): apps list `services`
  in `mypc-app.json` (`[{ id, file, every: 1|5|10|30, title }]`, parsed by `installer/services-lib.js`, max 3); App Store Manager >
  **Services** (`installer/services.js`) runs them ONLY while a Manager tab is open (lease `services/_runner`), each file in a `data:`
  Worker (opaque origin: never a blob: or same-origin worker, it could read the admin's sign-in), 20 s max; the admin approves the
  file's SHA-256 (a changed file pauses until approved again); rows `{ username | '*', title, message, image, link }` -> checked
  (opted-in users only, 100 per run, 20 per user per hour) -> Firestore `inbox/<username>/items/<id>` (TTL `exp` 30 d). Opt-in
  `subs/<app>/users/<username>` written with the player's token (rules match `request.auth.token.email`). Built in: "App updates" on a
  new `version`. TV: `js/launcher/push.js` (player accounts only; reads its inbox every 30 min, or every 2 min for the usernames in
  App Store Manager > Settings > Fast push notifications (`settings/mypc.notifyFast`, owner decision 2026-11-04: Firestore free quota); its "Send a test notification" form writes one item to any username, app `mypc`),
  at start / resume only once due (`notif_last`), toasts via `Notify`, history of the last 7 days (owner request 2026-11-04; on the device only, max 300) in
  `notifs`, Control Panel > Notifications, permission once per app, `MyPC.notify` / `MyPC.launch`, API 12). Deep links (owner request 2026-11-04): `link` = `<app id>:<path>` opens
  that app with `MyPC.launch.path` (`Push.parseLink`; already open: `GameHost.deepLink` -> SDK `onLaunch`), `https://` = Browser, old `app?...` = own app). Docs: GUIDE.md section 16.
- **Desktop widgets** (owner request 2026-11-04): `js/launcher/widgets.js` draws cards in `#desk-widgets` (right of the icons; a
  row above the taskbar on a tall phone): built in Weather (Open-Meteo + GeoJS, no key; keep the `wgPrivacy` line true), Playtime
  (`js/core/playtime.js`, counted on the game page once a minute; OK opens the **Playtime app** `apps/playtime.js`: today / week / daily average /
  streak cards, 7 or 30 day CSS bars, games with sessions + longest + last played (OK plays), Clear; per profile key `playtime`, 120 days kept), System Monitor (Tizen systeminfo CPU / memory, else JS heap), Music
  Player (the real Music app, below). Per profile
  (`widgets` key; owner decision 2026-11-05: only Weather is shown by default, every other widget incl. app ones is off until turned on): show, refresh rate, "Run in the background", own settings, order; Control Panel > Widgets (list, then a page per
  widget). **Owner rule: every refresh stops while an app or game is open (Desktop.hide, the game page, document.hidden) except widgets
  with background on (Music by default).** App widgets: `"widgets"` in `mypc-app.json` (`js/core/widget-lib.js`, max 3), approved in App
  Store Manager > Widgets (`installer/widgets.js`; code copied to Firestore `widgets/<app>__<widget>`, SHA-256 in `apps/<id>.widgets[i].sha`);
  the TV runs only that copy in a `data:` Worker, one at a time, 10 s max, and draws the returned VIEW itself (no app HTML). Docs: GUIDE.md section 18.
- **Weather app** (owner request 2026-11-05, `apps/weather.js` + `css/weather.css` + `js/core/i18n-weather.js`): now, next 24 h (every 3 h),
  7 days (wind + gusts + direction, precipitation + chance, humidity, pressure, UV, sunrise / sunset). Data in `js/core/weather.js`, shared with
  the Weather widget: ONE Open-Meteo request for both, kept 10 min in `arc_dev_wxfc`; same place / units setting (`Widgets.setSetting('weather', ...)`).
  The widget's OK opens the app. Light: DOM built once, one 15 min timer while open, no animation; looks follow the theme (cards in css/weather.css).
  Owner request 2026-11-05 (2): the widget shows the temperature big on the left and a big sky picture beside it (sizes in its settings
  `tsize` / `isize`); warnings (`Weather.alerts`): rain / snow within the chosen hours (`warn`: off / 1 / 2 / 4 / 6 / 8 / 24, default 6) and a
  thunderstorm within 24 h (danger, red), on the widget, beside the app's temperature, and once each as a notification (profile key `wx_told`).
  Animated sky pictures (`Weather.art`, CSS `.wa-*` in css/weather.css: transform / opacity only, stop with the hidden desktop; widget setting `anim`).
- **Live backgrounds** (owner request 2026-11-05; merged 2026-11-09, `js/launcher/dynwall.js` + art `js/launcher/dynwall-art.js` + strings `js/core/i18n-dynwall.js`):
  two ids. **`dyn_horizon` "Horizon"** (owner request 2026-11-09: Live weather + Holidays and events merged into one; old ids `dyn_weather` /
  `dyn_events` map to it, `DynWall.OLD`): a holiday / big football night today (or a holiday tomorrow after 18:00) shows that day, else the sky
  from `Weather` data (shared cache: day / dawn / dusk / night, season, temperature), else (profile `dynwall.weather` off) the season (summer =
  beach). Its options in Control Panel > Personalization: Show the weather, Weather place and units (opens Widgets > Weather), Moving rain and
  snow (`dynwall.motion`, one 512 px tile slid by CSS transform, off by default), Style (`dynwall.style`: cartoon = drawn / pixel = game style: the same scene drawn at 1/6 with `DynArt.pixel(true)`, 16 levels per
  colour, scaled up with hard edges; real = Realistic: a photo per weather from the built-in pack `wallpapers/real/<name>.jpg` (12 public domain / CC0 + rain-night under the Pexels licence: fine inside My PC, but never offer the pack as a downloadable wallpaper set; credits in `wallpapers/real/CREDITS.md`); custom = My pictures: the
  profile's own set, same 13 names, taken from Google Drive (or a PC folder) by `js/launcher/dynwall-photos.js` (`DynPhotos`), kept on the device in IndexedDB
  `mypc-horizon` (not in the backup), a missing one falls back to the built-in photo; photos get the same rain / glass (`DynArt.photo`); holidays stay drawn; guide `dwCustomGuide`), Raindrops on the glass (`dynwall.glass` off / low / medium (default) / high,
  owner request 2026-11-09: lens drops showing the scene flipped, mist, trails, soft scene behind; drawn once with the picture, `DynArt` `glass`), Holidays of, Football nights, the football rules written out
  (`dwFootballRules`), Show the event's name (`dynwall.caption`). `dyn_astro` = Earth globe with the real day / night line, city lights, Moon
  phase (NASA public-domain photos `wallpapers/*.jpg`, read only while drawing) and **real clouds** (owner request 2026-11-12, build 166: "see the storms coming"; **no text on it**):
  `clouds.matteason.co.uk/images/<2048x1024|1024x512>/clouds.jpg` (free live-cloud-maps, EUMETSAT geostationary data, a new map every 3 h, CC0, CORS;
  credit "Contains modified EUMETSAT data" = `dwCloudCredit` in Control Panel, privacy line `dwCloudPrivacy`), asked at most once an hour (`?h=<hour>`),
  kept as 1 byte / pixel, a 1024 px grey JPEG copy in `arc_dev_dwclouds` (not backed up, used up to 12 h when offline); no copy + no internet = no clouds. Owner request 2026-11-13 (build 170): per profile `dynwall.every` = Draw again every 1 / 5 / 10 (default) / 30 min (at 5 min or less the photos stay decoded between drawings, `texKeep`) and `dynwall.clouds` = Real clouds (on by default; off = no map asked, none kept); the cloud map stays at most once an hour whatever the rhythm. Drawn ONCE on a canvas (stage size x 1 / 0.75 / 0.5 by Perf tier)
  when what it shows changes (checked every 10 min, 30 on an event day); no timer while an app / game is open (Desktop.hide), on the game page or
  in the background. While it asks for data the taskbar shows a turning icon next to the clock (`#tray-wp`, at least 1 s). The last picture
  is kept on the device (`arc_dev_dwlast`: id, profile, state key, caption, JPEG; not in the backup; owner request 2026-11-09: it opened on a default
  sunny sky) and shown at once at the next start under the empty canvas; its state key is taken over, so nothing is drawn again until the state changes. **Football rules
  (owner rule 2026-11-09)**: UEFA Champions League semi-finals and final only (`uclsemi` / `uclfinal`), World Cup / AFCON / qualifiers /
  friendlies only Morocco's matches (`morocco`), CAF Champions League only Moroccan clubs (`cafcl`, `MA_CLUBS` in events.js); big events from
  the site / Manager count only with those ids (admin events always). Change both `fromEspn` and `dwFootballRules` together, bump `FB_V`.
  **Events** (`js/core/events.js`, shared with the Calendar below): Google's public holiday calendar `en.<cc>#holiday@group.v.calendar.google.com`
  (Calendar API with `Cloud.key` if the owner turned it on, else its .ics, else built-in Moroccan days + Islamic days via Intl `islamic-umalqura`),
  football from ESPN's public scoreboard; cache `arc_dev_events` (holidays 2 days, football 6 h); per profile `events` { country, football }.
  Tests: `MYPC_ONLY=wall node tests/run-tests.mjs` (`MYPC_SHOTS=<folder>` for screenshots). Keep `evPrivacy` true.
- **Calendar** (owner request 2026-11-05: Moroccan calendar, widget + app, reliable free source): one data module with the live backgrounds,
  `js/core/events.js` (`Events.day(ymd, withMine)` / `range` / `list(ymd)` for the app / `next`; own events only with `withMine`, so the wallpaper
  never shows them). Morocco's holidays: `data/events-ma.json` on the site FIRST (works on the web / phone, Google's .ics has no CORS), refreshed
  weekly by the GitHub Action `.github/workflows/events.yml` (`tools/fetch-events.mjs`, Google's public "Holidays in Morocco" .ics, no key); when
  it has no Google data the TV asks Google itself (API, then .ics), then built-in rules (`est` = expected date). Big events (`kind: 'event'`):
  the same file's `events` from `data/big-events.json` (Champions League nights, AFCON 2027...) + App Store Manager > Settings > Events
  (`settings/mypc.events`, one line each `2027-06-19..2027-07-17 21:00 AFCON #afcon`; rules changed: republish); a big event ESPN already has that
  day is skipped. Hijri "as in Morocco" (`Events.hijri` / `hijriText`) = Umm al-Qura (Intl) moved per Hijri month by the lag of the nearest
  official Moroccan Eid / new year / Mawlid (Google's dates + `KNOWN`; 2025 = +1 day, 2026 = 0) minus the profile's `cal_hijri_adj`; the built-in
  Islamic holidays use it too. Own events per profile `cal_events` (`Events.add / update / remove / mine / onChange`; old `cal_notes` migrated),
  reminders `js/launcher/cal-remind.js` (one timer, Notify, also on the game page, `cal_fired`). Widget `calendar` (off by default) tells
  tomorrow's holiday once (`cal_told`). Strings `js/core/i18n-calendar.js` (+ `calPrivacy`, keep it and `evPrivacy` true).
  Tests: `node tests/unit-tests.mjs` (section 9), `MYPC_ONLY=calendar node tests/run-tests.mjs` (fixture `tests/calendar-fixtures.mjs`).
- **Online radio in MyMusic** (owner request 2026-11-06; the Music app is now called **MyMusic**, app id still `music`): `js/core/radio.js`
  (`Radio`) = Radio Browser's public JSON API (de1 / fi1 / de2 mirrors, no key; `stations/search?countrycode=..&hidebroken=true`, Morocco
  default, max 1000 by clicks; `countries`; `url/<uuid>` click on play), list cached on the device `arc_dev_radio_<cc>` (shown at once, asked again
  after 24 h; 3 countries kept), stream tests `arc_dev_radio_tests` (no-cors fetch, 7 s, kept 3 days; 'no' = this device cannot: HLS without
  a player for it, WMA in a browser; on an https page http streams are tried as https), stations that fail to play are marked bad.
  Per profile (backed up): `radio_favs`, `radio_recent` (12), `radio_custom` (own URLs, .pls / .m3u resolved), `radio_prefs` { cc, lang, tag, showBad }.
  A station is a Music track `s: 'radio'` (MusicSrc source 'radio', `u` stream, `i` logo...) played by the normal player (AVPlay first on
  the TV: MP3 / AAC / OGG / HLS); `Music` treats it as live (`state().live`, no length / seek, a dropped stream reopens 3 times a minute,
  a failing station is not skipped). UI in `apps/music.js` (nav Radio, view `radio` / `countries`; filters = buttons: OK shows the next choice, hold OK / + lists them all, the arrows only move the focus (owner request 2026-11-07);
  search via Keyboard; hold OK / + menu: favorite, test, edit / delete own). Strings `js/core/i18n-radio.js` (keep `raPrivacy` true).
  The visualizer stays flat on radio (no file to read; cross-origin live sound cannot be captured): never fake it.
  Proof: `node tests/radio-proof.mjs <dir with groove.mp3> live|file` (Radio Browser answered locally, fake live stations, screenshots).
- **Music app** (owner request 2026-11-05, Win app `music`): `js/core/music-src.js` (sources: `usb` = Tizen filesystem drives under
  `/opt/media`, needs package **1.6.0** privileges filesystem.read / write + externalstorage; `gd` = Google Drive through My PC's own sign-in
  (`GDrive`, see "Google Drive" below; scope drive.file); Google refuses a token in the address, so a Drive song plays: on the web / phone app through `sw.js` (`__music/gd/<id>?t=`, adds the header, passes Range: every format, seeking); else MP3 / AAC / WebM read in Range pieces into a Media Source (`msStream`); else a download that plays from its first 512 KB, moves to a bigger copy whenever the one playing has 4 s left (`refresh`, `growDl` `stop.snap`) and to the whole file when done (`HTML.swap`, same place; before build 120 it stopped ~4 s in and waited for the whole file); an M4A with its index at the end gets it read first and put at the front, `faststart`). Proof in a real browser with real songs on a slow line + screenshots: `tests/drive-stream-proof.mjs` (needs ffmpeg-made songs and a local cert, see its header); `gdStatus` codes noconfig / nouser / reauth each have their own message; a song that fails says WHY (`Music._reason`, build 189, owner report 2026-11-27: it always said "This song cannot be played"): Drive file gone / not allowed (drive.file) `muErrGdGone`, download refused `muErrGdPerm`, busy `muErrGdQuota`, `muErrTooBig`, `muErrFormat`, else Google's own words in brackets (nouser / reauth: a Sign in with Google button right in Music); `loc` = PC folders via
  showDirectoryPicker), `js/core/music-tags.js` (ID3 / FLAC / Ogg / MP4 / WAV tags + covers), `js/core/music.js` (queue, engines: Samsung
  **AVPlay** first, then HTML audio, then a blob download; per profile `music`, `music_lists`, `music_recent`, `music_prefs`; position in
  `arc_dev_music_pos`, not backed up; with `prefs.resume` it plays on across page changes; in a browser (not the TV) `prefs.bg` = Settings > Play in the background keeps a hidden tab playing (owner request 2026-11-06): the game page runs `Music.init({ resume, lite })`, player only, so music goes on under a game and its menu can pause it), UI `js/launcher/apps/music.js` (hold OK / + = item menu
  via `Win.release`), **audio visualizer** (was "screensaver", owner request 2026-11-06; strings `muSaver*`) `js/launcher/music-saver.js` (styles in CH order: Bars, Waveform `scope` (the real waveform, `MusicViz.wave`), Waves, Particles (max 140, pre-drawn glow sprites), Pulsating rings `pulse`, Ring (640x360 around a round cover), Cover (CSS); **every style at 60 fps** (owner rule: proof `THROTTLE=6 node tests/viz-fps-proof.mjs <dir> file|live`: fps / worst gap / gaps over 20 ms per style + screenshots); never shadowBlur, a gradient per frame or copying a canvas into another (glows = sprites or a 1/4-size canvas UNDER the picture, stretched by the GPU); motion scaled by the frame time; CH + / CH − (`pageUp` / `pageDown`, passed by the router) change the style in place and keep it (`saver`, or `vizStyle` when the automatic one is Off); song top left, time top right; owner rule 2026-11-05: it moves with the song's REAL sound, never a made-up beat, and must never make the music stutter; the sound comes from `js/core/music-viz.js` (`MusicViz.read(db)` / start / stop; the saver only draws): in a browser a live `captureStream` copy (follows track changes; silent 1.5 s while playing = drop to the file); **on a Samsung TV never live** (its chip decodes the sound, the copy is silent: imad's TV, build 120) but small pieces of the song FILE just ahead of the position (2 s first, then 6 s, 10 s ahead; MP3 frames + Xing TOC, WAV raw, FLAC header + frame (exact sample from the frame header), M4A AAC frames from the moov index wrapped as ADTS; Ogg / others: USB read in 1 MB pieces + decoded once, Drive waits for the player's whole copy, never a second download), FFT 1024 Blackman at 30 frames/s in 5 ms slices; proofs `tests/saver-proof.mjs <dir> file|live <song>` (THROTTLE=6, every format, timings, long tasks, KB read) and `TVLIKE=1 SAVER=0 tests/drive-stream-proof.mjs` (Drive on the TV); `MusicSaver.input` in the router),
  strings `js/core/i18n-music.js`, look `css/music.css` (per theme). Remote media keys = Input actions `mediaNext` / `mediaPrev` / `mediaFf` /
  `mediaRew` / `mediaStop` (+ `pause`), handled in `main.js mediaKey`, never sent to games. Keyboard mode `title` keeps capitals and spaces.
  Tests: `MYPC_ONLY=music node tests/run-tests.mjs` (fixtures `tests/music-fixtures.mjs`), `MYPC_SHOTS=<folder>` saves screenshots.
- **Remote shortcuts** (owner request 2026-11-05, `js/launcher/shortcuts.js` + `js/core/i18n-shortcuts.js`): per profile (`shortcuts` key,
  `[{ key, act, arg, name }]`, one per button) a remote button runs an action: music play/pause / next / previous, switch user
  (`ProfilesUI.open`), open an app or game, open a Control Panel page, Start, desktop, My PC's menu. **Defaults are only Play / Pause = music
  and Guide = switch user.** `Input.setKeyHook` runs it before the key map (the button loses its built-in use for that profile; F6 stays the
  keyboard's Guide); only the buttons in use are registered on the TV. Memo / Music keep their own Play / Pause and Record. In a game: music
  and My PC's menu at once; "open" actions ask, then quit the game and the desktop runs it (`sc_next`). Control Panel > **Shortcuts**: list, Add,
  then Button (owner request: OK listens 5 s for the next button of ANY device: remote / keyboard key = `k<code>` (every TV key registered meanwhile), controller button = `p<index>` via `Input.setPadHook` (taken buttons give no action / raw report); only arrows / D-pad, OK / Enter / Space / B, Back / Esc / Backspace / A, Tab and modifiers are kept; Back cancels; "Choose the button from a list" stays for keyboards) / Action / App or page lists, Save, Remove, Back to defaults. The game menu (`game-host.js renderPause`)
  has **Play music / Pause music** (`Music.toggle`, stays open).
- **Browser bookmarks** (owner request 2026-11-12, build 168, `apps/browser.js`): per profile `br_marks` [{ n, u }] (backed up); until changed =
  YouTube, Facebook, Wikipedia, OpenStreetMap (`DEFAULTS`, `{lang}` = My PC's language). Tiles on the start page + an "Add bookmark" tile (one step: the
  address; name from the host, Rename in the menu). Save the page shown: the toolbar star (`staro` / `star`) or the controller's **+** (`menu`). Hold OK /
  + / long press / right click on a tile = Open / Rename / Change the address / Move / Remove (`.dmenu` look). Max 24. **Sites that refuse frames**
  (`NO_FRAME`: YouTube, Facebook, Instagram, X, Google, Netflix...) can not show in any app's frame: a card says so (`brRefused`).
  **Owner rule (2026-11-12, build 169): the browser NEVER leaves My PC** (no TV browser, no YouTube app; build 168 did, imad: "fix this").
  **Pages driven like an app (owner request 2026-11-13, build 172)**: `js/launcher/web-bridge.js` (`WebBridge.fetch` / `page`): My PC reads the page
  ITSELF (on the TV the packaged app has no CORS: **no server on the TV**, owner rule) and shows the copy (`srcdoc` + `<base>` + its script `BRIDGE`) in a
  frame sandboxed `allow-scripts allow-forms` with NO same-origin (the site never reaches My PC's storage). Arrows = focus ring between links / buttons /
  fields (scrolls when nothing is near), OK = click, text field = My PC's Keyboard, `<select>` = a My PC menu, links / forms come back as `nav` / `post`
  (history, bookmark named after the page title). My PC keeps the focus; a page focused by a mouse click hands back only moving / OK / Back / page keys
  (`PAGE_KEYS`). Back once = page before (the first: the start page, then Back closes), Back twice in 450 ms = the buttons on top, Back there = the page. **Relay only as a
  CORS fallback, never on the TV** (owner rule 2026-11-13): App Store Manager > Settings > Web relay (`settings/mypc.webRelay`, `GlobalSettings.webRelay()`,
  rules `validMyPc`), Worker code `tools/web-relay-worker.js`. Not readable (a browser, no relay): the plain frame + remote / mouse modes as before; a
  `NO_FRAME` site then shows the `brRefused` card. Tests: `MYPC_ONLY=bookmarks` (sections 51 + 52; Playwright's route answers skip CORS, so tests that
  need "not readable" abort `fetch` requests).
- `apps/store.js`: the App Store app (Home / Games / Apps / Library / Search, Install / Open / Uninstall).
- **Settings of every My PC** (owner decision): App Store Manager > Settings writes Firestore `settings/mypc` (admins only, read by
  every TV): backgrounds (`wallpapers: [{ url, title, thumb }]`, an empty title is taken from the address) and the background of new
  profiles (`wallpaper`). `js/core/global-settings.js` copies it at start into `arc_dev_global` (not in the backup); `Desktop.wallpapers()`
  = the built-in CSS ones + these pictures (a picture shows once loaded, Bloom if it fails). New global settings go in the same document
  (update `validMyPc` in the rules). Manager pages: a nav link `data-page` + a `<section data-view>` of the same name; it works on phones.
- **Background pause** (owner decision): My PC losing the focus (TV other app/source, PC window blurred or minimized, phone app
  switched; `main.js` visibilitychange + window blur checked with `document.hasFocus()`) calls `GameHost.background()`: the game
  pauses under My PC's menu. Config `"allow_background_running": true` (store app config or game-manifest.json): nothing happens
  (no menu, owner decision); the menu's tag shows Background on (green) / off (grey). The menu plays `AudioPrefs.chime()` (`sounds/menu.wav`, Kenney CC0, see `sounds/LICENSE.txt`; one `<audio>` at a quarter of the effects volume, no AudioContext) every time it opens.
- **App config:** each store app has a `config` object (Firestore `apps/<id>`, edited with the
  App Store Manager's Config button). The TV re-reads the app's document before it opens
  (`Cloud.fetchApp`, 2.5 s, falls back to the saved list) and the app gets it as `MyPC.app_config`.
- **Multiplayer (`MyPC.multiplayer`)**: `host()` / `join()` in the SDK; **the shell owns the flow**: its own screens (open a room, join
  list, waiting, accept dialog) in `js/launcher/multiplayer.js` (markup `#mp` in `app.html`), signalling in `js/core/rooms.js`
  (Firestore `rooms/{room}` + `reqs`, rules / index / TTL in `firebase/SETUP.md` section 4), the WebRTC data channel in
  `js/core/netlink.js` (its code is also inside `sdk/mypc-sdk.js` for standalone mode; a test keeps both identical). Apps only get
  peers; never room ids, offers or Firebase. **Firestore cost** (owner complaint 2026-11-04): a host polls its requests every 2 s only for a minute after open /
  a request / a player leaving / `wake` (pairing screen), then backs off to `idle` (5 s multiplayer, 10 s phone controller room), 2 min after the last of those rests at 1 check / 60 s (grey light, owner request 2026-11-09), and not at all
  while full or `document.hidden`; never add a fixed fast `setInterval` on Firestore. The taskbar light next to the clock (`#tray-poll`, `Rooms.status()` / `onStatus`) shows it: green = every 2 s, orange = slowed, grey = resting (1 / min) / stopped / no room; its title (hover, OK = toast) says the room and why. `game-host.js` relays peers over postMessage (`mp`).
- **Network modes + rooms on this Wi-Fi** (owner request 2026-11-13, build 173): `js/core/netmode.js` (`NetMode`) = `offline` (no network:
  TV `webapis.network` gateway / navigator.onLine), `local` "Home network only" (network but no internet `noinet`, Facebook + Instagram both
  blocked `blocked`, Firestore unreachable `nocloud`), `online`. Probes = no-cors fetches (5 s; a DNS / HTTPS block page can not pass): gstatic
  generate_204 / pc.geekspro.us, firestore.googleapis.com, facebook / instagram favicon (social retried once). 2 s after start, on network
  change, every 10 min while shown; cache `arc_dev_netmode`. The taskbar's Wi-Fi icon `#tray-net` (a button: OK checks again + card) =
  wifi / `wifiLocal` (orange house badge) / wifiOff; one Notify card `net` per change. Control Panel > System: mode, Check now, "Multiplayer
  rooms" Automatic / This Wi-Fi only / Internet (`arc_dev_netpref`, `NetMode.rooms()`). In `local` mode **multiplayer rooms live on a room hub
  on the Wi-Fi, never Firestore**: `js/core/lan-db.js` (`LanDb`: Cloud-like client, `multi` = every hub found, rooms listed from all;
  `Rooms.Session(app, name, emit, db)` runs unchanged on it, checks every 2 s since it is free; `Rooms.status()` marks them `lan`, the
  Firestore light ignores them). **A Samsung TV web app can not listen on a port**, so the hub is the Android app (`LanDb.java` in its
  `LanServer` on port 47800, `POST /db`, discovery `GET /mypc/hello` with `db: 1`; shared with the phone-to-TV sharing work) or a PC running
  `node tools/lan-hub.mjs` (same protocol; the tests use it). Hubs are found at 127.0.0.1, the saved ones (`arc_dev_lanhubs`), then a /24
  scan (`Lan.scan`, js/core/lan.js). No hub = "No room host on this Wi-Fi" card, `offline` to the app. Tests: `MYPC_ONLY=lan`.
- **Touch controls**: on phones / tablets the shell draws the virtual pad (`js/launcher/touchpad.js`, library `js/core/virtual-pad.js`)
  above every app, feeding `Input.touch` (device `'touch'`). Per-app config: `touch` in `mypc-app.json` / the Firestore `apps` doc,
  `MyPC.init({ pad })`, `MyPC.pad` in the SDK. The library's one source is `sdk/pad/virtual-pad.js` (from github.com/imad-os/g_rpg `pad/`,
  one My PC change: `onSettings`); run `node tools/sync-pad.mjs` after editing it (copies in `js/core/` and inside `sdk/mypc-sdk.js`).
- **Screen rotation / portrait** (owner request 2026-11-01): phones choose in Control Panel > Display (page only on phones; same setting in
  the Game controller's Settings): Landscape (default, held, no sensor), Portrait (held), Auto (sensor, both ways) or Manual (Rotate button in
  the tray, the game menu and Display). `js/core/rotation.js` (`arc_dev_ctrlphone.opt.orient` / `side`; replaced Auto rotate); native in the APK
  2.4.0+ (`MyPCNative` 5, `settings({ orient })`). Upright, `main.js fit()` lays the stage out 1080 wide x as tall as the phone (`html.tall`,
  CSS `--sw` / `--sh`, `App.screenSize()`): use those vars, never a fixed 1920 / 1080 for a full-screen box; `.tall` rules at the end of
  launcher.css fix what does not fit 1080 wide. Built-in games and apps with config `"orientation": "landscape"` stay 1920x1080 scaled across
  the width (`.game-frame-box.wide`); other installed apps get the tall screen. The Game controller holds landscape while open.
- **Installable web app**: `manifest.webmanifest` (fullscreen, landscape), `sw.js` (network first), `js/core/pwa.js` registers it and keeps phones in landscape
  (orientation lock after the first touch where Chrome allows it, else a "turn your phone" cover). Web only, never on the TV.
- **Phone controller** (a phone as player 1 / 2, shows no game): the phone side is the system app **Game controller** (`js/launcher/apps/gamepad.js`, phones only, hidden on the TV); the TV side is `js/launcher/controllers.js`
  (Settings > Devices > Phone controller). Signalling = a `rooms` doc with app `controller` and a fixed code kept in `arc_dev_ctrl`, link = NetLink;
  P1 = Input device `keys`, P2 = `keys2` (`Input.remote`). The phone reconnects by itself when the TV changes page.
  **Owner rule: the Buttons pad and the shell's touch pad over games are ONE pad** (`js/core/pad-spec.js`: same buttons, sizes, Home / +, Stick / D-pad, one saved layout
  `vpad:controller2`; the GamePad setting = the pad panel's D-pad choice). Any pad change applies to both; only an app's own `touch.buttons` gets a different pad.
  Pairing is a QR code (own page Settings > Devices > Phone controller, `js/core/qr.js`, link `?pair=<code>` opens the Game controller and connects).
  **Owner decision: its Buttons mode reuses the existing virtual pad (`VirtualPad`, id `controller`), never a separately drawn pad;**
  **A B X Y in the Nintendo places** (pad button option `place`) ****the phone IS a virtual standard gamepad on the TV (`Input.virtualPad`, message `gp`: raw button bits + stick axes, device `pad10<player>`), never high-level actions** (owner rule, games must see exactly a real pad; Input.PAD_BUTTONS reads by position): A (right) = `ok` (jump + confirm, button 0), B (bottom) = `b` (run + cancel, button 1), X top and Y left = run, the + button = `menu` (Start), Home (pad option `home`) = `guide`**; same mapping in the shell's touch pad and the SDK's `MyPC.pad`.
  **Multi-touch (owner request 2026-12-10, build 218)**: VirtualPad follows every finger by pointerId (library change 11: a button is held while
  any finger is on it, the implicit touch capture is released so a thumb slides from button to button); a touch on no control is never
  taken by the pad over games (it reaches the game frame: camera drags); in Buttons mode (option `look`, change 12) it is the RIGHT stick
  (`rx` / `ry`, centre where the finger lands, follows past the radius). Tests: section 32 (shell) + the phone controller section.
  **Keyboard mode** (`keyboard`): a keyboard plugged into the phone is a whole Switch Pro style controller; keys mapped per control on the phone
  (`arc_dev_ctrlphone.keys`, ZQSD = D-pad by default), sends the same `gp` message (18 buttons, Capture = 17, `rx` / `ry` right stick), never keys;
  the screen draws the controller and lights the pressed control. The Buttons pad shows L and R by default (shoulder pills, VirtualPad `place: 'l' | 'r' | 'zl' | 'zr'`); its gear adds ZL ZR − Capture L3 R3.
  **Text mode** (`text`, owner request 2026-11-04): the phone's own keyboard types into the field the TV uses now (`js/launcher/textin.js`:
  on-screen `Keyboard` first, then a focused My PC field, then the running app's focused field via the SDK `field` / `text` messages, `MyPC.text`, API 13);
  Live (default) or Send; no key mapping while typing (Backspace never = Back). Web pages in the Browser are cross-origin: only its address bar.
  **Buttons mode layout** (owner request 2026-11-04): nothing over the pad but the status (bottom centre, green / red dot); Mode,
  **Advanced settings** (the phone settings) and Leave are at the top of the pad's gear panel (top-left round button; VirtualPad option `actions`).
  **Phone settings** (Game controller > Settings, `arc_dev_ctrlphone.opt`): Auto rotate (owner decision: off by default, the screen never turns
  even when the phone is flipped; whole app, also in Control Panel > Devices on a phone), Vibration 0-3 (`vib`, buzz per press, also the shell's touch pad;
  both in `js/core/haptics.js`, which re-applies Auto rotate at every start, so no APK rebuild was needed), Stay awake, Background (native in the APK 2.1.0+ via
  `MyPCNative.settings`; always shown, no conditions) and GamePad (pad option `dpad`: a D-pad in place of the stick); Disconnect / Forget TV; a paired TV is reconnected by itself
  when the Game controller opens (`paired`); it opens on Connect, never auto-focusing the code box.
  Motion modes `sensor-actions` / `sensor-raw`: protocol `js/core/sensor-proto.js`, detection `js/core/motion.js` (moves are data rules,
  right hand only for now), games get them through `MyPC.sensors` (API 8) / `host.sensors`; full spec in `docs/phone-controller.md`.
  **Pointer mode** (`pointer`, owner decision: separate from Motion data, which stays raw): magic-remote style pointer on the My PC screens
  (config `pointer: true`, never on a game's page). `js/core/aim.js` on the phone (gyro bias learning, gravity by complementary filter,
  grip from the screen orientation, steady zone, 1 euro smoothing, click hold) -> `{ t: 'pm', x, y }`; `js/launcher/pointer.js` on the TV.
  Phone screen: no stick, big A / B, Center, Calibrate (finds reversed directions), smoothness / speed / steady zone / swaps (`.ptr`).
  **Motion moves tuning on the TV** (Settings > Devices > Phone controller > Motion moves, `arc_dev_ctrltune`): per-move limits, harder
  while running, repeat guard; sent to phones as config `tune`, live test via `Controllers.monitor`. Phone settings use − / + buttons;
  the Game controller root stops `touchmove` so VirtualPad's document-wide blocking does not stop scrolling.
  **Owner rule: the APK is ALWAYS the whole My PC app (opens the desktop), never controller-only; every APK rebuild (build.ps1)
  bumps `build` so the desktop's Get the app link serves the new APK. Write this into any new project or session brief.**
  **Android app** `android-controller/` (APK "My PC": Java WebView shell of the hosted My PC, opens the desktop like any app; old 1.x APKs open `?ctrl=1`): phone Back = TV Back (`Input.systemBack`), exit = `MyPCNative.exit`; native sensors / QR / screen-off link
  through `window.MyPCNative` + `assets/bridge.js`; build with `android-controller/build.ps1` (JDK + SDK in `%USERPROFILE%\.tooling`), commit
  the rebuilt `My-PC.apk` (+ the same file as old name `My-PC-Controller.apk`; build.ps1 also bumps `build`, which the Get the app link carries, so commit app-manifest.json with it); the signing key lives outside the repo (`.tooling\keys`), never commit it.
- **One press = one action (owner report 2026-11-29, build 197: "one press is detected as two and B opens My PC's menu")**: the SDK's
  `forwardKey` sent the app's OWN synthetic key events (games that turn `onInput` into `dispatchEvent(KeyboardEvent)`) to My PC as
  real presses: every press came back twice (or looped), a made-up Back = My PC's Back = the menu. Now only `isTrusted` keys, and
  `game-host.js` takes a `key` message only while the app's frame has the focus (older SDK copies). And on the TV (`Tizen` in the UA,
  tests `window.MYPC_PAD_KEYS`) `Input` drops a remote OK / Back / arrow that a real controller pressed the same action for within
  ~90 ms (Samsung can send a pad's A / B / D-pad as keys too): those keys wait `MIRROR_MS` while a controller is connected
  (`mirrored()` in input.js). Never let a controller's B become the remote's Back. Tests: `MYPC_ONLY=input` (section 57).
- **Which controller (owner report 2026-11-11, build 156, API 20)**: `js/core/pad-info.js` (`PadInfo.detect(id, mapping)` -> brand / model /
  layout `nintendo` | `xbox` | `playstation` | `other` from the USB vendor:product in the gamepad id; `PadInfo.label(info, i)` = the name PRINTED
  on that pad). Button order: see "A = OK by letter" below.
  Unknown pads get A B X Y names. `Input.pads()` carries brand / model / layout / vendor / product; Control Panel > Gaming lists
  them + the button test (name, number, what My PC does); Shortcuts names pad buttons the same way; SDK `MyPC.gamepad.label(i, dev)` + pad
  fields. The SDK has an identical copy between `PADINFO-BEGIN` / `END` (unit test 10 keeps them equal). Tests: `MYPC_ONLY=pads`.
  **A = OK by letter (owner decision 2026-11-11, build 159; build 157 got it backwards)**: My PC's button 0 = the button LABELLED A (OK / jump), 1 = B
  (Back / run), 2 = X, 3 = Y on every controller. Xbox / PlayStation give that already; a Nintendo pad on the TV / Android also comes A first (letter
  order); only Chrome on a computer reads a Switch Pro by place, so `Input` (`faceMap`) swaps 0 <-> 1 and 2 <-> 3 there (Nintendo layout, real pads
  only), before actions, shortcuts, the test and `MyPC.gamepad`. `PadInfo` Nintendo / other labels = A B X Y. Per controller model in Control Panel >
  Gaming "Swap A <-> B and X <-> Y": Automatic / Swap / Don't swap (TV-wide `arc_dev_padorder`, `Input.setPadOrder(key, v)`). The phone / touch pad
  (`pad-spec.js` A = g0, touchpad A = 'ok', Keyboard mode a = 0) send the same.
  **Controller mapper (owner request 2026-11-12, build 161, API 21)**: Control Panel > Gaming > Map the buttons (per pad): "Press the button that
  should be A" for each of My PC's buttons (`Input.capturePad(fn)`: raw presses, no actions meanwhile; OK on the remote = Skip, Back = Cancel,
  8 s = skipped so a controller alone finishes); saved per model TV-wide `arc_dev_padmap` { 'vendor:product': [real button for 0..17] }
  (`Input.setPadMap` / `padMapOf`; a custom map wins over the swap setting, picking Automatic / Swap / Don't swap drops it). Applied in `faceMap`,
  so everything follows (actions, shortcuts, the test, `MyPC.gamepad`), and the SDK applies it to the app's own `navigator.getGamepads()` too
  (`pads` message carries `i` + `map`; same wrapper objects every call).
- **Version line in My PC's menu (owner request 2026-12-01, build 205)**: at the bottom of the menu over an app / game (`#pause-ver`,
  `versionLine()` in game-host.js): the version that runs (installed USB copy's `usb.v`, else `remote.version`; built-in games their
  game-manifest `build`; unknown = "Version ?"), where it opens from, the app's SDK API (hello) and My PC's build. Tests: `MYPC_ONLY=flow` + `playable`.
- **App settings per user (owner request 2026-11-12, build 161, API 21)**: My PC's menu over an app / game has **App settings** (sub-page of the
  pause menu, Back returns to the menu), also Control Panel > Gaming > Settings of each app and game. Profile key `app_prefs` { <id>: { bg, direct,
  keys, quiet } }, a value equal to the default is not kept: `bg` overrides config `allow_background_running`; `direct` is OFF by default (owner decision 2026-11-13, build 171: `direct: true` = the user allowed it); off = the app cannot read
  the controllers itself (SDK `navigator.getGamepads()` returns no pads, message `gp` `{ e: 'direct' }`, and the iframe `allow` loses `gamepad` at the
  next open); `keys` overrides Control Panel's "Every button goes to the app" for that app; `quiet` = no Notify cards over it (errors and
  pad / ctrl / net cards still show, `GameHost.quiet()`). API: `GameHost.appPrefs(id)` / `setAppPref(id, k, v|null)` / `resetAppPrefs(id)`. Tests:
  `MYPC_ONLY=flow` (menu, Blocked, map in the app) and `MYPC_ONLY=pads` (mapper, Control Panel list).
- **Heart-rate sensors (TV)**: `js/core/hr-ble.js` (any BLE Heart Rate Service device: Garmin watches broadcasting, Polar, Garmin HRM, Decathlon),
  created per app by `game-host.js` for `hr-monitor` or apps with `"heartRate": true` in their config; SDK `MyPC.bluetooth`.
  Needs the `bluetooth` privileges in `config.xml` (package 1.4.0+), so a new .wgt on the TV. Unit tests: `node tests/unit-tests.mjs` (part of `npm test`).
- **App bridges (API 10)**: installed apps call `MyPC.net` (web requests from My PC: no CORS on the TV, local network refused unless
  config `"lan": true`), `MyPC.ai` (one request format for Gemini / OpenAI / Claude / NVIDIA and any OpenAI-compatible URL; text,
  images, audio, video in and out; services + keys set for every My PC in the App Store Manager > AI services (Firestore `settings/ai`, copied at start by `Bridges.syncAi` into `arc_dev_ai`; Settings > AI only shows them; never in the backup, never sent to apps; owner decision: no key typing on the TV) and
  `MyPC.mic` (getUserMedia in the shell, privilege `mediacapture`, package 1.5.0). Shell side `js/core/web-proxy.js`, `ai.js`,
  `mic.js`, glue + permission prompts (`arc_dev_perm`, AI and mic once per app) in `js/launcher/bridges.js`. Standalone the SDK
  loads the same three core files from the hosted site. Docs: `sdk/GUIDE.md` section 14.
- **Google Drive (API 14, owner request 2026-11-05)**: ONE sign-in per profile in Control Panel > Google Drive, used by Music and by
  every app through `MyPC.drive` (apps and games MUST NOT ship Drive / OAuth code of their own; they never get a token). `js/core/gdrive.js`
  (`GDrive`: device flow, tokens in memory, accounts per profile in key `gdrive` = backed up + synced with the player account like every
  profile key; accounts linked in MyDrive (`game_app-mydrive_data`) are taken over once; Drive v3 list / get / mkdir / rename / move / copy /
  star / trash / remove / read (Range) / download / resumable upload (4 MB) / export / thumb / about / appFolder "My PC/<app>"), Google
  client = Firestore `settings/google` (App Store Manager > **Google Drive**, rules `validGoogle`; copied into `arc_dev_google`, re-read
  at most every 12 h or when none is known) else MyDrive's `apps/mydrive.config.google`. **Whole Drive** (owner request 2026-11-05): Google's device flow only allows
  `drive.file`, so when the Manager has the web client's secret (`webClientSecret`, client = `pickerClientId`) sign-in is a QR for
  `drive-signin.html` (phone, Google's page, full `drive` scope, PKCE) -> one-time code in Firestore `gauth/<32 char id>` -> the TV trades
  and deletes it (polls every 3 s only while the screen is open, 10 min max); accounts remember their client (`cid`); a drive.file account
  shows "My PC only sees some of your files" (`limited`); Music adds "Shared with me". Screens `js/launcher/drive-ui.js` (`DriveUI.signIn`
  QR + code over anything, the app paused; `DriveUI.addFiles` QR for `drive-picker.html` = Google Picker on the phone, needs the Picker key
  referrer `https://pc.geekspro.us/*`); router hook in `main.js`. Bridge `drive` in `bridges.js` (asks "<app> wants to use your Google
  Drive" once per app per profile, key `drive_apps`; `signIn()` from the app counts as yes). SDK `MyPC.drive` (+ `sdk/drive-sw.js`: the
  app's own `sw.js` imports it so `<audio>/<video>` stream by Range; else a blob download); standalone the SDK runs `gdrive.js` in the
  page. Strings `js/core/i18n-drive.js`. Docs: GUIDE.md section 19. Tests: `MYPC_ONLY=drive node tests/run-tests.mjs` (fake Google `fakeGoogle`).
- **Copies Google Drive <-> USB (API 16, owner request 2026-11-10)**: My PC copies, both ways, files and whole folders; apps (MyDrive)
  only ask through `MyPC.copy` (`toUsb` / `toDrive` / `jobs` / `pause` / `resume` / `cancel` / `clear` / `onChange`) and browse the drives
  with `MyPC.usb` (`drives` / `list` / `stat` / `createFolder` / `read`; permission "<app> wants to use your USB drives" once per app, `arc_dev_perm`
  kind `usb`; a copy also needs the Drive permission). `js/core/usb-fs.js` (`UsbFs`: Tizen filesystem writes, `openFile` 'w' / 'a' +
  `writeDataNonBlocking`, older File API fallback; only paths inside a plugged drive, `inside()`; FAT-safe names; FAT32 4 GB -> `too-big`),
  `js/core/copy-jobs.js` (`CopyJobs`: one job at a time, one file at a time, 4 MB pieces; Drive -> USB = `GDrive.read` Range pieces appended,
  USB -> Drive = `GDrive.upload` with `source` (pieces read on demand) + `session` / `onSession` to go on; Docs / Sheets / Slides / Drawings
  exported .docx / .xlsx / .pptx / .pdf; same name + same size = already copied; `ifExists` skip (default) / replace / keep ("name (2)");
  jobs in `arc_dev_copy` (not backed up), resumed by `CopyJobs.init()` on BOTH pages (opening / quitting an app reloads the page), per
  profile + Google account; a lease `arc_dev_copy_lease` keeps one tab running it; progress card `Notify` id `copy-<job>` (option `quiet`:
  no sound / Voice Guide per update), none while the job's app listens (`CopyJobs.watch`). Strings `js/core/i18n-copy.js`. Docs: GUIDE.md
  section 20. Tests: `MYPC_ONLY=copy node tests/run-tests.mjs` (fake USB drive with writes `USB_MOCK`, fake Google with export + upload status).
  **Writes (imad 2026-11-20: "a 4 MB file takes minutes and the UI hangs")**: Tizen's `writeData` turns each byte into a string on the page's
  thread; `UsbFs.writer` now writes `writeStringNonBlocking(latin1, 'iso-8859-1')` 1 MB at a time with 15 ms gaps, after a one-time check on
  the drive (256 bytes written + read back; `arc_dev_usbw` = 'str' / 'data' = fall back to writeData). Not proven on a real TV yet.
- **Video apps (API 17, owner request 2026-11-10, for the Speedy IPTV app, repo `imad-os/g_iptv` (moved from `imad-os/speedy` `mypc/` 2026-11-11))**: `MyPC.video` = the TV's
  AVPlay played by My PC for an installed app (`js/launcher/app-video.js`, `AppVideo.attach` in `game-host.js`): the picture is on the
  video plane BEHIND the page, `html.av-video` makes My PC's layers transparent, the app keeps its page transparent where it shows
  (rect from the app's CSS px -> 1920x1080 plane); http streams and USB paths (needs the usb permission, `file://` via `toURI`); one
  player (Music stops); pauses under My PC's menu, suspend / restore on hide. `MyPC.back(true)` = the remote's Back reaches the app as
  `cancel` (`remote.ownBack`); `MyPC.init({ keys: ['channel', 'media'] })` = CH + / CH − (`pageUp` / `pageDown`) and media keys
  (`playPause`, `media*`; shortcuts on media keys wait, `GameHost.wantsMedia`); `MyPC.text.keyboard` = My PC's `Keyboard` over the app
  (`kb` message; `main.js` routes keys to it). **Every button to the app (API 18, owner request 2026-11-11)**: per profile `app_keys` (Control Panel >
  Gaming, on by default): installed apps get every key incl. the remote's Back (as `cancel`) and Pause; shortcuts wait (`GameHost.ownsKeys`). My PC's
  menu = Back twice within 450 ms, or Back when the app has nothing to close: SDK posts `unhandled` when `onInput` returns `false` for `cancel` (or has
  no onInput), or the app called `MyPC.back(false)` after `true` (`backSaid`); the controller's Home (`guide`) stays My PC's. Built-in games (no
  cancel use) keep Back = menu. **Owner rule (2026-11-11, build 157)**: over any app or game only the remote's Back and a controller's Home (`guide` from a `pad*` / `touch` device) open My PC's menu; the remote's Guide key (458, between CH + and CH −) and F6 do nothing there (`game-host.js onAction`). A Back within 600 ms of the menu opening does not close it. Card "Press Back twice quickly..." once per app (`back_hint`).
  **Player fixes (imad 2026-11-11, build 150: "buttons and loader stay on, freezes, My PC closes", USB)**: a "buffering" AVPlay never ends is followed by
  `playing` once the time moves (`app-video.js`); `UsbFs.list` asks the drive about entries in ~12 ms slices and skips the folder question for
  names with a file extension (a 300-file folder on a slow drive stopped My PC 2.4 s, now 24 ms); the bridge reuses the drive list for 5 s.
  Speedy: controls hide 5 s after it plays, folder reads cached, posters 320 px wide one at a time, no drive reads while a film is full screen.
  **Video black box (build 151; imad: still "plays ~5 s then My PC closes")**: while a video is open `app-video.js` writes localStorage
  `arc_dev_av_trace` once a second (player state, time, event counts, last ops, `tizen.systeminfo` free memory, JS heap; not in the backup);
  a clean close clears it; one left over at the next start = My PC died during a video: `Reports.add` (Manager > Errors) + Notify card `avcrash`.
  Build 152 (imad: USB MKV only, crash ~5 s in): the file's own subtitles are `setSilentSubtitle(true)` after every open, events reach the app
  only after `subtitles(true)`. Build 153: imad's card said "after 0 s, player NONE, free 400 MB of 1384" = My PC's thread froze right
  after open (MKV on USB only; MP4 fine). Each black-box note is now written at once (the last one = the step that froze), AVPlay is never
  called from inside its own callbacks (setTimeout 0), and a USB file's tracks are read only on `tracks()` (open returns `tracks.later`).
  Build 154 (imad: Subtitles button on the same MKV = crash, card "5.1s tracks"): `getTotalTrackInfo` hangs too, so a USB file's tracks are
  NEVER read (`tracks()` = empty lists + `file: true`, `track()` = `unsupported`); Speedy shows Off + the subtitle files next to it.
  **Remote buttons by name (API 19, owner request 2026-11-11, for Speedy's Settings > Remote buttons)**: `MyPC.init({ keys: ['buttons'] })` ->
  `Input.registerExtraKeys()` (colours, digits, Info, Channel list, Tools...) and `Input.setRawHook` (set in main.js, off under My PC's own screens)
  sends every named key (`Input.BUTTONS`; never Back / F6 / Tab; the remote's Guide 458 = `guide`, build 158) ONLY to the app as `btn` -> `MyPC.buttons.on(name, pressed, repeat, label)`;
  every other key of `getSupportedKeys()` (not volume / power / source / exit) is registered too and sent as `k<code>` with the TV's name as label; needs `app_keys` on.
  Docs GUIDE.md section 21. Tests: `MYPC_ONLY=video node tests/run-tests.mjs`; Speedy itself inside My PC (fake AVPlay + USB drive, the
  checkout `../g_iptv` or `SPEEDY_DIR`, skipped when missing): `MYPC_ONLY=speedy` (its browser tests: `node tests/run.mjs` in g_iptv).
- **Share to the TV (owner request 2026-11-13, local network only, no Firebase)**: a TV web app cannot listen on a port, so the **phone
  serves and the TV asks**. APK (MyPCNative 6, `android-controller/.../LanServer.java`, plain Java): My PC is in Android's share menu
  ("Send to TV (My PC)", ACTION_SEND / SEND_MULTIPLE: pictures, videos, songs, files, links, text); the shares stay on the phone (content://,
  not copied) and are served on port 47800: `GET /mypc/hello` (`{app:'mypc', share:1, db:1, id, name}`), `/mypc/inbox?tv=&name=&since=&wait=20`
  (long poll; also tells the phone this TV's Receiver is open), `/mypc/file/<128-bit id>?tv=` (Range; only the TV it was sent to, from its
  address), `POST /mypc/ack/<id>`, `POST /db` (the offline multiplayer's local rooms hub, `LanDb.java`, owned by that work), OPTIONS with
  Private Network Access. A share waits until the user taps the TV on the phone's **Send to TV** screen (`sendtv`, `js/launcher/apps/receiver.js`,
  opened by `?share=1` / `ShareOut.arrived()`), or goes by itself to the TV picked with "Always send to this TV" (SharedPreferences `share`).
  The WebView allows mixed content (the hosted https page reaches http://192.168.x.x). TV: **Receiver** app (`receiver`) starts `ShareRx`
  (`js/launcher/share-rx.js`): `Lan.scan` (`js/core/lan.js`: `Lan.ip` = webapis.network.getIp / systeminfo / WebRTC, or `arc_dev_lan_ip` set by
  hand; asks the /24, 40 at a time, 700 ms each, phones found before first `arc_dev_rx_phones`), then one long poll per phone; keeps running on
  the desktop page after the window closes (taskbar `#tray-share`, sessionStorage `rx_on` brings it back after a game). Opens: link -> **MyBrowser**
  (the Browser's new name, also http), text -> **MyNotes** (`apps/notes.js`, profile key `notes`, CSS classes `mn-*`: never `nt-*`, those are the Notify cards), picture -> **MyPhotos** (`apps/photos.js`,
  shrunk once to 1920x1080 + 320x180 thumb, IndexedDB `mypc-photos` per profile, 200 max, not backed up), video -> **MyVideos** (`apps/videos.js`,
  AVPlay through `AppVideo.attach` straight from the phone's URL; `<video>` without AVPlay; profile key `videos`), song -> **MyMusic** (MusicSrc
  source `lan`). History per profile `rx_hist`. Strings `js/core/i18n-share.js` (keep `rxPrivacy` true). Tests: `MYPC_ONLY=share` (fake phone
  `tests/lan-phone-mock.mjs` on 127.0.0.23, same protocol as LanServer).
  **Over the internet too (owner request 2026-11-13 (2), build 179, APK MyPCNative 7)**: Receiver's "Listen on" Automatic (default: internet
  while `NetMode` says online, this Wi-Fi in offline / home-network-only) / This Wi-Fi / Internet (`arc_dev_rx_via`). The TV has a random
  10 character code (`arc_dev_rx_code`, QR of `https://pc.geekspro.us/?sendto=<code>`, New code); a phone adds it (typed, the app's QR scanner ->
  `ShareOut.scanCode`, or the link -> `?sendto=`, kept in `arc_dev_st_net`) and writes Firestore `share/<code>/items/<id>` (rules `validShare`,
  TTL = the `items` policy of SETUP 4c): text / link, a photo shrunk on the phone (base64 JPEG <= 700 000 chars; the app reads it from its own
  server at 127.0.0.1), a bigger file = only the phone's address `u` (the TV says "needs the same Wi-Fi" when it can not reach it; Firebase has
  no free file storage). The TV lists (limit 10; 3 s for a minute after activity, 8 s window open, 30 / 60 s closed, never hidden), opens and
  deletes (taken) or marks `no` (failed); `share/<code>` { name, at, open } every 5 min. A phone browser without the app sends texts, links, photos. Receiver and Send to TV are on every My PC (owner 2026-11-13: "I can send from the PC to the TV too"). **Same player account = no code**
  (owner request 2026-11-13): a signed-in TV's Receiver writes `players/<uid>/tvs/<tv>` { code, name, at } with the account's token; Send to TV
  signed in with the same account lists them by itself ("Your TV", no Remove); the code is only for other users.
- **Apps saved on a USB drive for when the internet fails (owner request 2026-11-19, build 183, SDK API 23)**: `js/core/app-usb.js` (`AppUsb`) +
  strings `js/core/i18n-appusb.js`. An installed (store) app opened ONLINE is remembered (`AppUsb.want` in main.js `prepare`, TV-wide `arc_dev_appusb`);
  with a USB drive plugged in My PC FIRST makes `<drive>/MyPC/apps/<id>/` (owner: "create the app folder first"), downloads the app into
  `<id>/v<version>-<git tree sha 7>/` and only when every file is there writes `<id>/saved.json` (the switch) and removes the older copy (a
  half-saved copy is never used). Files = the GitHub tree (api.github.com `git/trees/HEAD?recursive=1`, one call per version / 24 h) minus
  tests / tools / docs / dot files / .md / .mjs..., or exactly `"offline": [...]` of mypc-app.json (`false` = never; Tangier TAXI lists its folders);
  4 MB Range pieces (1 MB + 150 ms gaps on the game page), unchanged files (same sha) copied on the drive (`tizen.filesystem.copyFile`);
  pages get the SDK `<script>` pointed at `__mypc/mypc-sdk.js` (saved from My PC's own base) and CDN scripts / styles saved to `__mypc/ext*`.
  Desktop start (`AppUsb.refresh(Cloud.apps())`) updates saved apps with a newer store version. **ONLINE ALWAYS WINS (owner rule)**: the copy
  opens only when `Cloud.fetchApp` failed AND a live no-cors request to the app's own entry failed just now (`AppUsb.pick`), or the online page
  gave no SDK hello in 6 s / timed out and the same check fails (`game-host.js`); never from NetMode's cached mode alone. It opens as
  `file://.../<key>/<entry>?mypc_usb=<depth+1>` in a frame WITHOUT allow-same-origin (on the TV every file:// page could share My PC's
  storage); postMessage '*' / origin 'null'; the SDK (API 23, `MyPC.offline`) serves the app's own `fetch()` (page XHR first, else the shell's
  `usbfile` message -> `AppUsb.readFile`) and a memory localStorage. Notify card `appusb`. Control Panel > System: switch (admin,
  `arc_dev_appusb_on`, on by default) + one row per app (OK = remove). Tests: `MYPC_ONLY=appusb` (section 54; the fake drive is served at
  https://usb-files.test). Not proven on a real TV yet: file:// frames, `deleteDirectory` / `copyFile` on Tizen 9. GUIDE.md section 22.
- **USB folders MyPC/Apps + MyPC/Data (owner request 2026-12-01, build 206, SDK API 28)**: app copies live in `<drive>/MyPC/Apps/<id>/`
  (was `MyPC/apps`; `AppUsb.migrate` renames it once per drive and page in two steps `apps` -> `Apps-moving` -> `Apps` since FAT does not tell
  the cases apart, or moves each app folder in when a drive has both; a copy left in `apps` is still found and replaced). Each app's own data
  folder `<drive>/MyPC/Data/<id>/` = `MyPC.files` (`js/core/app-data.js` `AppData`, bridge `files`, no prompt): the app sees it as `/`, any `..`,
  dot names, names FAT refuses = `bad-request`, messages never carry the real path, 16 MB per call, `nousb` without a drive. GUIDE.md section 26.
  Tests: `MYPC_ONLY=files` (section 59), migration in `MYPC_ONLY=appusb`.
- **Big apps as one zip (owner request 2026-12-01, build 207)**: `"zip": true` in an app's mypc-app.json = `AppUsb` downloads the asset
  `mypc-app.zip` of the app's GitHub release `v<version>` (api.github.com `releases/tags`, repo from the github.io address or `"repo"`; or
  `"zip": "<address>"`) to `<id>/<key>.zip` (key `v<ver>-z<asset id>`), unpacks it with `js/core/app-zip.js` (`AppZip`: stored / deflate via
  DecompressionStream 'deflate-raw', size + CRC-32 per file, one top folder dropped, dot files left out, `..` refused), removes the zip, then the
  pages / saved.json as always. No release or no zip = file by file (unchanged). The app's workflow is `sdk/zip/mypc-zip.yml` (zips the WHOLE
  folder with mypc-app.json: root, else docs/; release v<version>, `mypc-tree:` in the notes = skip when unchanged). GUIDE.md section 27.
  Tests: `MYPC_ONLY=appzip` (section 60; the release redirect is a real local server, routes do not see redirected requests).
- **Fast updates of big apps (owner request 2026-12-02, build 209)**: the same workflow also attaches `mypc-files.json` (path, git sha,
  size, commit, dir) and `mypc-patch-<old tree 12>.zip` from each of the last 10 versions (only changed / added files + `mypc-patch.json`;
  none when > 60% changed). `AppUsb` `delta()` for a `"zip": true` app with an installed copy: **build 214 (imad 2026-12-03:
  "a 1 MB patch still takes long, steps 2 and 3 slowest")** the installed folder is RENAMED to the new key (one `UsbFs.rename`, no copyFile
  per file, no rollback copy; mark `<id>/updating.json` { from, to } = a cut update goes on in that folder; a changed file is deleted before
  it is fetched; only changed files checked; progress written at most every 250 ms; each step's time `tm` on the start screen), the patch unpacked over them (`AppZip` `keepPrefix`), or <= 300 changed files from raw.githubusercontent at the
  commit, removed files never copied, every file checked by size (`UsbFs.list`), new list saved as `<copy>/__mypc/files.json`; anything
  off = the whole zip, SOFT codes (network, drive gone...) = later. `"delta": false` = never. Steps (`plan` / `step` / `sp` / `sx` in
  `arc_dev_appusb`, `AppUsb.stepsView`) shown on the start screen (`GameHost.loadingSteps`, `#game-loading-steps`). GUIDE.md section 28.
  Tests: `MYPC_ONLY=appdelta` (section 61, runs the workflow's own script between `MYPC-DELTA-BEGIN` / `END` on real git commits).
  Not proven on a real TV yet (copyFile of ~2000 files, UsbFs.list sizes).
- **Speech to text (API 24, owner request 2026-11-20)**: `js/core/stt.js` (`Stt`) + strings `js/core/i18n-stt.js` (keep `sttPrivacy` true),
  Control Panel > **Speech to text** (page `speech`, per profile key `stt` { on (off by default), lang auto / en / fr / es / ar, engine auto / ai }, Try it).
  Engines: the phone's own recognizer (Buttons mode phone whose hello has `caps.sr`: Chrome on a phone; protocol `stt` / `sr` in controllers.js +
  gamepad.js), this computer's own (never on the TV / in the APK WebView), else the phone's (or device's) mic via `Mic` (16 kHz WAV, stops on silence)
  written down by a managed AI service with `transcribe` (Gemini, OpenAI, Groq whisper-large-v3-turbo). Card `Notify` id `stt` (shown even over a
  quiet app). Apps: `MyPC.stt` (enabled / status / check / listen / stop / cancel / on), bridge `stt` in bridges.js (microphone permission once per app);
  while an app has `on('text')` the phone's mic button / Record key (`record` action) listens for it (`GameHost` -> `api.sttButton`). My PC's menu
  cancels. No APK change needed. GUIDE.md section 23. Tests: `MYPC_ONLY=stt` (section 55: TV + phone, fake Gemini, fake phone recognizer).
- **Open in My PC's apps + delete on USB (API 25, owner request 2026-11-27, build 188: "in MyDrive a photo opens in MyPhotos, a video in
  MyVideos, music in MyMusic; delete USB files and folders")**: `MyPC.open(file, { list, folder, from })` (bridge `open`, `js/launcher/app-open.js`
  `AppOpen`, strings `js/core/i18n-open.js`). **Over the app, no reload (API 26, owner request 2026-11-28: "it unloads MyDrive, goes back to My PC
  and reloads it with the loading screen: very bad", build 190)**: on the game page `AppOpen.request` holds the app (`GameHost.hold`: paused, inert, onPause),
  `html.win-over-app` puts `#window` (z 42) above `.game-layer` (40) and `Win.open(id, arg, { onBeforeClose, onClose })` shows MyPhotos
  (`{ open }` album mode: one picture at a time, `GDrive.download` / `UsbFs.read`, shrunk to 1920x1080, next one read ahead, nothing saved, no
  Delete, the picture focused), MyVideos (`{ open }`; USB = AVPlay with `own: true`; Drive = `MusicSrc.url` through sw.js where there is one,
  else the file read whole, 150 MB max `AppOpen.VIDEO_MAX`, bigger = `too-big` and the app plays it) or MyMusic (`Music.playList` +
  `{ np: 1, back }`: ONE Back on Now playing closes it, the music goes on). Zoom from the tile (`from` rect in the app's px -> transform;
  **build 192, owner report 2026-11-28 "the zoom is not smooth"**: only `.win-zoom` moves, a plain card in the window's colour on its own GPU
  layer, keyframes transform + opacity only (never the window with its content, never border-radius / shadow / size), started 2 frames after
  the screen is built, 260 ms ease-out then the window fades in under it (140 ms); close = the same card shrinking back while the app runs;
  none on Perf tier low / reduced motion; measured at CPU x6: ~60 fps, worst gap 21-32 ms); once covered `html.win-covers-app` hides
  `#game-frame-box`. `GameHost.release` resumes the app at once on close; `AppOpen.justClosed()` keeps the
  closing key's release from the app; `teardown` calls `AppOpen.appGone()`. main.js routes keys to `Win` while `AppOpen.isOpen()`.
  `MyPC.init({ uses: ['photos' | 'videos' | 'music' | 'all'] })` (hello `uses`): only those open (`unsupported`), and `AppOpen.warm` gets them
  ready in idle time (window layer, `Music.init({ lite })`); none declared = all three. `MyPC.usb.remove(path)` = `UsbFs.removeAny` (file, or
  folder with everything; never a drive root); the app asks the user first. GUIDE.md section 24 + section 20. Tests: `MYPC_ONLY=open`
  (section 56). Not proven on a real TV yet.
- **MyMusic for games: `MyPC.music` (API 27, owner request 2026-11-30, build 202: "a driving game plays music and radio stations;
  list the saved playlists and favourite stations, play them, never load any UI, JSON only, the game has its own controls")**:
  `js/core/music-api.js` (`MusicApi.run(op, args, cb)` / `state()` / `watch(fn)` / `quiet(on)`) turns the profile's `music_lists` and
  `radio_favs` / `radio_recent` / `radio_custom` into plain JSON (never a path, Drive id or stream address) and the app's commands into
  `Music` calls; bridge `music` in `bridges.js` (no permission: the profile's own music), `init.bridges.music`. The player is the one
  that already plays under games (`Music.init({ lite })` on the game page, AVPlay first): **no MyMusic window ever opens**. Folder
  playlists are walked on demand (kept 5 min); a station's list (favs / recent / mine) is the queue (next = next station); playing a
  list adds it to `music_recent`, a station to `Radio.played`. While an app controls the music `Music.setQuiet(true)` keeps My PC's
  "cannot be played" card away (the app reads `state.error`). Changes pushed at most every 150 ms (no time ticks: `pos` + `ts`).
  SDK `MyPC.music` (playlists / tracks / stations / queue / playList / playStation / play / pause / toggle / next / prev / stop / seek /
  seekBy / setShuffle / setRepeat / state / onChange). GUIDE.md section 25. Tests: `MYPC_ONLY=musicapi` (section 58).
  **One sound at a time (imad 2026-11-30, build 204: "pause then play plays two songs at the same time")**: `stopEngine` stops BOTH players
  (AV and HTML), not only `engine` (null while a song is still opening), and each `AV.open` / `HTML.open` has a token (`tok`): an open a newer one
  or a stop replaced never starts playing; `AV.close` only closes an AVPlay Music opened (`mine`, AppVideo may own it). `playList` / `playStation`
  of what is already in the player goes on (`restart: true` starts it again). Test in section 58 (fails on build 203).
- **TV Game Mode (owner request 2026-11-28, package 3.2.0, build 193)**: Samsung's public config.xml key
  `<tizen:metadata key="http://samsung.com/tv/metadata/use.game.mode" value="true"/>` (Smart TV > Cloud Gaming > "Implementing a web app";
  no privilege, 2022+ TVs / Web Engine M85+; Seller Office refuses it for apps that also target older TVs) lets the TV use Game Mode for
  ALL of My PC. Samsung documents NO JavaScript call to switch it per game while running, so Control Panel > Gaming shows a status row
  (`js/core/game-mode.js` `GameMode.status()`: on / package (older than 3.2.0) / tv (Tizen < 6.5) / none), not a switch; turning it off is in
  the TV's own Game Mode Settings. Needs the new .wgt. Tests: unit section 11, `MYPC_ONLY=pads`.
  **Build 198 (imad 2026-11-29: "it does nothing; GeForce NOW makes the TV show a Game Mode message")**: the status now reads the INSTALLED
  package's metadata (`tizen.application.getAppMetaData`, `GameMode.hasKey()`; missing = 'package') and shows the package + Tizen version.
  Other Tizen apps (VibeLight, tizen-steam-link) say the TV switches at app START with this key; before Tizen 9 the WASM player's ultra low
  latency mode also switches it (needs video streaming, not usable for My PC); Moonlight 5.0 found the key had no effect on Tizen 5.0 and uses
  native `libavoc` `avoc_set_game_mode` (not reachable from a web app). Not proven on imad's TV yet.
  **Build 199 (imad 2026-11-29: "it has the new wgt; make it start Game Mode as soon as My PC starts")**: the key alone did nothing, and
  Samsung's guide says "Game mode uses WebRTC", so `GameMode.init()` (main.js, desktop AND game page) plays a **Game Mode stream** from the
  start: loopback RTCPeerConnection pair in the page, 960x540 canvas at 15 fps (`maintain-resolution`), one silent audio track (the guide's
  single audio + video track in one `<video>`), the guide's `a=imageattr` lines (FHD / UHD by `isUdPanelSupported`) on the offer, in a 2 px
  `#gm-stream` video bottom right. Only where `hasKey()` is true (tests: `window.MYPC_GM_FORCE`); tracks disabled while hidden; stops while
  `webapis.avplay` is open (open / close wrapped) and comes back after. Control Panel > Gaming: switch Game Mode (TV-wide `arc_dev_gamemode`,
  on by default) + rows "This TV" and "Game Mode stream" (off / starting / playing / paused / failed + why). **imad confirmed it works (2026-11-29).**
  **Build 200 (owner request 2026-11-29)**: on a game's page Play / Pause belongs to the TV (holding it opens the TV's Game Bar): `startGame`
  calls `Input.releasePlayKeys()` (unregisters MediaPlayPause / Play / Pause; the wrapped `registerKey` / `registerKeyBatch` skip them, whoever
  calls); an app whose hello asks `keys: ['media']` or `['buttons']` takes them back (`Input.takePlayKeys()`). The desktop page (fresh) keeps
  them = music play / pause. Test in `MYPC_ONLY=pads`.
- **Error reports (API 11)**: `js/core/reports.js` saves to Firestore `errors` (TTL `exp` 30 days, rules + index in `firebase/`): app load /
  start failures and timeouts from `game-host.js` (with why: no SDK answer, no `ready()`, given up), uncaught errors of built-in games, the
  SDK's reports (uncaught, rejections, failed files, handler throws, `MyPC.fail`, `MyPC.report`; sent even before `MyPC.init`), and My PC's
  own errors (`mypc`). Deduped (one report + count), 8 per app per page, 60 per TV per day, batched, offline queue. Switch: Settings >
  Privacy & security > Send error reports. Dashboard: App Store Manager > Errors (`#errors/<app id>`, store apps are `app-<id>`).
- **Bug reports (API 22, owner request 2026-11-13, for Tangier TAXI)**: `MyPC.bug(note, data, image)` = a report the PLAYER asks for (an app's
  button, e.g. the controller's Capture 17): note 500, data JSON 300 000 chars, JPEG data URL 600 000; `js/core/bugs.js` writes Firestore
  `bugs/<20 char id>` (app, appv, note, data, img, at, exp 30 d, model, ver, build, lang, where; **no TV code, no profile: the rules let
  anyone get / list them** so the developer (and Claude) read them with the web key); 10 per page, 50 per TV per day; the id comes back
  to the app. Privacy line in `privacyText` (4 languages). GUIDE.md section 15b. Test in section 38.
- `sdk/`: `mypc-sdk.js` (protocol `{ mypc: 1, type, data }`), `GUIDE.md` (for building new apps
  in other repos), `example/`.
  **`sdk/GUIDE.md` is the one source of truth for app makers**: every change to the SDK, the protocol, the controller,
  multiplayer, sensors, the manifest or the rules for apps MUST update it in the same commit (and `docs/phone-controller.md`
  for sensors). `docs/ai-build-prompt.md` is the short prompt the owner gives an AI by URL; it only links to the guide, so
  keep facts out of it (change it only when its links or the steps change).
- **Stream lists** (owner request 2026-11-11): the Manager's nav ends with an external link to the IPTV Xtream admin
  `https://imad-os.github.io/fb/` (the Cloudflare version: Worker https://iptv-lists.mypc-app.workers.dev + D1, code in `cloudflare/` of repo
  imad-os/fb, imad's folder `D:\frb\fb`; owner request 2026-11-11, was the Firebase admin https://iptv-8b60c.web.app/admin.html).
- `installer/`: the App Store Manager. **Add apps** (owner request 2026-11-20) checks, each time the Manager opens / Refresh, the owner's `g_`
  repositories AND every store app added by address (`InstallerLib.storeSources`: its own `url` + mypc-app.json, no typing again); it lists only
  new apps and apps with an update (in store + up to date = hidden, counted; menu badge `#nav-add`). It is a desktop-browser page (Firebase JS SDK from gstatic is OK
  there, never in the TV app). Also shows TV statistics and world records.
- `firebase/`: rules and owner setup steps (`SETUP.md`). After a rules change the owner must publish
  them again in the Firebase console. Tests use an in-memory Firestore (`fakeFirestore` in
  `tests/run-tests.mjs`); never let tests or scripts reach the real database.

- **Quit saves first (owner report 2026-12-03, build 213, SDK API 29: "the game did not save when I pressed Quit")**: Quit in My PC's
  menu = `quit()` in game-host.js (state `closing`): message `quit` -> SDK `onSave('quit')` (Promise waited), the page's own `pagehide` /
  `beforeunload`, `onDestroy`, then `bye`; 3 s max (`QUIT_MS`), 0.4 s for an SDK older than 29. Never remove an app's frame in the same
  tick as a message it must act on. Background = `flush` -> `onSave('background')`. The USB copy's localStorage (no origin) is kept by
  `js/core/app-ls.js` (`AppLs`, `game_<id>_ls` up to 64 KB, else IndexedDB `mypc-appls`), seeded through `UsbPage.build(..., { ls })`,
  changes as `ls` messages. GUIDE.md section 4. Tests: `MYPC_ONLY=quitsave` (section 64), `appusb`.
- **Every device, the newest progress (owner request 2026-12-08, build 216, SDK API 30)**: with a player account a game's saves go up at
  every opening of My PC's menu over it (`onSave('pause')`, game-host `cloudSave` -> `Accounts.flush`) and at Quit before `?from=` loads
  (`main.js goHome`, 6 s, card `acct-up`); opening reads the account first (build 215 rules: the online copy wins). Cloud badge `.cb` on
  desktop / Start icons from `Accounts.gameStates(pid)` (synced = NO badge, owner request 2026-12-11 build 219: it is the normal state, Voice Guide still says it / pending / syncing = orange / new = blue = came from another device, `arc_dev_acct_new`,
  cleared by `Accounts.seen` when it opens here), redrawn by `Accounts.onState`. `SaveLog` lives in the game's saves `game_<id>__mypc`
  (travels with them; ids are the full game id, `app-<id>` for store apps) with `dk` / `dm` / `dv` (`Device.kind()`), `SaveLog.where(e)`.
  Strings `js/core/i18n-sync.js`. Tests: `MYPC_ONLY=multisave` (section 65).
- **Control Panel > Installed apps (owner request 2026-12-03, build 212)**: page `apps` lists store apps; sub `app` = details (dates from
  `Cloud.installedAt` + `AppUsb.details` / `find`, size, files, method, saves), sub `saves` = Save history (`SaveLog`, js/core/save-log.js,
  profile key `save_log`, 10 per app, written by game-host `save` and bridges `files` write). Remove downloaded files = `AppUsb.remove` (admin,
  saves kept); Delete saved data = `game_<id>_data` + its log. Strings `js/core/i18n-apps.js`. Tests: `MYPC_ONLY=installed` (section 63).
- **Xbox (owner request 2026-12-22, build 220)**: My PC runs in Microsoft Edge on an Xbox (the web version, https://pc.geekspro.us/). `Xbox.on` =
  `Xbox` in the user agent or `gamepadInputEmulation` in navigator (tests: `window.MYPC_XBOX`). `js/boot/xbox-frame.js` (index.html, before
  loader.js, hosted, no package change) keeps the page Edge opened and runs My PC in one frame (`#mypc-frame`, `?xb=1`): a page change leaves full
  screen, and `?play=` / `?from=` change the page, so full screen is asked for the OUTER page. Never `window.top.location` from My PC there.
  `js/core/xbox.js`: `enter / exit / toggle / onChange`, cards (ids `xbox-full` refused -> the next click does it, `xbox-pad` "Use game controls", `pad-xbox` View
  held, `xbox-exit`). Desktop: `fullscreen` icon first and focused at start (label turns to Exit full screen), only on an Xbox; no Get the app, no Game
  controller, never `.compact`, no touch pad. Input (`XB` in input.js): **View held 0.7 s = `guide`** (the Xbox button never reaches a page), a Menu press
  over 0.5 s is Edge's, arrows / Esc sent together with the D-pad / B count once (`MIRROR_ON`), pad stick + A + B ignored while Edge's pointer moves
  (`pointing`), Edge's key codes 195-214 only when no pad is seen. B with the pointer = browser Back = one kept history step (`guard`) -> `Input.systemBack()`.
  Names of the console's own buttons (View, Menu ☰) are allowed only in the Xbox texts. It runs on the owner's One X (2026-12-25; see build 222 below). Tests: `MYPC_ONLY=xbox` (section 67).
- **An Xbox that does not say so + a quicker controller (owner report 2026-12-25 from his One X, build 222)**: Edge there has no `Xbox` in its user agent and no `gamepadInputEmulation`: no Full screen button, games
  got `device.kind` 'pc'. Now `Xbox.on` = named, or **told by the player** (`arc_dev_xbox` '1' / '0', this device only: in the TV backup's `SKIP`; read by `js/boot/xbox-frame.js` too: keep both tests the same). `Xbox.maybe()` (Edge on
  Windows, not told no, not installed as an app) = the Full screen icon is there and its first press asks `Xbox.ask()`; Yes = `tell(true)`, the outer page starts again in the frame. `Xbox.look()` once per browser version: the WebGL renderer
  and `userAgentData` may still name it. Control Panel > Gaming > "This device is an Xbox" wherever `Xbox.may()`. `App.confirm` has `onBack` (Back is no answer). **Controllers for installed apps are read every 4 ms while one runs**
  (`Input.fastPads`, set by game-host's `setState`; computers and Xbox only, never a TV / phone): once a frame, a press reached the app a whole frame late (median age at the app's frame 16.8 -> 7.1 ms). Tests: `MYPC_ONLY=xbox` (67), `MYPC_ONLY=padlag` (69).
- **Vibration for apps (owner request 2026-12-22, Xbox; build 221, SDK API 31)**: `MyPC.gamepad.vibrate(strong, weak, ms, dev)` / `vibrates(dev)`: the
  SDK posts `vib`, `game-host.js` plays it with `Input.vibrate` (Gamepad API `vibrationActuator`, at most 1 s) only while the app runs, so
  "Read the controllers directly" stays blocked by default (owner decision 2026-11-13). Not proven on a real Xbox. Tests: `MYPC_ONLY=vibrate` (section 68).
- **Uploads (audit 2, build 220)**: `Accounts` keeps a part in `arc_dev_acct_parts` until the server answered (a page change cuts requests); never
  take it off before. Only a 400 / 401 of the token server signs a player out. A bridge that
  asks a permission first checks after the answer that the app still wants it (`micRun`: `mic !== mine` = `cancelled`). Tests: `MYPC_ONLY=cutsave` (section 66).
- **Audits (owner request 2026-12-02)**: `AUDIT_LOG.md` = what each whole-app review checked, fixed and left as ideas (newest first);
  add to it at every audit. Rules from audit 1 (build 210): a time saved on the device that is AHEAD of the clock counts as due / not
  fresh (`Date.now() < at`); `App.confirm` while one is open waits its turn (never replaces it); world records are whole numbers
  >= 0 (never `| 0`) and a write the rules refuse is dropped from the queue; app messages that write (`save`, `score`) need `mine(e)`.
  Tests: unit section 12, `MYPC_ONLY=audit` (section 62).

## Rules that always apply
- **Buttons are A B X Y + the +, always (owner rule, repeated many times).** Every pad or hint with face buttons (phone controller, the shell's
  touch pad over apps, the SDK's `MyPC.pad`, the VirtualPad library, games, on-screen hints, docs, examples) uses A B X Y in the Nintendo
  places, each sending what the same button of a real Nintendo pad sends. **Owner decision 2026-11-11 (imad: "my real A must do OK and B Back,
  like before"): by LETTER on every controller: A = button 0 = OK / jump, B = 1 = Back / run, X = 2 and Y = 3 = run, + = menu** (was A right = run + back). Never A B C, never a ☰ / "Menu" button: pause / menu is the Nintendo-style **+** button (top centre of the pad). Check this before
  you ship any control or hint.
- One app or game at a time, full screen; free everything on close (iframes, timers, AudioContext).
  No allocation per frame in games.
- Every screen must work with the TV remote alone (arrows, OK, Back) and Voice Guide.
- Strings in all 4 languages.
- Run `npm test` (Playwright; in the cloud container use `CHROMIUM_PATH=/opt/pw-browsers/chromium`)
  and add tests for new behaviour.
