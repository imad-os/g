# My PC audit log

A running record of whole-app reviews: what was checked, what was found, what was changed, and the ideas that were
left for later. Newest audit first. Each audit lists its build and how to re-run its tests.

---

## Fix: the Xbox not recognised, the controller a frame late (2026-12-25, build 222)
Owner, from the real Xbox One X: "it doesn't recognise the xbox, it doesn't show the full screen button ... 60 fps but it feels delayed".

- Edge on that console gives neither of the two signs build 220 looked for, so My PC took it for a computer. What it sends instead is not known here (its exact name comes with the next error or bug report). So it no longer
  hangs on a sign alone: Full screen is on the home screen of every Edge on Windows, and its first press asks "Is this an Xbox?" (remembered on this device; Control Panel > Gaming changes it).
- The controller was read once a frame and handed on by message, which made every press a whole frame late for an app: now every 4 ms while an app runs, on computers and the Xbox only.
- Checked in Chromium with the user agent of Edge on Windows, not on the console. Tests: `MYPC_ONLY=xbox` (section 67), `MYPC_ONLY=padlag` (section 69).

---

## Feature: My PC on an Xbox + audit 2 (2026-12-22, build 220)
Owner: "add support of Xbox, it will run from the Edge browser of an Xbox One; support its controller; when an Xbox is detected show a new
button on the home screen to go full screen; also check the whole app for more improvements and bug fixes".

**Not tried on a real Xbox yet**: checked in Chromium with Edge's Xbox user agent and made-up controllers. What public sources say about Edge
on the console is in CLAUDE.md ("Xbox"); each doubtful point has a second way (below).

- Xbox: `js/boot/xbox-frame.js` (the page Edge opened stays and holds My PC in one frame, so full screen survives a game opening / closing),
  `js/core/xbox.js` (`Xbox`), strings `js/core/i18n-xbox.js`. Full screen = first icon of the desktop, focused at start; Edge refusing it to a
  controller press = a card, then the next click does it. Input: D-pad also sent as arrow keys counts once, View held = Home, a long Menu
  press is Edge's, the stick / A do nothing twice while Edge's pointer is on, the browser's Back = one Back (never closes a game).
- Checked in the audit: storage, accounts sync, cloud, updater, notify, focus, input, save log, `AppLs`, game host (save, pause, quit), the
  router, the virtual pad's multi-touch, the app bridges, pages built from a USB copy, `AppData`, `AppOpen`.
