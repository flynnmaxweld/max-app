# MAX — Encrypted Sync Prototype (Section 13)

Minimal two-device prototype testing the core PRD risks:
- AES-256-GCM encryption with unique 96-bit nonces and AAD binding (`changes/<device>/<seq>.enc`)
- Append-only per-device change logs with idempotent `opId` deduplication and Lamport logical clocks
- Concurrent edit conflict flagging instead of silent overwrites

## Run locally

```bash
npm install
npm run dev
```

## Typecheck & build

```bash
npm run typecheck
npm run build
```

## Next step for live Drive testing

Implement `SyncAdapter` against the Google Drive REST API (`drive.file` scope) using Google Identity Services on web and native Google Sign-In in Capacitor Android.
