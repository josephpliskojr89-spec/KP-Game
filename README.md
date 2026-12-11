# K-Pop Agency Manager

A PC career management simulation set inside a fictional Korean
entertainment company. You are an A&R Manager with a boss, a budget, a
deadline — and a roster of procedurally generated people you will never
fully know. Scout, sign, train, assemble, debut. The public decides the
rest.

**No Overall rating exists.** Talent is communicated through evaluator
blurbs — *"Natural vocalist. Just don't ask her to dance."* — read through
a fog that narrows with observation but never lifts.

## Play

**As an app.** Download the build for Windows, Mac or Linux from the
repository's Releases page; each release carries the game's version. Saves
are files on your computer, with no size cap; the System menu shows where.
The builds are not signed: Windows may say it protected your PC (choose
More info, then Run anyway), and a Mac may refuse the first time (open
System Settings, Privacy & Security, and choose Open Anyway).

**In a browser.** Static site, no build step. Serve the repo root and open
it in a desktop browser, on a screen 1280 px wide or more. Phones are not
supported since v0.12.0 (`docs/BIBLE.md` §146). A browser keeps saves in
its own storage, which holds about 5 MB.

```bash
npx http-server .   # or: python3 -m http.server
```

Autosaves every week advance. Keys: `Space` advances the week, `1` to `5`
open the five sections, `Esc` closes a dialog or goes back. In the app, `F11`
toggles full screen.

**The app from source** (`desktop/`, Electron, §147):

```bash
cd desktop && npm ci   # once
npm start              # stage the game into desktop/game and open the app
npm run dist           # build this system's installer into desktop/dist
```

The workflow `.github/workflows/desktop.yml` builds all three on every
change to the game on `main`, opens and plays each build, and publishes
them as the release for the version.

## Develop

The design doc is `docs/BIBLE.md` — the code implements it. The founding
brief is `docs/DESIGN_BRIEF.md`; the process is `docs/DEVELOPMENT_ENGINE.md`.

The ship ritual, in order:

```bash
node tools/run_battery.js                             # test battery (accreting suites)
node tools/harness.js 40                              # headless soak + observatory census
NODE_PATH=$(npm root -g) node test/e2e_walkthrough.js # real-browser full-career walkthrough
NODE_PATH=$(npm root -g) node test/e2e_topbar.js      # real-browser check of the top bar, the sidebar and the keys at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_mail.js        # real-browser check of the mail rows at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_strips.js      # real-browser check of the sidebar and the strips of tabs at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_talent.js      # real-browser check of the Talent pages at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_groups.js      # real-browser check of Groups and the Studio at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_pages.js       # real-browser check of Industry and the other pages at monitor widths
NODE_PATH=$(npm root -g) node test/e2e_desktop.js     # the desktop app, opened and played (needs desktop/ installed)
node tools/version_lockstep.js                        # version agreement checker
```

All eleven must be green before a push. Every release appends a note to the
Bible's status ledger.

## Layout

```
js/engine/   pure simulation (KP namespace, vm-testable, all tuning in constants.js)
js/ui/       screens; render state, forward intents, own no simulation logic
test/        battery suites + the eight browser tests
tools/       battery runner, soak harness, lockstep checker
desktop/     the desktop app: Electron window, file saves, build settings
docs/        BIBLE.md (living spec + ledger), founding brief, process doc
```