- Found and fixed:
  1. **Progress could be lost online**: an upload took its parts off the "to upload" list (`arc_dev_acct_parts`) BEFORE the server answered.
     A game opened or closed at that moment (page change = the request is cut): never uploaded, shown as saved, and another device's
     older copy could then replace it with nothing in Earlier copies. Now a part leaves the list only once uploaded and not written again since.
  2. A busy or blocked Google sign-in server (429 / 403) signed the player out of the account; now only a refused token does (400 / 401).
  3. A save over the app's 64 KB, or on a full device, was dropped silently; now a card "Progress not saved" (once) + an error report.
  4. A cut address (`?from=%E0`) stopped My PC at start.
  5. **The microphone could record unseen**: an app that stopped (press-to-talk let go) while "Allow the microphone?" was still open got a
     recording after Allow, with no red microphone sign and no way to stop it. Now it never starts; the app's `MyPC.mic.start` = `cancelled`.
  6. An app opened from its USB copy: `url(a.png)` in a stylesheet was replaced as plain text, so `url(big-a.png)` broke too (and an `<img>` whose
     `alt` is the file's name lost its picture). Each address is replaced whole now.
  7. MyBrowser in mouse mode (what an Xbox with Edge's pointer gets): after Guide went to the buttons on top, a page whose script keeps calling
     `focus()` took the keyboard back 0.2 s later (`Guide on a gamepad gets out of the page` failed with Chromium 1254). My PC takes it straight
     back until the pointer moves over the page or OK gives it the keyboard (`inert` alone does not stop such a page).
- Left as ideas: `MyPC.files.write` rewrites a file in place (a power cut in the middle leaves half a file: write a new one, then rename); `TODO.md` describes the app of long ago (tasks already done); the browser suite takes about 13 min in one piece and stops at
  its first timeout (it could run its sections side by side); on Windows with `core.autocrlf` the check "the copy inside sdk/mypc-sdk.js is
  the same library" fails only because of the line endings.
- Whole suite compared with build 219 on the same PC (Windows, Chromium 1254): nothing new fails. Failing before and after: the calendar holidays source,
  the Morocco clock (this Chromium already knows the change), the Android app's native sensors in section 35; `appdelta` needs the `zip` command.
- Tests: `MYPC_ONLY=xbox` (section 67), `MYPC_ONLY=cutsave` (section 66; fixes 1 to 6: its checks fail on the old code), section 21 (fix 7).

---

## Audit: saving and loading progress (2026-12-09, build 217)
imad: "saving and loading need a real fix: check all code related to save progress data, players must not lose their progress; if they
played offline it must save locally, and when connected use the most recent one, online vs local, prioritizing the most recent one".
- Checked: every path that writes or reads saves: `Store` (storage.js), `game-host.js` `save` / `api.save`, SDK `onSave` (pause, quit,
  background), `AppLs` (USB copy localStorage), `SaveLog`, the TV backup (`Backup.restore` only on a fresh TV, never over saves), the
  account sync (`Accounts` sync / reconcile / write / pull / flush / restore), the pulls before a game and at start, `Cloud` times.
- Found: (1) build 215 let the ONLINE copy win every conflict, so progress played offline after another device was replaced (kept only in
  Earlier copies): the opposite of "most recent". (2) Any write marked a game as changed, even the same value again (games that save what
  they loaded at start). (3) Times came from each device's own clock (a TV set by hand hours off picked the wrong copy). (4) Offline on the
  desktop, a failed upload was never tried again until the next save or restart. (5) A game kept open on a page (PC tab) while another
  device played could put its stale save over the newer one at the next pause; a pull that timed out on the game page was dropped silently.
- Changed: conflicts are decided by WHEN each copy was PLAYED: local = the time of the last real change (parts map now keeps times),
  cloud = `_pt.pg` / `_pt.ps` ("<played>@<stamp>", ignored when a pre-217 build rewrote the part) else the part's stamp; the loser of a game
  is kept in Earlier copies (`src` here / online), a card says which won. Same-value writes are no change (`Store` hooks get `changed`).
  Server time: `Cloud.now()` learns the offset from every write's `updateTime` and query `readTime`, kept in `arc_dev_clock_off` (not in
  the backup). Desktop retries uploads 30 s .. 10 min and at the `online` event. Game page: My PC's menu reads the account first
  (`Accounts.peek`) and, like a late pull or coming back from the background after 1 min, newer online progress of the running game
  gives a card + "Load the newer progress" in the menu (`Accounts.useOnline`, restarts the game) while that game's saves are held
  (`Accounts.hold`: neither uploaded nor replaced); ignored, the most recent wins after Quit.
- Left as ideas: an app that keeps progress only in its own site `localStorage` (not `MyPC.save`) is never synced (the guide says so);
  a pre-217 device still lets the online copy win.
- Tests: `MYPC_ONLY=accounts` (section 36: most recent wins both ways, played vs uploaded time, same value, clock 6 h off, back online,
  late pull, useOnline), `multisave` (section 65: a PC game left open while the TV plays on).

---

## Feature: one game's progress on every device (2026-12-08, build 216, SDK API 30)
imad: "true multi device cloud saving: play on the TV, go on on the phone, then the PC, always where I was; upload on every pause and
exit; on open the most recent saves; a badge on the icons (synced / not synced / new from another device); the save history says which
device saved".
- Checked: the account sync (build 215) already read the cloud before a game opened, but uploaded only 5 s after a change on the
  desktop page: a Quit went straight to `?from=` and the game page never uploaded; the pause menu saved nothing.
- Changed: My PC's menu over a game = `onSave('pause')` + upload (`GameHost` `cloudSave`, `Accounts.flush`); Quit = upload before
  the desktop shows (`main.js goHome`, 6 s max, card "Saving your progress online"); one sync at a time (`runSync`).
  The save history moved into the game's own saves (`game_<id>__mypc`, so it travels with them) with the device (`dk` tv / phone / pc,
  `dm` model, `dv` id; `Device.kind()`). Cloud badge on desktop / Start icons (`Accounts.gameStates` / `onState`, `.cb` in launcher.css),
  "Online progress" row + device in Control Panel > Installed apps.
- Left as ideas: the desktop left open does not poll the account (Firestore reads); it re-reads at start, after a Quit and when shown again
  after 2 min. Profiles without a player account stay on their device (orange / no badge).
