# KanakX — Track · Split · Balance

[![Test](https://github.com/Kannan-Dev-01/kanakx/actions/workflows/test.yml/badge.svg)](https://github.com/Kannan-Dev-01/kanakx/actions/workflows/test.yml)

A personal budget and expense tracker for Android phones and tablets that also splits bills with
friends and keeps track of who owes whom. **Fully offline**: no account, no cloud, no ads, and no
internet permission at all.

<p align="center">
  <img src="docs/screenshots/dashboard.jpg" width="240" alt="KanakX dashboard with remaining budget, income and expenses">
  <img src="docs/screenshots/friends.jpg" width="240" alt="Friends screen with the monthly settlement table">
  <img src="docs/screenshots/budget.jpg" width="240" alt="Daily, monthly and yearly budgets">
</p>

**[Download the APK (Android 8.0+)](https://github.com/Kannan-Dev-01/kanakx/releases/latest)** ·
[Install guide](release/INSTALL.md) · Built by [Gokulakannan A](https://kannan-dev-01.github.io/portfolio-2.0/)

## Highlights

- **Budgets on three scopes**: day, month and year, with progress bars and what is left.
- **Bill splitting**: split an expense with friends; only your share counts as your spending, and
  a settlement table shows who owes whom for the period.
- **Six export formats**: Excel, CSV, PDF, PNG image and a full JSON backup that can be encrypted
  with AES-GCM-256. Everything is bundled, so exports work offline.
- **Safe import**: backups and CSVs are validated and repaired, the changes are shown before they
  are applied, and an import can be undone.
- **Responsive**: bottom tabs on phones, a navigation rail on small tablets, a side menu and two
  columns on large tablets. Light and dark themes.
- **Hand-drawn SVG charts**, so the bundle stays small and needs no chart library.

## Tech stack

Angular 22 (standalone components, Signals, lazy-loaded routes) · TypeScript · Capacitor 8 for
Android · jsPDF and SheetJS for exports · Web Crypto for encrypted backups · Vitest.

**App id:** `in.kanakx.app` · **min SDK** 26 (Android 8.0) · **target SDK** 36

---

## Requirements

| Tool | Version | Notes |
|---|---|---|
| Node | **22.22.3+** | Angular 22 refuses older. `.nvmrc` pins 22, so run `nvm use` in this folder. |
| npm | 12+ | Node 22's bundled npm 10.9 has a peer-resolution bug on this dependency tree. |
| JDK | 21 | Android Studio's bundled JBR is used; no separate install needed. |
| Android SDK | platform 36 + build-tools | Installed with Android Studio. |

Every command below assumes Node 22 is active:

```bash
nvm use
```

---

## Shipping a build to phones

```bash
npm run release:apk          # -> release/KanakX-<version>.apk, signed and installable
./release-apk.sh 1.1 2       # bump to versionName 1.1 / versionCode 2, then build
```

Send that one file to anyone; [`release/INSTALL.md`](release/INSTALL.md) is the guide to pass on
with it. `versionCode` must increase for every release or Android refuses to update.

Development builds (Android Studio Run, `npm run run:android`) install as a **separate app** —
`in.kanakx.app.debug`, labelled "KanakX Dev" — so testing never blocks the real app from
installing. The two keep separate data.

> **Signing.** Release builds are signed from `android/keystore.properties` and
> `android/keystore/kanakx-release.jks`. Both are git-ignored and are not in this repository;
> without them `release-apk.sh` cannot produce a signed APK. Debug builds need no key.

## Everyday commands

```bash
npm start                 # dev server with live reload at http://localhost:4200
npm run build             # production web bundle into dist/
npm test -- --watch=false # unit tests (Vitest), as run by CI on every push
npm run build:android     # build + copy the web bundle into the Android project
npm run open:android      # open the project in Android Studio
```

Build and install a debug APK by hand:

```bash
npm run build:android && cd android && ./gradlew assembleDebug && adb install -r app/build/outputs/apk/debug/app-debug.apk
```

If `java` is not on your PATH, point Gradle at Android Studio's JDK first:

```bash
export JAVA_HOME="/Applications/Android Studio.app/Contents/jbr/Contents/Home"
```

> **Careful with `adb` when a phone is plugged in.** Set `export ANDROID_SERIAL=emulator-5554`
> (or your emulator's id) so installs don't land on a real device by accident.

---

## Project layout

```
kanakx/
├── src/app/
│   ├── core/
│   │   ├── domain/         models.ts · calc.ts   ← pure TypeScript, no Angular
│   │   ├── data/           state.service.ts · sample-data.ts
│   │   └── platform/       storage.service.ts · native.service.ts
│   ├── features/           dashboard · activity · friends · budget · categories · settings
│   ├── shared/
│   │   ├── charts/         donut.ts · columns.ts   (hand-drawn SVG, no chart library)
│   │   ├── components/     tx-list · cat-icon · avatar
│   │   ├── sheets/         sheet-host   (add/edit, friend, category, budget, confirm, toasts)
│   │   ├── icons/          both icon sprites
│   │   └── ui.ts           layout breakpoints
│   ├── app.ts/html/css     shell: responsive nav + period control
│   └── app.routes.ts       lazy-loaded screens
├── android/                the Android Studio project (open this folder in Studio)
├── capacitor.config.ts
└── serve-dist.py           static server with SPA fallback, for previewing a built bundle
```

**The boundary that matters:** `core/domain/` has no Angular, no HTTP and no storage import. It is
the part that moves to iOS/desktop untouched, and the part whose numbers were checked against an
earlier reference build.

---

## Architecture notes

- **State:** signals, no NgRx. One `state` signal; every screen is a `computed()` over it.
  `summary()` recomputes the whole period view from the record list — the same pure functions the
  reference build uses.
- **Storage:** `StorageService` is the only code that knows where data lives — Capacitor
  Preferences on device, `localStorage` in the browser. A later version can swap its body for
  encrypted SQLite; nothing above it changes.
- **Responsive:** one layout engine, three classes — compact (< 600px, bottom tabs + FAB),
  medium (600–900, navigation rail), expanded (> 900, side nav + two-column content).
- **Edge-to-edge:** Android 15+ enforces it and ignores `StatusBar.setBackgroundColor`, so the page
  draws behind the system bars and paints them with its own background; layout stays clear using
  `env(safe-area-inset-*)`. `setOverlaysWebView({overlay:false})` is deliberately **not** used — it
  collapses the WebView on these versions.
- **Charts** are hand-drawn SVG so the bundle stays small and rendering is identical everywhere.
  Series colours are a CVD-validated set kept separate from the brand gradient — a brand accent
  never doubles as a data colour.

---

## Branding

Sampled from the app mark: cyan `#22c9f5` → blue `#1975fc` → violet `#a855f7` on deep navy
`#070b14`. Dark is the primary look; light is a derived, equally considered theme, and "system"
resolves to one of the two and is stamped on `<html data-theme>` so CSS and the native bars always
agree.

Icons: `store/playstore-icon-512.png` is the Play Store asset. Launcher icons (legacy, round and
adaptive foreground) live in `android/app/src/main/res/mipmap-*`.

---

## Backup, export and import

**Export** (Settings → Export) covers the selected day/month/year, all time or a custom range, and
can be narrowed to expenses/income/settlements, personal vs shared, one friend or one category:

| Format | Notes |
|---|---|
| **Excel** `.xlsx` | Four sheets: Summary, Transactions, Categories, Friends |
| **CSV** | Re-importable — splits are reconstructed |
| **PDF** | Formatted report; amounts are plain numbers with the currency named in the header, because jsPDF's built-in fonts have no ₹ glyph |
| **Image** `.png` | Tall summary card for sharing in a chat |
| **Backup** `.json` | Everything; optionally AES-GCM-256 encrypted with a PBKDF2-SHA256 (250k) key |

The Excel and PDF writers are **bundled into the app**, not CDN-loaded, so exporting works with no
network — and they are dynamically imported, so they cost nothing until used.

On Android a file is written to app cache and handed to the **system share sheet** (Drive, Gmail,
Files, Bluetooth…), because a WebView cannot write to a downloads folder directly. In a browser it
is an ordinary download.

**Import** (Settings → Import) reads KanakX backups (any version, encrypted or plain) and KanakX CSV
exports. It validates and repairs, shows exactly what will change, then merges or replaces — and can
be undone immediately. One bad row never costs the file: other date formats, negative amounts,
unknown categories, missing friends and splits that do not add up are all repaired and reported.

## Tests

`src/app/core/domain/calc.spec.ts` covers the money maths with no Angular involved: equal splits
that never lose a paisa, uneven splits, a friend paying, edited expenses counted once, a removed
friend, and settlements paid and reversed. `app.spec.ts` checks that the shell renders. GitHub
Actions runs the tests and a production build on every push.

## Status

Working: all six screens, period filtering, expense/income/settlement entry, friend splitting,
budgets on three scopes, categories with the illustrated icon set, light/dark themes, Android
back-button handling, data persisted on device, and the full backup/export/import suite above.

Checked during development against an earlier reference web build: identical figures on the same sample data (₹28,940 spent,
₹58,526 income, ₹6,060 remaining of ₹35,000); a ₹1,200 three-way split moved expenses by ₹400
(your share only) and money-owed by ₹800; and 13 backup properties pass, including encrypted
round-trip, wrong-password rejection, tamper detection, dirty-data repair, idempotent re-import and
reading the reference build's older v1 files. A CSV round-trip preserves ₹98,685.34 exactly across
116 records.

Next: an encrypted on-device SQLite database behind the same `StorageService`.
