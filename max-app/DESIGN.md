# MAX — Design System (Warm Editorial Minimal · Dark Only)

## 1. Core Philosophy
- **Warm Editorial Minimal**: `Newsreader` serif for greeting, view titles, and journal headings; `Manrope` sans for UI and data; warm charcoal tones with a single restrained terracotta accent.
- **Dark Mode Only**: One perfected palette. No theme picker, no light/system themes, no alternate palette clutter.
- **Quiet Flat Surfaces**: Crisp 1px hairline dividers, zero heavy shadows or blur, subtle 150–200ms fade/slide transitions (respects `prefers-reduced-motion`).
- **One-Handed Reachability**: Airy single-column reading width (`max-width: 760px`). Compact `48–52px` single-line rows. On mobile, view sub-tabs sit in the bottom thumb zone above the slimmed composer bar.
- **Fit-to-Screen Pacing**: Collapse completed/secondary items and creation forms behind quiet `+ Add` triggers by default. Zero always-open form boxes, minimal scrolling.
- **Seamless Zero-Lock Entry**: Opens straight into **Today** with no lock screen, no Lock button, and no auto-lock timer. Encryption and sync remain active under the hood using a device-local vault key so existing data and sync tests stay intact.

## 2. Typography & Icons
- **Headings**: `Newsreader` (serif), weight 400–500, letter-spacing `-0.02em` (greeting, view titles, journal titles).
- **Body / UI**: `Manrope` (sans), weights 400, 500, 600, 700.
- **Numbers / Dates**: `font-variant-numeric: tabular-nums`.
- **Icons**: `lucide-react`, stroke width `1.5`.

## 3. Tokens (Single Source of Truth)
### Colors (Warm Dark)
- `--bg-app` / `--bg-shell`: `#0C0C0C`
- `--bg-sheet`: `#161616`
- `--bg-surface`: `#1D1D1C`
- `--bg-composer`: `#1B1B1A`
- `--bg-subtle`: `#242423`
- `--bg-hover`: `#2C2C2A`
- `--bg-active`: `#343432`
- `--text-primary`: `#F0EEE7`
- `--text-secondary`: `#C9C7C0`
- `--text-muted`: `#9A9891`
- `--text-inactive`: `#82807A`
- `--accent` / `--terracotta`: `#D97757`
- `--border-subtle`: `#262625`
- `--border-strong`: `#343432`
- `--border-focus`: `#D97757`

### Geometry
- `--radius-xl`: `24px`
- `--radius-lg`: `20px`
- `--radius-md`: `14px`
- `--radius-sm`: `10px`
- `--radius-full`: `9999px`
- `--touch-target`: `44px`
- `--reading-width`: `760px`
- `--row-min-height`: `48px`

## 4. Layout & Views
- **Shell**: Ultra-minimal header (`topbar`/mobile header compact on one line). Rare actions (Review, Updates, Sync status) tucked into Profile menu & Settings.
- **Mobile Bottom Stack**: Thumb-zone sub-tabs (`pill-tabs`) → slim flat composer bar → quiet 4-icon bottom nav (`Today`, `Tasks`, `Money`, `Journal`).
- **Today**: Compact single-line serif greeting + date, concise summary pill, and ONLY today's tasks (overdue subtly grouped above due-today with muted terracotta date label).
- **Plan / Money / Library**: Flat hairline rows (`48–52px`), collapsed `+ Add` creation triggers, completed/secondary sections collapsed by default.
- **Settings**: 4 clean sections (`Sync & Drive`, `Security`, `Backups`, `Preferences`) with no theme picker, no Lock button, and no auto-lock timer.