- Tests: `MYPC_ONLY=multisave` (section 65: TV, phone and PC on one fake account), `accounts`, `quitsave`, `installed`.

---

## Fix: fast updates of big apps were still slow (2026-12-03, build 214)

Reported by imad: "the new patch zip system is not fast: even when there is only 1 patch file of 1 MB it still takes long,
and the slowest parts are the second and third steps".

### What was wrong

1. **"Keeping the files that did not change" copied every one of them.** Build 209 made the new version in a new
   folder, so each unchanged file (about 2000 in a big game) was copied on the drive with `copyFile`, one call each,
   before the patch was even downloaded. On a USB drive that is minutes, whatever the patch's size.
2. **One localStorage write and one start screen update per file.** The progress record was written for every file
   copied or checked.
3. **"Checking that every file is in place" read the size of every file** of the app, not only the ones that changed.

### What changed

- The installed folder **takes the new version's name** (one `UsbFs.rename`), then the patch is unpacked over it (or the
  changed files are fetched), removed files are deleted. No file is copied. A note `<id>/updating.json` { from, to } is
  written before the rename, so a cut update goes on in that folder at the next try (no second rename), and removed once
  `saved.json` points to the new version. A changed file is deleted before it is fetched (an old file of the same size
  was taken as already there). Patched updates keep no older copy for a rollback (the whole zip / file by file still do);
  Control Panel still shows the version before.
- Only the changed files are checked by size; progress is written at most every 250 ms.
- **Each ticked step shows how long it took** on the start screen (`tm`, "· 2.4 s"), so the next slow update says which step.
- GUIDE.md section 28.

### Tests

`MYPC_ONLY=appdelta` (section 61): no file copied and one rename on the 1.0.0 -> 1.1.0 patch, nothing left but `saved.json`
and the new folder; an update cut by a network error goes on in the renamed folder; the changed files one by one are all
fetched again. Also `appzip`, `appusb`, `installed`, unit tests.

### Not proven on a real TV

The rename of a folder of ~2000 files on Tizen 9 (`UsbFs.rename`) and the real time of each step. imad's next update will
show the times.

---

## Fix: progress lost on Quit (2026-12-03, build 213, SDK API 29)

Reported by imad: "I played a game and it did not save when I clicked Quit in My PC's menu over the game".

### What was wrong

1. **Quit closed the page at once.** `GameHost.exit()` posted `destroy` to the app and removed its frame in the same
   tick. `postMessage` is asynchronous, so the app's `onDestroy` never ran, and the message listener was removed with
   it, so any `save` message still on its way was dropped too. Games that save in `onDestroy`, in `pagehide` /
   `beforeunload` (games made for a browser) or right before closing lost that progress every time.
2. **The USB copy had no real localStorage.** Installed apps open from their USB copy by default (build 194), as a
   page with no origin of its own (srcdoc, sandbox `allow-scripts`; build 196). Its `localStorage` was a memory copy,
   so everything a game kept there was gone at every Quit (or any page change). Only `MyPC.save` survived.
   Built-in games were not affected (same page, `host.save` is synchronous).

### What changed

- **Quit saves first** (`quit()` in `js/launcher/game-host.js`, also used by remote shortcuts through `GameHost.exit`):
  state `closing` (menu hidden, no key reaches anything), the app gets `quit`; the SDK (API 29) calls the new
  `onSave('quit')` (it may return a Promise), then fires the page's own `pagehide` / `beforeunload` listeners, then
  `onDestroy`, then answers `bye`. Saves, scores and localStorage changes made meanwhile arrive before `bye`.
  Limits: 3 s for an API 29 app (`QUIT_MS`), 0.4 s for an older SDK copy that cannot answer (`QUIT_OLD_MS`).
  Bridges (`MyPC.files`, `MyPC.drive`, `MyPC.net`...) still answer while closing.
- **My PC going to the background** sends `flush`: the SDK calls `onSave('background')` (the TV may close My PC
  without asking). Nothing closes.
