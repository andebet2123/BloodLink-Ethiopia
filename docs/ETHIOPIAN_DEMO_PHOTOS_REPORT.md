# BloodLink Ethiopia — Ethiopian Demo Photography Report

**Date:** 2026-12-22  
**Project Root:** `/home/maedot/Documents/Blood Donation Management System`  
**Platforms Updated:** Web Home Page (`web-admin/`) and Flutter Mobile App (`mobile/`)  
**Preserved:** Authentication, REST APIs, database schema/migrations, business logic, and protected Flutter core files (`ethiopian_calendar.dart`, `offline_sync_queue.dart`, `certificate_pdf.dart`).

---

## 1. Summary

Replaced all 4 previous non-Ethiopian demo photographs (`hero-donor-nurse.webp`, `donor-clinic-smile.webp`, `donor-care-process.webp`, `community-drive-tent.webp`) with cohesive, natural-lighting **Ethiopian-themed documentary-style demo photographs**, added a dedicated **Blood Donation Awareness** photo (`awareness-counseling.webp`), and bundled optimized compact WebP versions into the **Flutter Mobile App (`mobile/assets/images/`)** with semantic accessibility labels and graceful fallbacks.

All **8 Ethiopian WebP photographs** depict Ethiopian volunteer donors, doctors, nurses, university students, and community outreach teams in realistic Addis Ababa / Ethiopian clinic and campus settings — zero watermarks, zero foreign signage, and zero graphic medical imagery.

---

## 2. Image Inventory, Placement & Specifications

### Web Admin (`web-admin/public/images/photos/` — `800 KB` total)

| Asset Filename | Dimensions | Size | Page Location(s) | Status |
| --- | --- | --- | --- | --- |
| `hero-donor-nurse.webp` | `1344×756` | `68 KB` | **Main Home Hero** (preloaded, `fetchPriority="high"`) & Gallery | **Replaced (Ethiopian)** |
| `about-donor-reception.webp` | `1280×720` | `95 KB` | **About BloodLink** split section & Gallery | **Active (Ethiopian)** |
| `donor-care-process.webp` | `1280×720` | `66 KB` | **How It Works** clinical screening banner & Gallery | **Replaced (Ethiopian)** |
| `why-hospital-team.webp` | `1280×720` | `56 KB` | **Why Choose BloodLink** split section & Gallery | **Active (East African/Ethiopian)** |
| `donor-clinic-smile.webp` | `1280×720` | `59 KB` | **Community & Campaigns** card (alternating) & Gallery | **Replaced (Ethiopian)** |
| `community-drive-tent.webp` | `1280×720` | `221 KB` | **Community & Campaigns** card (alternating) & Gallery | **Replaced (Ethiopian)** |
| `awareness-counseling.webp` | `1280×720` | `88 KB` | **Blood Donation Awareness** banner (Blood Groups section) | **Added (Ethiopian)** |
| `cta-community-volunteers.webp` | `1344×756` | `133 KB` | **Final Voluntary Call-to-Action** banner | **Active (Ethiopian)** |
| `fallback-photo.svg` | `800×533` | `688 B` | `onError` fallback for every `<img>` on Web Home | **Active** |

### Flutter Mobile (`mobile/assets/images/` — `140 KB` total)

| Asset Filename | Max Width | Size | Screen Location | Fallback |
| --- | --- | --- | --- | --- |
| `hero-donor-nurse.webp` | `720px` | `25 KB` | Donor Home — `_EthiopianCommunityBanner` (Safe Voluntary Care) | `errorBuilder` → `Icons.volunteer_activism_outlined` |
| `awareness-counseling.webp` | `720px` | `33 KB` | Donor Home — `_EthiopianCommunityBanner` (Awareness & Privacy) | `errorBuilder` → `Icons.volunteer_activism_outlined` |
| `community-drive-tent.webp` | `720px` | `75 KB` | Donate Tab — `AAU Campus Blood Drive` card | `errorBuilder` → `Icons.volunteer_activism_outlined` |

---

## 3. Source, Provenance & License Status

