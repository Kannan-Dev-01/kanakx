# KanakX 1.0 — install guide

**File:** `KanakX-1.0.apk` (4.1 MB) · **Requires:** Android 8.0 or newer · phones and tablets

Send this one file to anyone — WhatsApp, Drive, email, a USB cable. It is a complete,
signed app; nothing else needs to be downloaded.

---

## Installing

1. Open the `.apk` file on the phone (from Files, the chat you sent it in, or Downloads).
2. Android will say something like **"For your security, your phone isn't allowed to install
   unknown apps from this source."** Tap **Settings** → turn on **Allow from this source** →
   press back.
3. Tap **Install**.
4. Play Protect may warn **"Unsafe app blocked"** or **"App not scanned"**. This appears for
   every app that does not come from the Play Store. Tap **More details → Install anyway**.
5. Open **KanakX**.

The app opens with sample data so it is not an empty screen. Tap **Start fresh** on the
dashboard banner to clear it and begin recording real spending.

---

## Things worth telling people

- **Everything stays on their phone.** The app has no internet permission at all — no account,
  no sign-in, no cloud, no ads, no tracking. Their data cannot leave the device unless they
  export it themselves.
- **To move data between phones**, use Settings → Export → *Backup (full JSON)*, send the file
  across, then Settings → Import on the new phone. A backup can be locked with a password.
- **Uninstalling deletes their data.** Export a backup first if it matters.

---

## Upgrading to a later version

Later versions install straight over 1.0 and keep all data — as long as they are built with
the same signing key (`android/keystore/kanakx-release.jks`). Bump the version each time:

```bash
./release-apk.sh 1.1 2      # versionName 1.1, versionCode 2
```

`versionCode` must increase every release or Android refuses the update.

---

## "App not installed as package conflicts with an existing package"

This means a **different build of KanakX is already on that phone** — almost always a
development build from Android Studio, which is signed with a different key. Android will not
swap one for the other.

Fix it on the phone:

1. If that install holds records you want, open it and do **Settings → Export → Backup (full JSON)**
   and send the file somewhere safe. *Uninstalling erases the app's data.*
2. **Settings → Apps → KanakX → Uninstall.**
3. Install `KanakX-1.0.apk` again.
4. If you saved a backup in step 1: **Settings → Import**, pick the file, choose **Replace everything**.

From version 1.0 onward development builds install as a **separate app called "KanakX Dev"**
(package `in.kanakx.app.debug`), so they can sit beside the real app and this conflict cannot
happen again.

If it still appears after uninstalling, the app is probably installed under another user or work
profile on that phone: **Settings → Apps → ⋮ Show system → KanakX → Uninstall for all users**.

---

## Build details

| | |
|---|---|
| Package | `in.kanakx.app` |
| Version | 1.0 (versionCode 1) |
| Min / target SDK | 26 (Android 8.0) / 36 |
| Signature | v2 + v3 schemes, SHA-256 `976b3e6f…4b749b55` |
| Permissions | none (release builds request no INTERNET) |

Rebuild any time with `npm run release:apk` from the `kanakx` folder.