- **The USB copy's localStorage is kept** (`js/core/app-ls.js`, `AppLs`): the page is built with the saved values
  (`UsbPage.build(copy, cb, { ls })`, JSON escaped for a `<script>`), each change is sent as an `ls` message and written
  0.4 s later, on Quit and on `pagehide`. Per profile and app: up to 64 KB in the profile key `game_<id>_ls` (backed
  up, synced with the player account), bigger on this TV only in IndexedDB `mypc-appls`, over 5 MB not kept (error
  report). It is not the same storage as the online version's (that belongs to the app's site): `MyPC.save` /
  `MyPC.files` are still what an app should use.
- GUIDE.md section 4 (`onSave`, "Quit saves first", lifecycle), section 11 checklist, section 22 (localStorage in the
  copy); "Saving..." in 4 languages (Voice Guide while closing).

### Tests

- `MYPC_ONLY=quitsave` (section 64): an `onSave` Promise is waited for; saving in `pagehide` and in `onDestroy` keeps the
  progress; an `onSave` that never ends closes after the limit with what it saved; an API 28 app closes after the short
  wait; the USB copy's localStorage goes through My PC (also over 64 KB, text that looks like HTML).
- `MYPC_ONLY=appusb` (section 54): the real USB copy's localStorage survives a page change between two starts.
- Two old checks pinned the SDK's API number (`=== 27` / `=== 28`); they now check `>=`.

### Not done / ideas

