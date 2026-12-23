# BloodLink Ethiopia — Complete Ethiopian Web + Flutter UI Redesign Report

**Date:** 2026-12-22  
**Project Root:** `/home/maedot/Documents/Blood Donation Management System`  
**Live Local Preview URLs (started in this session):**
- **Web Public Home:** `http://127.0.0.1:4173` (`npm --prefix web-admin run preview -- --host 127.0.0.1 --port 4173 --strictPort`)
- **Flutter Mobile Web:** `http://127.0.0.1:4174` (`python3 -m http.server 4174 --bind 127.0.0.1 --directory mobile/build/web`)

---

## 1. Root-Cause Diagnosis: Why Previous Changes Were Not Visible

Inspection of the actual entry points, CSS bundles, running processes, and compiled Flutter build directory uncovered **four concrete causes**:

1. **Flutter asset bundle was never rebuilt:** `mobile/build/flutter_assets/assets/images` did **not** exist (`No such file or directory`). Adding `assets/images/` to `pubspec.yaml` and calling `flutter pub get` does **not** make images appear in a hot-reloaded or previously built app — a full rebuild (`flutter build web --release` or full `flutter run` restart) is required.
2. **Flutter Home placed the red QR ID card above the fold:** Even after adding Ethiopian banners, `HeroDonorIdCard` occupied the top viewport of Donor Home, hiding the Ethiopian photography below the fold so launch looked nearly identical to the old screen.
3. **False specific-location labels & light-only colors in Dart:** `mobile/lib/features/role_views.dart` still labeled the generated demo campus photo `"AAU Campus Blood Drive" / "Sidist Kilo"`, `mobile/lib/main.dart` referenced `"Tikur Anbessa"` in a demo notification, and `NextEligibleCountdownCard` / `MilestoneBadgesCard` in `donor_card_view.dart` still used hardcoded light-mode colors (`0xFFE8F6F0`, `0xFFFEF6E7`, `AppTheme.softRed`).
4. **No preview/dev server running + offline red error box on Web Home:** Zero Vite/Node/Flutter processes were running (`ps aux`), so any open tab was viewing stale cached content. When opened without the backend API on port `3000`, `HomePage.tsx` rendered a red `ErrorState` box directly beneath the hero and only displayed 6 of the 8 Ethiopian photos in the gallery.

---

## 2. Exact Files Changed

### Web Admin / Public Website (`web-admin/`)
| File | Changes |
| --- | --- |
| `web-admin/src/pages/HomePage.tsx` | Expanded Photo Gallery to display **all 8** Ethiopian WebP photographs (`4×2` desktop, `2×4` tablet, `1` col mobile) with keyboard-accessible Lightbox; replaced jarring red offline `ErrorState` with a calm `.home-stats-offline` notice explaining no figures are fabricated; removed unused `error` state/import; preserved all live API calls (`/public/overview`, `/public/compatibility`), bilingual `am`/`en` copy, and existing routes |
| `web-admin/src/styles/home.css` | Updated `.home-gallery-grid` to `repeat(4, minmax(0, 1fr))` on desktop (wrapping cleanly at `1080px` → `2` cols, `560px` → `1` col); added `.home-stats-offline` card styling using `tokens.css` variables for Light & Dark themes |
| `web-admin/src/styles/tokens.css`, `global.css`, `dashboard.css`, `components/PublicLayout.tsx`, `main.tsx`, `index.html` | Already updated in prior passes with v2.1 Light/Dark/System tokens, scrolled sticky navbar shadow, 3-way theme toggle, `home.css` import, and hero WebP preload |

### Flutter Mobile App (`mobile/`)
| File | Changes |
| --- | --- |
| `mobile/assets/images/donor-clinic-smile.webp` | Added compact `720×405` (`22 KB`) Ethiopian woman clinic photo (4 assets total, `164 KB` bundled) |
| `mobile/lib/main.dart` | Added **above-the-fold `_EthiopianHeroPhotoCard`** (`196dp`, gradient scrim, voluntary pill, *"Book Drive"* / *"My QR"* CTAs) at the very top of Donor Home; added **`_DonationHistoryPreviewCard`**; kept `HeroDonorIdCard` immediately below so all existing assertions stay green; generalized demo alert wording from `"Tikur Anbessa"` to `"Regional blood bank"` |
| `mobile/lib/features/role_views.dart` | Removed false specific-university attribution (`"AAU Campus Blood Drive" / "Sidist Kilo"` → `"University Campus Blood Drive" / "Community Outreach (Demo)"`); added 2nd campaign card with `donor-clinic-smile.webp` (`Regional Voluntary Blood Center`); added clean **Profile Header Card** (monogram avatar, ID, `O-`, `ELIGIBLE` pill) at top of `ProfileAndAuthView` |
| `mobile/lib/features/donor_card_view.dart` | Replaced hardcoded light-only backgrounds in `NextEligibleCountdownCard` and `MilestoneBadgesCard` with theme-aware `isDark` / `ColorScheme` tokens |
| `mobile/pubspec.yaml` | Already declares `assets/images/`; confirmed compiled into `mobile/build/web/assets/assets/images/` |

### Protected Files Verified Untouched
- `mobile/lib/core/ethiopian_calendar.dart` (`1,482` bytes — Dec 21)
- `mobile/lib/core/offline_sync_queue.dart` (`2,903` bytes — Dec 21)
- `mobile/lib/core/certificate_pdf.dart` (`2,251` bytes — Dec 21)