| Property | Details |
| --- | --- |
| **Source** | Original editorial demo assets generated specifically for **BloodLink Ethiopia** inside this session using the built-in `image-generator` tool (`addis_blood_donation_center`, `ethiopian_blood_donor_hero`, `ethiopian_blood_donor_candid`, `ethiopia_campus_blood_drive`, `ethiopian_doctor_blood_donation_awareness`, `ethiopian_blood_donor_reception_clean`, `blood_bank_coordination_hero`, `ethiopian_blood_donation_volunteers_hero`). |
| **External URLs / Scraping** | None — the sandbox environment has no outbound web access to download Unsplash/Pexels files, and zero third-party URLs or stock watermarks are referenced. |
| **License / Usage Rights** | Project-created demo imagery for development, capstone defense, and local presentation. Zero third-party copyright infringement or unlicensed stock reuse. |
| **Visual Inspection** | All 8 source JPEGs were visually inspected with `read_file` prior to WebP conversion to confirm authentic Ethiopian features/environments, natural lighting, zero garbled text, zero watermarks, and respectful non-graphic representation. |
| **Production Note** | Before a national public launch (e.g., ENBBS deployment), these demo assets can be swapped drop-in under the same filenames with real documentary photographs accompanied by written donor/staff model releases and photographer attribution. |

---

## 4. Technical Implementation Details

- **Format & Optimization:** All assets encoded as **WebP** via Pillow `11.1.0` (`method=6`, quality `78–84`), keeping Web assets to `800 KB` total and Mobile assets to `140 KB` total.
- **Loading & Layout Stability (Web):**
  - Hero image preloaded via `<link rel="preload" as="image" href="/images/photos/hero-donor-nurse.webp" type="image/webp" />` with `loading="eager"`, `decoding="sync"`, `fetchPriority="high"`, and explicit `width={1344} height={756}`.
  - Below-the-fold images use `loading="lazy"` with explicit `width`/`height` attributes matching native `16:9` aspect ratios to eliminate CLS.
- **Accessibility:**
  - Descriptive bilingual (`am` / `en`) `alt` text on every Web `<img>` and `semanticLabel` on every Flutter `Image.asset`.
  - Graceful fallbacks on both Web (`fallback-photo.svg` via `onError`) and Mobile (`errorBuilder` themed icon container).
- **Files Updated:**
  - `web-admin/src/pages/HomePage.tsx`
  - `mobile/pubspec.yaml` (added `assets/images/`)
  - `mobile/lib/main.dart` (added `_EthiopianCommunityBanner`)
  - `mobile/lib/features/role_views.dart` (added AAU drive campus photo card)

---

## 5. Verification Results

| Target | Command | Result |
| --- | --- | --- |
| **Web Admin Typecheck & Build** | `npm --prefix web-admin run typecheck && npm --prefix web-admin run build` | **PASS** — `0` errors; `53` modules (`dist/assets/index-C91gescd.css 39.69 kB`, `dist/assets/index-cuBc3HAN.js 298.52 kB`, `4.91s`) |
| **Web Dist Assets** | `ls -lh web-admin/dist/images/photos/` | **PASS** — All `8` Ethiopian WebP files + `fallback-photo.svg` present (`800K`) |
| **Flutter Assets & Format** | `flutter pub get && dart format lib/main.dart lib/features/role_views.dart` | **PASS** — Dependencies resolved; `Formatted 2 files (0 changed)` |
| **Flutter Static Analysis** | `flutter analyze --no-pub` | **PASS** — `No issues found!` (`19.0s`) |
| **Flutter Tests** | `flutter test` | **PASS** — `+7: All tests passed!` (`9s`) |
| **Mobile Asset Bundle** | `ls -lh mobile/assets/images/` | **PASS** — `3` compact Ethiopian WebP files (`140K` total) |
| **Live Browser / Emulator Visual QA** | Headless sandbox check | **NOT EXECUTED** — no live browser/emulator screenshots captured inside this environment; inspect desktop/tablet/mobile rendering locally |