- Not proven on a real TV yet (a Quit with a game that saves in `onSave`, and the USB copy's localStorage).
- The online and USB versions of an app still have separate `localStorage`; only `MyPC.save` is shared. Copying the
  online one into the USB copy would need the app's own page to hand it over (a later SDK call, if wanted).
## Change log: Installed apps in Control Panel, 2026-12-03 (build 212)

Requested by imad: an "Installed apps" section in Control Panel with, for each app, when it was installed, when it was
last updated, its size on the USB drive, its file count, the last save and the last 10 saves behind a "More" button,
plus an option to remove the app's downloaded files so it downloads fresh at the next launch.

### What changed

- **Control Panel > Installed apps** (the page was called "Apps"): each store app with version, size and last save; OK opens
  its details: Version (and a newer one when known), Type, Installed on, Last updated (+ the version kept for rollback),
  Runs from, Installation method (release package / individual files / incremental update), Storage location, Size on USB
  drive, Number of files, Website, Source code (github.io address), Last opened + total time (Playtime), Saved data, Last
  saved, **Save history** (the last 10, newest first), **Remove downloaded files** (admins; asks first, Cancel focused; saves
  and the app's MyPC/Data folder are kept; the next opening installs it again with the progress bar) and **Delete saved data**
  (asks first; this profile's `game_<id>_data` and its history; the USB data folder is kept). Info rows are `set-passive`.
- `js/core/save-log.js` (`SaveLog`, profile key `save_log`): time, key / path and size of each `MyPC.save` (game-host.js)
  and each `MyPC.files` write (bridges.js), 10 per app, the same key within 10 s merged. Never the data itself.
- `AppUsb.details(id)`; the saved record now keeps `n` (files), `ins` (first installed), `upd` (last update), `zip`;
  `AppUsb.find` copies carry `n` / `how` / `pv` from saved.json (copies installed before build 212 get their count from there).
  `Cloud.installedAt(id)`. Strings `js/core/i18n-apps.js` (en, fr, es, ar).

### Notes / ideas left

- A player account's cloud copy can bring deleted save data back if another device still has it (accounts merge, they never
  delete keys); a "delete everywhere" would need the account sync to carry deletions.
- Only store apps are listed; built-in games could get the same details page later.

### Tests

`MYPC_ONLY=installed node tests/run-tests.mjs` (section 63); the full suite checks that `MyPC.save` is noted (section 26).

---

## Audit 1: 2026-12-02 (build 210)

Requested by imad: "check the whole MyPC app for bugs, refinements and improvement opportunities, and keep a log file
of everything you did".

### How it was checked

- **Baseline**: `node tests/unit-tests.mjs` (all passed) and the full browser suite `node tests/run-tests.mjs`
  (Playwright, `CHROMIUM_PATH=/opt/pw-browsers/chromium`) on `main` at build 209.
- **Strings**: a script loaded `js/core/i18n.js` + every `js/core/i18n-*.js` and compared the four languages key by key,
  then looked for every `I18n.t('...')` / `data-i18n` key used in `js/`, `app.html` and `games/` that is not defined.
  Result: **en / fr / es / ar are complete (0 keys missing)**; the only "undefined" keys belong to the loader's own
  string table (`js/boot/loader.js` `T()`), which is correct.
- **HTML injection**: every `innerHTML` / `insertAdjacentHTML` in `js/` (21 places). All are fixed SVG / icons, QR codes
  or text that goes through `esc()`; names from the store, radio stations, phones, push notifications and web pages are
  always set with `textContent`. Nothing to fix.
- **Timers**: every `setInterval` in `js/` (32). Each one is cleared when its screen / app closes or is a single
  page-long timer. Nothing to fix.
- **Unguarded `JSON.parse`**: every call outside a `try` (10). All parse our own data, except NetLink's offer / answer
  strings (fixed below).
- **Messages from installed apps** (`js/launcher/game-host.js` `onMsg`, SDK `onMessage`): source and origin checks.
- **USB file system** (`js/core/usb-fs.js`): path checks before every write / delete.
- **Zip installs and fast updates** (`js/core/app-zip.js`, `AppUsb.delta`): names that climb out of the folder,
  zip64, sizes, CRC, the patch check, the final size check. Read through; no bug found.
- **Cloud**: world records queue (`js/core/world.js`) against `firebase/firestore.rules`, Google token refresh (already
  shared between parallel requests), backups.
- **Times saved on the device**: every `Date.now() - <saved time>` comparison (about 50), looking for checks that stop
  working when a saved time is ahead of the clock.
- **Service worker** of the web / phone version (`sw.js`).
- **Dialogs** (`App.confirm` in `js/launcher/main.js`) and who calls them at the same time.
- **Quiet update restart** (`js/launcher/updater.js`).

### Found and fixed

| # | Where | Problem | Fix |
|---|-------|---------|-----|
| 1 | `js/core/world.js` | `score \| 0` turned any score above 2,147,483,647 into a **negative** number. Firestore's rules refuse negative scores, and the queue only moved on after a success, so **one refused record blocked every later world record of that TV for good**. `Infinity` became 0. A game id the rules refuse (capitals, `_`) blocked it the same way, and so did one bad entry already in a game's list. | Scores are whole numbers up to 8e15 (`Math.floor`, never `\| 0`); Infinity, negative scores and ids the rules refuse are never queued; a write refused by the rules (`http 400` / `http 403`) is dropped instead of retried forever; entries the rules would refuse are left out when the list is merged (`ok()`). |
| 2 | `js/launcher/game-host.js` | `MyPC.score(Infinity)` / non-numbers went into the local top 10. | `submitScore` takes only finite scores >= 0. |
| 3 | `js/launcher/game-host.js` | `save` and `score` messages were taken from the app's frame **whatever page it showed**: an app that went on to another site (a link) let that site write the app's saved data and post scores. Every other bridge already checked the origin. | `save` and `score` need the app's own origin (`mine(e)`), like the other bridges; `save` needs a string key. |
| 4 | `js/core/netlink.js` + the same code in `sdk/mypc-sdk.js` | A broken offer / answer string (anyone can write a room request) made `unpack()` **throw at once** instead of rejecting: the host's `RTCPeerConnection` was never closed and the caller got an exception in the middle of its polling. A broken compressed string also left unhandled rejections. | `unpack()` always returns a promise (a broken string = a rejection, the connection is closed by the existing handler); the stream writes have a `.catch`. Both copies stay identical (test in section 31). |
| 5 | `js/launcher/main.js` | **A second `App.confirm` replaced the first one** while it was open: the first question's answer never came. Example: an app asks for the microphone while My PC asks "Allow notifications?" 1.5 s after the app is ready; the microphone question is lost, the bridge waits forever (no more permission questions on that page) and the app stays paused under the held state. The focus stack also grew by one each time. | A question asked while another is open waits and opens right after the first is answered (`waitingDialogs`). Each one gets its own answer. |
| 6 | `js/core/usb-fs.js` | `UsbFs.removeAny()` (deletes a folder with everything in it) only refused a whole drive; it relied on every caller to check that the path is inside a plugged drive. | It now checks `inside()` itself (defence in depth: `MyPC.usb.remove`, `MyPC.files`, `AppUsb` all pass drive paths already). |
| 7 | `sw.js` (web + phone app) | Every `ok` answer was cached, including **206 pieces** of songs / videos (Range requests: `cache.put` fails, unhandled rejection each time) and the **APK** in `downloads/` (megabytes). Offline, **any missing file got `index.html`**, so a missing script was "loaded" as HTML (syntax error instead of a clean failure). | Only whole `200` answers without a Range header are cached, never `downloads/`; offline, only a page (navigation) falls back to `index.html`, anything else fails cleanly. |
| 8 | 11 places (`backup.js`, `gdrive.js`, `app-live.js`, `app-usb.js`, `bridges.js`, `netmode.js` x2, `radio.js` x3, `dynwall.js`) | Times saved on the device were compared with `Date.now() - saved < N` / `> N`. If the TV's clock was once ahead (a TV that starts before it has the network time, or a time zone fix) and then corrected, the saved time is **in the future**: the daily cloud backup, the Google client refresh, the apps' "newer version" check, the USB copy re-check, the AI services refresh and the network mode check **stopped until that date**, and the radio lists / cloud map stayed "fresh" until then. `push.js` and `main.js syncDue` already handled this. | A saved time ahead of the clock now counts as "due" / "not fresh". |
| 9 | `js/launcher/updater.js` + `main.js` | The quiet restart for a downloaded update waits for 10 min without use, but "use" only counted `keydown` / pointer / touch / wheel: **a person using only a game controller or the phone controller** on the desktop could see My PC restart under them. | Every action of every device that reaches the router counts as use (`Updater.used()` from `route()`). |

### Tests added

- `node tests/unit-tests.mjs`, **section 12**: world records (2^31+ score, Infinity / negative / bad id never queued,
  a refused write does not block the next one, offline keeps the queue) and NetLink (a broken offer string rejects and
  closes the connection). Checked to fail on the code before the fix (4 of 5 checks failed; the 5th is the unchanged
  offline case).
- `MYPC_ONLY=audit node tests/run-tests.mjs`, **section 62** (also part of the full run): two questions at once both get
  their answer in order; `sw.js` in a fake worker: no 206 / APK caching, a missing script offline fails, a page gets the
  start page.

### Test results (build 210)

- Unit tests: all pass.
- Full browser suite: 1,619 checks passed, 5 failed. **3 of them fail the same way on `main` before this audit**
  (checked in a clean copy of build 209 with `MYPC_ONLY=musicapi`, `calendar`, `clock`): the radio station's `works`
  field in section 58, the Moroccan holidays source in the calendar section, and the Morocco clock fix (the test browser's
  own time zone data). The other 2 (MyMusic "Right on the bar moves 10 s forward", Receiver "Stop receiving") pass when
  their sections run alone (`MYPC_ONLY=music`, `MYPC_ONLY=share`) on both `main` and this build: timing-sensitive in the
  long run, not caused by these changes.
- The 3 failures that already existed are worth a look in a later audit (they look like test-environment dates, not app bugs).

### Ideas not done (for later)

1. **Saved data over the quota is dropped silently** (`MyPC.save`, 64 KB per app, `game-host.js` `SAVE_QUOTA`): the app
   is never told. A `save` answer with an error (or an `onError`) would let apps warn the player. Needs an SDK API bump
   and a GUIDE.md change.
2. **A shared helper for saved times** (`Clock.age(at)` that returns `Infinity` for a time ahead of the clock) so new code
   cannot repeat bug 8. The same pattern is still in `js/boot/loader.js` (`boot_bad_build` 30 min retry): that file is in
   the package, so it changes only with a new .wgt.
3. **`TODO.md` is out of date**: it still asks for "ES5 / Chromium 56 compatible code" and calls the app "Arcade", while
   CLAUDE.md says Tizen 8+ / Chrome 108 and "My PC". Worth rewriting or archiving so nobody follows the old rules.
   `package.json` still has the name `arcade-tv` and an old description.
4. **The full browser suite is long** (62 sections, one browser, one after the other). Running independent sections in
   parallel browser contexts (or splitting `run-tests.mjs` by area) would make every change cheaper to check.
5. **World records rules**: `firestore.rules` caps scores at "int"; a game with huge scores (idle games) is now kept at
   8e15. If such games come, a `double` field or a string score would be needed.
6. **Dialogs and Voice Guide**: a question that waits behind another one is only announced when it opens; nothing to
   do now, but worth a check on a real TV with Voice Guide on.
7. **Not checked on a real TV** (as before this audit): zip installs, fast updates (`copyFile` of ~2000 files,
   `UsbFs.list` sizes), USB copy `srcdoc` pages, `MyPC.open` over an app. These remain the riskiest untested parts.
