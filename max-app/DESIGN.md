# MAX — Design System (True OLED Black · White · Terracotta)

## 1. Core Philosophy
- **True OLED Black, Pure White & Terracotta**: Pitch-black `#000000` canvas, `#0D0D0D` / `#141414` elevated carbon surfaces, `#FFFFFF` primary ink, `#1F1F1F` crisp hairlines, and `#D97757` terracotta reserved strictly for focal actions, overdue state, progress, and live capture hints.
- **Effortless Creator Capture (Things 3 / Linear style)**: Smart natural-language bottom composer works from **any screen** with a live preview pill (`"250 coffee"` → Expense, `"Call Sam tomorrow"` → Task, `"note: …"` → Note, `"journal: …"` → Journal).
- **Clean 2-Tier Mobile Bottom Bar**: Only the slim smart composer + 4-icon bottom nav sit at the bottom. View sub-tabs live as a slim scrollable top strip so screens stay spacious.
- **Apple-Style Fluid Feedback**: Instant pointer-down scale (`0.96`, `90ms`), spring-feel modal transitions, and **1-tap Undo** toasts on completing tasks or deleting records.
- **Zero-Lock Seamless Entry**: Opens straight into **Today** with no lock screen, no Lock button, and no auto-lock timer. Encryption and sync remain active under the hood.

## 2. Typography & Icons
- **Headings**: `Newsreader` (serif), weight 400–500, tracking `-0.02em`.
- **Body / UI**: `Manrope` (sans), weights 400–700.
- **Numbers / Dates**: `tabular-nums`.
- **Icons**: `lucide-react`, stroke width `1.5`.

## 3. Tokens (Single Source of Truth)
- `--bg-app` / `--bg-shell` / `--bg-sheet`: `#000000`
- `--bg-surface`: `#0D0D0D`
- `--bg-composer` / `--bg-subtle` / `--bg-input`: `#141414`
- `--text-primary`: `#FFFFFF`
- `--text-secondary`: `#C4C4C4`
- `--text-muted`: `#8E8E8E`
- `--border-subtle`: `#1F1F1F`
- `--border-strong`: `#2B2B2B`
- `--accent` / `--terracotta`: `#D97757`
- `--send-bg`: `#FFFFFF`, `--send-fg`: `#000000`