---

## 3. Before vs After Design Differences

| Surface | Before | After |
| --- | --- | --- |
| **Web Home Gallery** | 6 photos (`3×2`), missing Awareness & Volunteers photos | All **8 Ethiopian photos** (`4×2` desktop / `2×4` tablet / `1` mobile) with accessible Lightbox |
| **Web Offline Stats State** | Red `ErrorState` box colliding below hero | Clean `.home-stats-offline` token card with Retry button and zero fabricated numbers |
| **Flutter Donor Home Above-the-Fold** | Plain red QR ID card only; photos buried below scroll | **Ethiopian Hero Photo Card** (`hero-donor-nurse.webp`) with scrim, badge & quick CTAs immediately visible at launch, followed by QR ID Card, Blood Group pills, Quick Activity Grid, Countdown, **Donation History**, Awareness photo card, and Milestones |
| **Flutter Donate / Campaigns Tab** | Single card falsely labeled `"AAU Campus Blood Drive / Sidist Kilo"` | Honest `"University Campus Blood Drive / Community Outreach (Demo)"` + 2nd photo card (`donor-clinic-smile.webp`) |
| **Flutter Profile & Dark Mode** | No profile header card; light-only tints in countdown & milestone bar | Monogram **Profile Header Card** with `ELIGIBLE` pill + theme-aware `ColorScheme` across Light/Dark/System |
| **Flutter Asset Build** | `assets/images` missing from `build/` | Fully compiled into `mobile/build/web/assets/assets/images/` (`164 KB`) |

---

## 4. Ethiopian Photos, Sources & Licenses

All **8 photographs** (`web-admin/public/images/photos/` = `800 KB`; 4 curated mobile copies in `mobile/assets/images/` = `164 KB`):
- `hero-donor-nurse.webp` — Ethiopian nurse & donor in sunlit clinic (`1344×756` Web / `720px` Mobile)
- `about-donor-reception.webp` — Ethiopian healthcare staff welcoming young donors (`1280×720`)
- `donor-care-process.webp` — Ethiopian male donor BP check & stress ball (`1280×720`)
- `why-hospital-team.webp` — East African/Ethiopian medical team reviewing blood inventory (`1280×720`)
- `donor-clinic-smile.webp` — Smiling Ethiopian woman donor in clinic (`1280×720` Web / `720px` Mobile)
- `community-drive-tent.webp` — Ethiopian university courtyard mobile outreach tents (`1280×720` Web / `720px` Mobile) — **no specific university falsely claimed**
- `awareness-counseling.webp` — Ethiopian doctor sharing donation awareness brochure (`1280×720` Web / `720px` Mobile)
- `cta-community-volunteers.webp` — Diverse Ethiopian youth volunteers & clinician outdoors (`1344×756`)

**Source & License:** Original project-generated editorial demo assets created via the built-in `image-generator` tool (zero external stock URLs, zero watermarks, zero third-party copyright risk, visually inspected). For a public national deployment, swap these files drop-in with real documentary photos accompanied by signed model releases.

---

## 5. Verification Results

| Check | Command / Target | Result |
| --- | --- | --- |
| **Web Typecheck & Production Build** | `npm --prefix web-admin run typecheck && npm --prefix web-admin run build` | **PASS** — `0` errors; `53` modules (`dist/assets/index-7eaggPGP.css 39.97 kB`, `dist/assets/index-cq0kFhGg.js 299.68 kB`, `7.29s`) |
| **Flutter Format (modified files)** | `dart format lib/main.dart lib/features/donor_card_view.dart lib/features/role_views.dart` | **PASS** — `Formatted 3 files (0 changed)` |
| **Flutter Analyze** | `flutter analyze --no-pub` | **PASS** — `No issues found!` (`27.8s`) |
| **Flutter Unit & Widget Tests** | `flutter test` | **PASS** — `+7: All tests passed!` (`19s`) |
| **Flutter Web Release Build & Assets** | `flutter build web --release` | **PASS** — `✓ Built build/web` (`347.6s`); all `4` WebP files verified in `mobile/build/web/assets/assets/images/` (`164 KB`) |
| **Live Preview Servers Started** | `http://127.0.0.1:4173` (Web Home) & `http://127.0.0.1:4174` (Flutter Web) | **RUNNING** |
| **Automated Chrome Screenshot QA** | `browser` subagent → `http://127.0.0.1:4173` | **NOT EXECUTED** — Chrome remote debugging not enabled (`/home/maedot/.config/google-chrome/DevToolsActivePort` not found). Open both live preview URLs directly in your browser (hard-refresh `Ctrl+Shift+R`) to visually inspect rendered Light/Dark and Desktop/Mobile views |

### Non-Blocking Notes & Remaining Issues
- `flutter build web --release` emitted informational Wasm dry-run notices from `flutter_secure_storage_web` (`dart:html` / `dart:js_util`); standard JS release build succeeded cleanly (`✓ Built build/web`).
- To enable automated browser screenshot verification in future turns, launch Chrome with remote debugging enabled via `chrome://inspect/#remote-debugging`.
- When viewing `http://127.0.0.1:4173`, remember to start the backend API (`backend/`) if you want live database statistics instead of the offline notice card.
