# MAX — Product Requirements v2.0

Draft for review (refined v2.1) · 30 December 2026

## 1. Summary

MAX is a private, offline-first app for running one person’s life: tasks, calendar, money, notes and journal in one place, with every item linkable to any other. It is for 3–4 independent users. It has no monetisation, no server of its own and no required payments. Each user’s data lives on their devices and, encrypted, in their own Google Drive.

**Core promise:** capture anything in under 5 seconds, find it later, and never lose it.

## 2. What changed from v1.0

| v1.0 assumption | Problem | v2.0 decision |
| --- | --- | --- |
| Almost every module is “must have” | One developer would wait a long time for a usable app | Ship in four releases, each used daily |
| Sync is built at stage 7 | Retrofitting sync means reworking the data layer | Sync and encryption come first |
| Reminders work locally everywhere | A closed web app cannot reliably fire scheduled reminders without a push server | Guaranteed reminders on Android only; in-app on Windows and iPad |
| Web sign-in stays connected | Without a backend, Google web access tokens are short-lived (about 1 hour) | Web shows “Reconnect to sync”; local work never stops |
| One vault file in Drive | Two devices can overwrite each other | Append-only change files per device |
| IndexedDB on web, SQLite on mobile | Two storage paths to build and test | One database layer (Dexie) for v1 |
| APK can simply be shared | Android developer verification goes global in 2027 | Register for the free limited distribution account (up to 20 devices) |
| Developer cannot access data | Whoever publishes app updates could ship code that reads it | State this honestly; pin releases and make them reviewable |

## 3. Principles and non-goals

1. **Local first.** Every action works offline and saves immediately.
2. **Private by default.** Nothing leaves a device unencrypted.
3. **Connected, not duplicated.** A task shown in the calendar is the same record.
4. **Calm.** No guilt, streak pressure or invented scores.
5. **Portable.** Users can leave at any time with readable files.

Not building: sharing or collaboration, social features, bank integration, payments, ads, third-party analytics, or an App Store release. AI is out of scope until after v1.0.

## 4. Users and key jobs

| When I… | I want to… | So that… |
| --- | --- | --- |
| spend money | log it in three taps | my budget stays accurate |
| think of something | capture it without choosing a folder | I don’t lose it |
| start my day | see what is due, scheduled and payable | I know what to do |
| end my day | write a few lines | I can look back later |
| get a new device | restore everything | nothing is lost |

## 5. Releases

A release starts only when the previous one has passed its exit test.

### R1 — Foundation and daily capture

- Sign-in, passphrase, recovery key, encrypted sync, backup, restore and export.
- Inbox, tasks (due date, priority, subtasks, repeat) and quick notes.
- Today screen and basic search.
- **Exit test:** two devices edit offline, reconnect and lose nothing for 2 weeks of real use.

### R2 — Money and time

- Accounts, transactions, transfers, categories, monthly budgets and recurring bills.
- Calendar (day, week, month, agenda) and reminders.
- CSV import with a preview and duplicate check; CSV export.
- **Exit test:** balances match across devices and against one month of bank statements.

### R3 — Writing

- Block editor (Tiptap), nested pages, links, backlinks, tags and attachments.
- Journal with calendar archive, optional prompts and optional mood.
- **Exit test:** a user can move their real notes in and find them again.

### R4 — Growth and insight

- Projects with milestones, goals, habits and routines.
- Savings goals, debts, weekly and monthly reviews, PDF reports.
- Custom dashboard widgets.

## 6. Functional rules

### 6.1 Navigation

Five destinations: **Today, Plan** (tasks, calendar, projects, goals, habits), **Money, Library** (notes, pages, journal, files) and **Search**. A single Quick Add button is available everywhere. Settings sits in the profile menu.

### 6.2 Money

- Store amounts as integers in the smallest unit (paise), never floating point.
- A transfer between own accounts is neither income nor expense.
- Balance = opening balance + money in − money out, including transfers. Label it as calculated, not bank-verified.
- Savings = income − expenses for the period. Savings rate = savings ÷ income; show “—” when income is zero.
- Each account has one currency. Totals are shown per currency unless the user enters an exchange rate.
- A “Reconcile” action records a visible adjustment instead of editing history.

### 6.3 Dates and recurrence

- Timed events: store the instant and the time zone.
- Journal dates, birthdays and due days: store a plain calendar date, so travel never shifts them.
- Each recurring occurrence gets an ID derived from rule ID and date, so two devices cannot create it twice.

### 6.4 Reminders

| Platform | Behaviour |
| --- | --- |
| Android (APK) | Scheduled local notifications; test against battery restrictions |
| Windows and iPad (web) | In-app list and alerts while open; missed items shown on next launch |
| Optional | Export events as .ics to another calendar (that copy is not encrypted by MAX) |

## 7. Architecture

- **App:** React, TypeScript, Vite; installable web app; Capacitor wrapper for Android.
- **Data:** Dexie over IndexedDB, accessed only through a repository layer so SQLite can be added later. Request persistent storage.
- **Editor:** Tiptap; Yjs for page content from R3 so concurrent text edits merge.
- **Hosting:** Cloudflare Pages, static files only.
- **Code:** one app with feature folders. Split into a monorepo only if a real need appears.

### 7.1 Sign-in

- Request only the `drive.file` scope.
- Web uses Google Identity Services. Android needs a native sign-in integration, because Google blocks OAuth inside embedded web views.
- Publish the OAuth app to Production before inviting users.
- Use one Google Cloud project for all clients, so web and Android reach the same app files.

### 7.2 Sync protocol

