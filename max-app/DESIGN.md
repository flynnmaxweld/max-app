# MAX — Design System (Redesign v2)

## 1. Core Philosophy
- **Calm & Editorial**: Use serif headings and warm charcoal tones for a "private library" feel.
- **Apple Inset Style**: Grouped rows on single surfaces. No nested card clutter.
- **Liquid Glass**: Subtle transparency, blur, and high-quality borders.
- **Mobile First**: Large touch targets (44px+), safe-area aware, fluid transitions.

## 2. Typography
- **Headings**: `Newsreader` (serif), weight 400 or 500, letter-spacing -0.02em.
- **Body/UI**: `Manrope` (sans), weights 400 (regular), 600 (semibold), 700 (bold).
- **Numbers**: Tabular-nums for money and dates.

## 3. Tokens (Source of Truth)
### Colors (Classic Dark)
- `--bg-app`: #0C0C0C (Shell background)
- `--bg-sheet`: #161616 (Main content surface)
- `--bg-surface`: #202020 (Card/Grouped row background)
- `--bg-composer`: #1F1F1E (Input bar background)
- `--text-primary`: #F0EEE7 (Off-white)
- `--text-secondary`: #C9C7C0 (Warm gray)
- `--text-muted`: #A8A69F (Muted warm gray)
- `--accent`: #D97757 (Terracotta)
- `--border-subtle`: #2A2A29
- `--border-strong`: #373736

### Geometry
- `--radius-lg`: 28px (Sheet corners)
- `--radius-md`: 20px (Card/Grouped corners)
- `--radius-sm`: 12px (Input/Button corners)
- `--radius-full`: 9999px (Capsules)
- `--touch-target`: 44px

## 4. Component Patterns
### Grouped Rows (Apple Style)
- Background: `--bg-surface`.
- Items: `min-height: 60px`, `padding: 12px 0`.
- Hairline divider: `border-top: 1px solid --border-subtle` for all but the first.

### Navigation
- **Mobile Bottom Nav**: Floating capsule, `--bg-sheet` with blur, 4 icon tabs.
- **Top Bar**: Fixed, `--bg-sheet` blur, centered serif title.
- **Add Bar (Composer)**: Fixed above bottom nav, capsule shape.

### Today Dashboard
- Centered Hero: Large Newsreader greeting.
- Bento-style widgets for Tasks, Habits, Money, Goals.

### Plan View
- Pill tabs for Tasks/Calendar/Projects/Habits/Goals.
- Inline task add inside the "Add Bar".

### Money View
- Clean transaction rows with icons.
- Account cards as Apple-style grouped rows.

### Settings
- 4 Clear Sections.
- No modals inside modals; use full-screen sheets on mobile.

## 5. Implementation Rules
- **No AI Slop**: Do not use generic Tailwind templates or placeholder layouts.
- **Real Values**: Use the hex codes and tokens defined.
- **Consistency**: All views must use the SAME row height, padding, and font sizes.
- **Safe Areas**: Use `env(safe-area-inset-*)` for all edge components.
