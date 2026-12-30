# MAX — Private Life OS

MAX is a private, offline-first personal operating system for one person's life: **tasks, calendar, projects, habits, goals, money, notes, and journal** in a single encrypted workspace.

- **Local-first:** Every action saves immediately to IndexedDB (Dexie) with zero required network connection.
- **Encrypted at rest & in sync:** 256-bit random DEK, AES-256-GCM (96-bit CSPRNG nonces + AAD binding), double-wrapped by Argon2id passphrase and a printable Recovery Key.
- **Own-Drive sync:** Append-only encrypted change logs (`MAX/changes/<device>/<seq>.enc`), periodic snapshots, and 7 daily / 4 weekly / 12 monthly encrypted backups stored in your own Google Drive (`drive.file` scope).
- **Calm by design:** Warm ivory and deep charcoal palette, muted sage and terracotta accents, no streaks, guilt mechanics, ads, or analytics.
- **Portable:** Export your unlocked data at any time as JSON, CSV (money), Markdown (notes & journal), or `.ics` (calendar).

---

## Architecture

```
max-app/
├── public/                 # Brand SVG, PWA icons (192, 512, maskable), _headers
├── src/
│   ├── crypto/             # AES-256-GCM + Argon2id (hash-wasm) vault & key rotation
│   ├── data/               # Dexie encrypted envelope store + in-memory repository
│   ├── sync/               # GoogleDriveAdapter, LocalDriveSimulatorAdapter, SyncEngine
│   ├── services/           # Integer minor-unit money math, plain dates, reminders, exporters, search
│   ├── state/              # React AppContext (vault lifecycle, sync, theme, shortcuts)
│   ├── styles/             # Design tokens (Manrope + Newsreader) and responsive/print CSS
│   ├── types/              # Canonical domain schema (domain.ts)
│   └── components/
│       ├── auth/           # VaultGate (onboarding, recovery confirmation, unlock, restore)
│       ├── shell/          # AppShell, QuickAddModal, CommandPalette, ConflictModal
│       ├── today/          # TodayView (tasks, events, bills, habits, journal prompt)
│       ├── plan/           # PlanView (tasks, calendar D/W/M/Agenda, projects, habits, goals)
│       ├── money/          # MoneyView & CsvImportModal (accounts, transfers, budgets, debts)
│       ├── library/        # LibraryView & RichEditor (Tiptap + Yjs CRDT, [[links]], journal, files)
│       ├── search/         # SearchView (in-memory sub-300ms search across all unlocked records)
│       └── settings/       # SettingsModal & ReviewReportModal (sync, keys, backups, PDF report)
├── android/                # Capacitor Android native project
├── DEPLOY.md               # Cloudflare Pages, Google OAuth drive.file, Android signing & distribution
└── .github/workflows/      # Automated Android Debug & Signed Release APK/AAB CI
```

---

## Development Commands

```bash
cd max-app
npm install          # Install dependencies
npm run dev          # Start Vite dev server (accessible on LAN via --host)
npm run typecheck    # Run TypeScript strict check
npm test             # Run Vitest unit & integration suite (crypto, sync convergence, money, CSV)
npm run build        # Build production PWA bundle into dist/
npm run cap:sync     # Build web bundle and sync assets into android/
npm run cap:open     # Open Android project in Android Studio
```

---

## Security Model & Honest Boundaries

- **Encrypted locally and remotely:** Local Dexie tables store only `EncryptedEnvelope` payloads (`schemaVersion`, `keyEpoch`, `aad`, `ivB64`, `ciphertextB64`). Decrypted records and the search index live strictly in memory while unlocked and are wiped on lock or auto-lock timeout.
- **No passphrase recovery:** If both your passphrase and your Recovery Key are lost, your encrypted vault cannot be decrypted.
- **Device revocation:** Changing your passphrase re-wraps the DEK for your passphrase. Revoking a lost device requires rotating the DEK (`keyEpoch + 1` in Settings), re-encrypting records, and revoking that device's Google OAuth access.
- **Threats not mitigated:** Malware on an unlocked device, a compromised browser extension, or a malicious app update shipping modified client code. Pin releases and review updates before upgrading.

See [DEPLOY.md](./DEPLOY.md) for Cloudflare Pages hosting, Google OAuth `drive.file` setup, and Android APK signing & distribution.