```
MAX/
  vault.json            key metadata (no plaintext keys)
  changes/<device>/     numbered, encrypted, never edited
  snapshots/            periodic encrypted full state
  attachments/          one encrypted file each
  backups/              dated, retained copies
```

- A device writes only to its own change folder.
- Each change has an operation ID, record ID, base revision and logical clock (Lamport/HLC counter). Do not rely on device clock time to pick a winner.
- Applying the same change twice has no effect (idempotent by operation ID).
- **Compaction rule:** only one device should compact at a time using a lease file or epoch number in `snapshots/manifest.json`; write the new snapshot completely, verify its decryption/checksum, then mark old changes as superseded. Never delete old changes before all known devices acknowledge the snapshot epoch.
- **Change batching & gaps:** batch rapid edits into numbered sequence files (e.g. `000001.enc`) and track the highest contiguous sequence seen per device so gaps from partial uploads are retried cleanly.
- If users edit or delete files in Drive, detect it, keep local data and offer to re-upload.
- **Conflict UX:** store conflict metadata alongside the record so the user sees unresolved conflicts in a dedicated inbox/banner instead of losing them.

### 7.3 Conflicts

| Case | Result |
| --- | --- |
| Different fields edited | Merge |
| Same field of a task or event | Keep both values; ask the user |
| Same transaction edited | Ask the user; never auto-pick |
| Page or journal text | Merge with Yjs; keep version history |
| Delete against edit | Keep the edit and flag it |

## 8. Security

- Random 256-bit data key (DEK); AES-256-GCM with a unique 96-bit CSPRNG nonce for every encryption (never reuse a nonce with the same key).
- Data key wrapped twice: by an Argon2id passphrase key (record explicit params in `vault.json`, e.g. memory, iterations, parallelism, salt) and by a random recovery key.
- Include `schemaVersion` and `keyEpoch` in `vault.json` and every encrypted envelope (AAD-bound to record/file ID and epoch to prevent ciphertext swapping).
- Recovery key is shown once; setup requires the user to confirm part of it.
- Encrypt local records too. Build the search index in memory after unlock and clear it on lock.
- Auto-lock, strict Content Security Policy, no user content in logs, pinned dependencies.
- Changing the passphrase does not revoke a device that already holds the data key. A lost device needs a new data key (`keyEpoch + 1`), re-encryption, and removal of its Google access.
- Without both passphrase and recovery key, encrypted data cannot be recovered.

**Threats not covered:** malware on an unlocked device, a malicious app update, and weak passphrases. Drive can also see file sizes, counts and timestamps.

## 9. Quality targets and acceptance

| Area | Target |
| --- | --- |
| Cold start to unlock screen | Under 2 s on a mid-range phone |
| Quick add saved | Under 100 ms |
| Search, 20,000 records | Under 300 ms after indexing |
| Accessibility | WCAG 2.2 AA |

These are targets to measure, not guarantees. Every release must pass:

- Offline edits on two devices converge to the same state in any sync order.
- Interrupted and repeated uploads cause no loss or duplicates.
- A wrong passphrase or altered file is rejected without damaging local data.
- A clean device restores from backup using only the recovery key and Google sign-in.
- Upgrading from the previous release keeps all records.
- Export opens without MAX: CSV for money, Markdown for writing, JSON for everything, plus original attachments. Warn that exports are unencrypted.

## 10. Design direction

Warm ivory, deep charcoal, muted sage with a terracotta accent; Inter or Manrope with a serif for journal headings. Light and dark themes. Mobile gets its own layouts with bottom navigation; desktop gets a sidebar, command palette and keyboard shortcuts. Always show sync state in words: Saved on device, Syncing, Synced, or Reconnect.

## 11. Risks

| Risk | Response |
| --- | --- |
| Scope outgrows one developer | Release gates; cut from R4 first |
| Sync bug corrupts data | Automated multi-device tests, snapshots, dated backups |
| Browser clears storage | Persistent storage request, sync status, backup reminders |
| Google changes terms or quotas | Drive sits behind an adapter; full export always works |
| Developer stops maintaining MAX | Open data format and documented decryption tool |

Google’s new Drive API limits take effect on 1 April 2027. The Standard Tier stays free with no billing account; expected use by four people should be far below it, but check the quota dashboard.

## 12. Resolved decisions

1. **Android as main phone?** Assume **Android-first** for guaranteed local notifications. iPhone/iPad users use the web app with in-app alerts and optional `.ics` export (disclosed during setup).
2. **Windows reminders when closed?** **No native desktop wrapper in v1.** Windows uses in-app alerts while open, a missed-items summary on launch, and optional `.ics` export. Revisit Tauri only if real usage requires background OS alarms.
3. **Import sources?** Support **generic CSV** (column mapping, preview, duplicate check) in R2 and **Markdown/ZIP** in R3. Add app-specific presets only after real users request them.
4. **Backup retention?** Keep the **last 7 daily + 4 weekly + 12 monthly** encrypted backups in `backups/` (maximum 23 snapshots, bounded Drive storage).

## 13. Next step

Before building screens, make a small sync prototype: one encrypted note type, two devices, Google sign-in on web and Android. It tests the three largest risks first.

## References

- [Android developer verification](https://developer.android.com/developer-verification/guides)
- [Google Drive API quotas](https://developers.google.com/workspace/drive/api/guides/quotas)
- [Google Workspace usage tiers](https://developers.google.com/workspace/guides/quota-usage-tiers)
- [Google token model for web apps](https://developers.google.com/identity/oauth2/web/guides/use-token-model)
