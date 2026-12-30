# Deploying & Distributing MAX

MAX is a static, local-first web app (PWA) wrapped with Capacitor for Android. It runs with zero backend servers: every user's data stays encrypted on-device and in their own Google Drive (`drive.file` scope).

---

## 1. Hosting the Web App & PWA on Cloudflare Pages

Because MAX stores everything client-side and communicates directly with Google Identity Services and the Google Drive REST API v3, Cloudflare Pages hosts only static files.

### Build settings
- **Root directory:** `max-app`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Node version:** `20` (set `NODE_VERSION=20` in Cloudflare Pages environment variables if needed)

### Security headers & CSP
`public/_headers` is copied into `dist/_headers` during `vite build` and configures:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`

`index.html` enforces a strict Content Security Policy allowing only `'self'`, Google OAuth/Identity Services (`https://accounts.google.com`, `https://apis.google.com`), Google Drive API (`https://www.googleapis.com`, `https://oauth2.googleapis.com`), and `'wasm-unsafe-eval'` for Argon2id (`hash-wasm`).

### Deploying via Wrangler CLI (optional)
```bash
cd max-app
npm ci
npm run typecheck && npm test && npm run build
npx wrangler pages deploy dist --project-name max-app
```

---

## 2. Google Cloud & OAuth (`drive.file` Scope) Setup

Use **one Google Cloud project** for both the web PWA and the Android app so both clients access the same `MAX/` Drive folder created with the `drive.file` scope.

1. **Create / select a Google Cloud project** in the [Google Cloud Console](https://console.cloud.google.com/).
2. **Enable the Google Drive API** under *APIs & Services -> Library -> Google Drive API*.
3. **Configure the OAuth Consent Screen**:
   - User Type: **External** (for 3–4 independent personal Google accounts).
   - Scopes: add **only** `https://www.googleapis.com/auth/drive.file` (per-file access to files created or opened by MAX).
   - **Publish to Production** before inviting your users! Testing mode expires refresh/access behavior and caps test users awkwardly; publishing `drive.file` (a non-sensitive/narrow scope) avoids 7-day testing token expiry.
4. **Create Web OAuth 2.0 Client ID**:
   - *APIs & Services -> Credentials -> Create Credentials -> OAuth client ID -> Web application*.
   - Add your Cloudflare Pages URL (e.g., `https://max.pages.dev` or your custom domain) and `http://localhost:5173` (for local development) under **Authorized JavaScript origins**.
   - Copy the **Client ID** and paste it into **Settings -> Sync & Google Drive -> Google OAuth Client ID** inside MAX.
5. **Create Android OAuth 2.0 Client ID** (for native Android token flow):
   - *Create Credentials -> OAuth client ID -> Android*.
   - Package name: `app.maxlife.private` (matches `capacitor.config.ts`).
   - SHA-1 signing certificate fingerprint: extract from your debug or release keystore:
     ```bash
     keytool -list -v -keystore android/app/release.keystore -alias max-release
     ```
   - Note: Google blocks OAuth inside embedded WebViews; Android uses native account/token authorization (or Chrome Custom Tabs / Credential Manager) rather than an embedded WebView prompt.
6. **Drive API Quotas**: Standard free tier requires no billing account and easily covers 3–4 personal users syncing append-only change batches. Monitor usage in the Google Cloud *Drive API Quotas* dashboard ahead of the 1 April 2027 quota updates.

---

## 3. Android APK Build, Signing & Limited Distribution

### Prerequisites (local build)
- JDK 17 (`java -version`)
- Android Studio / Android SDK (Platform 34+, Build-Tools 34+)
- Node.js 20+

### Local Debug APK
```bash
cd max-app
npm ci
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```
Output APK: `max-app/android/app/build/outputs/apk/debug/app-debug.apk`.

### Creating a Release Keystore
```bash
keytool -genkeypair -v \
  -keystore max-app/android/app/release.keystore \
  -alias max-release \
  -keyalg RSA -keysize 2048 -validity 10000
```
**Never commit `release.keystore` or passwords to git.** Store the base64-encoded keystore in GitHub Actions Secrets for automated builds:
- `ANDROID_KEYSTORE_BASE64` (`base64 -w0 release.keystore`)
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS` (`max-release`)
- `ANDROID_KEY_PASSWORD`

### Automated GitHub Actions Builds
`.github/workflows/build-android.yml` builds `app-debug.apk` on every push to `main` touching `max-app/**`, and builds signed release `.apk` + `.aab` artifacts on `workflow_dispatch` with `build_release: true` when the keystore secrets are configured.

### Play Console / Limited Distribution (2027 Android Verification)
Starting with Android developer verification in 2027, unregistered APKs cannot be freely sideloaded without developer identity verification:
- Register a **free Limited Distribution** Android developer account (supports up to **20 devices**, ideal for MAX's 3–4 users without a commercial Play Store listing) or a standard Google Play Console account for internal testing tracks.
- Pin releases via signed Git tags and publish checksums so users can verify the exact APK build they install.

### Testing Android Reminders & Battery Optimization
MAX requests `POST_NOTIFICATIONS`, `SCHEDULE_EXACT_ALARM`, and `RECEIVE_BOOT_COMPLETED` in `AndroidManifest.xml`:
1. Install the APK on a physical Android device.
2. Allow **Notifications** and **Alarms & reminders** when prompted.
3. Open **Settings -> Apps -> MAX -> Battery** and verify behavior under *Optimized* vs *Unrestricted* (some OEMs delay exact alarms under aggressive battery savers).
4. Create a task or event reminder 2 minutes ahead, lock/close the app, and confirm the local notification fires on time.
