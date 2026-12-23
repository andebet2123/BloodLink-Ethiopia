# BloodLink Ethiopia — Shared UI/UX Design System

**Version:** 2.1 (Healthcare SaaS Redesign — Light / Dark / System)  
**Platforms:** Web Admin (`web-admin/` — React + TypeScript + Vite) • Mobile (`mobile/` — Flutter Material 3)  
**Design Inspiration:** Modern Healthcare SaaS, Stripe polish, Linear spacing discipline, and uploaded BloodLink visual references (clean white/slate SaaS dashboard + warm rounded crimson mobile experience).

---

## 1. Brand Color Tokens

| Token | Hex (Light) | Usage |
| --- | --- | --- |
| Primary Red (`--color-primary`) | `#D62839` | Donation actions, active pills, critical drop accents (used strategically) |
| Dark Red (`--color-primary-dark`) | `#A61E2D` | Hover states, gradients, floating mobile bottom navigation bar |
| Navy (`--color-navy`) | `#172B4D` | Brand wordmark, high-trust headings, secondary structural accents |
| Background (`--bg-page`) | `#F5F7FB` | Airy canvas background separating crisp white cards |
| Surface (`--bg-surface`) | `#FFFFFF` | Cards, sidebar, modals, top navigation |
| Success (`--color-success`) | `#16865B` | Eligible, available, fulfilled, verified badges (always paired with text/icon) |
| Warning (`--color-warning-accent`) | `#E9A23B` | Pending, urgent, low-stock alerts, offline queue notices (text tint `#C57C16` for AA contrast) |
| Danger (`--color-danger`) | `#DC3545` | Critical requests, reactive discards, errors |
| Text Primary (`--text-primary`) | `#182230` | Headings and high-contrast body text |
| Text Secondary (`--text-secondary`) | `#667085` | Subtitles, metadata, labels, inactive nav items |
| Border (`--border-color`) | `#E6EAF0` | Hairline SaaS card and table dividers |

### Dark Theme Tokens (`[data-theme='dark']` & `AppTheme.dark()`)

| Token | Hex (Dark) | Usage |
| --- | --- | --- |
| Primary (`--color-primary`) | `#F05260` | Primary donation highlights and active controls in dark mode |
| Primary Container (`--color-primary-soft`) | `#54212B` | Active nav pill fill, crimson container accents |
| Background (`--bg-page`) | `#10141D` | App canvas background |
| Surface (`--bg-surface`) | `#191F2B` | Cards, sidebar, topbar |
| Surface Elevated (`--bg-surface-elevated`) | `#222B39` | Elevated panels, subtle fills, secondary containers |
| Border (`--border-color`) | `#303B4D` | Hairline dividers and card outlines |
| Text Primary (`--text-primary`) | `#F4F6FA` | Headings and body text |
| Text Secondary (`--text-secondary`) | `#A6B0C0` | Subtitles, labels, metadata |
| Success (`--color-success`) | `#42C994` | Positive/eligible/available status |
| Warning (`--color-warning`) | `#F5BE57` | Pending/urgent/near-expiry warnings |
| Error (`--color-danger`) | `#FF6B75` | Critical/error/discarded status |

### Theme Modes & Persistence
- Supports **Light**, **Dark**, and **System Default** (`prefers-color-scheme` / `ThemeMode.system`).
- **Web Admin:** persisted in `localStorage` under `'bl_theme'` via `AppContext`.
- **Flutter Mobile:** persisted via `SharedPreferences` under `'bloodlink_theme_mode'`.

---

## 2. Typography & Spacing

- **Font Stack (Web):** `'Inter', system-ui, -apple-system, 'Segoe UI', 'Noto Sans Ethiopic', Roboto, sans-serif` (Ethiopic Unicode supported seamlessly alongside Latin).
- **Spacing Scale:** `4px` (`--space-1`), `8px` (`--space-2`), `12px` (`--space-3`), `16px` (`--space-4`), `20px` (`--space-5`), `24px` (`--space-6`), `32px` (`--space-8`), `48px` (`--space-12`).
- **Radii:** Small `8px`, Medium `12px`, Large `16px`, XL `22px`, Pill `999px`.
- **Shadows (Light):** Subtle hairline elevation inspired by Stripe/Linear (`0 1px 2px rgba(23,43,77,0.05)`, `0 6px 18px rgba(23,43,77,0.07)`, `0 16px 36px rgba(23,43,77,0.12)`).

---

## 3. Core Components

- **Buttons:** Min touch height `42px` (Web) / `46dp` (Flutter), rounded `12px`, crisp focus rings, subtle hover lift on primary CTA.
- **Cards:** White `#FFFFFF` surface, `1px` `#E4E9F2` border, `16px`–`22px` radius, gentle shadow, never overcrowded.
- **Status Badges:** Rounded pill combining **icon/symbol + uppercase label + semantic tint** (never color alone — WCAG 2.2 AA).
- **Web Dashboard Shell:** Clean white left sidebar with `#FDEEEF` active pill + `#D62839` indicator stripe, sticky frosted topbar, airy `#F6F8FC` workspace, responsive drawer below `920px`.
- **Web Tables:** Sticky tinted headers, subtle hover rows, horizontal scroll container on mobile/tablet, search/filter/pagination bar.
- **Flutter Mobile Home:** Greeting header with circular avatar & notification badge, horizontal **Blood Group droplet pill strip**, **2×2 Activity quick-action grid**, **Hero Donor ID Card**, **Next Eligible Countdown**, **Milestone Badges**, and **floating deep-red rounded pill bottom navigation bar** (`#A61E2D` / `#D62839` with white active pill).

---

## 4. Accessibility & Localization Rules

- WCAG 2.2 AA contrast targets across Light and Dark modes.
- Visible keyboard focus rings (`:focus-visible`) and skip links on Web.
- `@media (prefers-reduced-motion: reduce)` honored globally.
- Color-independent semantic indicators on every badge, toast, and alert.
- Full Amharic (`am`) & English (`en`) switching preserved across both Web and Flutter.
- Ethiopian Calendar display preserved (`ethiopian_calendar.dart` untouched).

---

## 5. Responsive Breakpoints

- **Web:** Desktop (`≥1120px` multi-column KPI/chart/sidebar), Tablet (`641–1119px` stacked panels + drawer sidebar), Mobile (`≤640px` single-column + scrollable tables).
- **Flutter:** Small/Standard/Large phones full-bleed; Tablets/Web centered cleanly inside `maxWidth: 480dp` frame.
