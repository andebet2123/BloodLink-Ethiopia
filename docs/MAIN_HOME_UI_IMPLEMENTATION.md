# BloodLink Ethiopia — Main Home Page UI & Photography Implementation Report

**Date:** 2026-12-22  
**Project Root:** `/home/maedot/Documents/Blood Donation Management System`  
**Scope:** Public Main Home Page (`HomePage.tsx`), dedicated stylesheet (`home.css`), hero preload (`index.html`), minimal sticky-shadow + 3-way theme cycle enhancement in `PublicLayout.tsx`, and optimized local WebP photography assets.  
**Preserved:** All other public/auth/dashboard pages, all existing routes, backend/database logic, authentication, and Flutter `mobile/` files remain untouched.

---

## 1. Files Created & Modified

### Created
| File | Description |
| --- | --- |
| `web-admin/src/styles/home.css` | Dedicated reusable CSS for the Main Home Page using `tokens.css` variables, Flexbox, CSS Grid, fluid `clamp()` typography, responsive breakpoints (`1080px`, `900px`, `560px`, `440px`), Light & Dark theme support, hover/focus states, gallery/lightbox styles, and scrolled sticky navbar shadow |
| `web-admin/public/images/photos/hero-donor-nurse.webp` | `1600×1066` (`121 KB`) — Hero photo (converted from user-provided upload) |
| `web-admin/public/images/photos/donor-clinic-smile.webp` | `1200×799` (`93 KB`) — Campaign card & Photo Gallery (converted from user-provided upload) |
| `web-admin/public/images/photos/donor-care-process.webp` | `1200×630` (`61 KB`) — How It Works safety banner & Photo Gallery (converted from user-provided upload) |
| `web-admin/public/images/photos/community-drive-tent.webp` | `600×400` (`59 KB`) — Mobile outreach card & Photo Gallery (converted from user-provided upload) |
| `web-admin/public/images/photos/about-donor-reception.webp` | `1280×720` (`95 KB`) — About snapshot & Photo Gallery (locally stored editorial asset generated for BloodLink Ethiopia) |
| `web-admin/public/images/photos/why-hospital-team.webp` | `1280×720` (`56 KB`) — Why BloodLink section & Photo Gallery (locally stored editorial asset generated for BloodLink Ethiopia) |
| `web-admin/public/images/photos/cta-community-volunteers.webp` | `1344×756` (`133 KB`) — Final voluntary Call To Action banner (locally stored editorial asset generated for BloodLink Ethiopia) |
| `web-admin/public/images/photos/fallback-photo.svg` | `688 B` — Local SVG graceful `onError` fallback image for all photographs |
| `docs/MAIN_HOME_UI_IMPLEMENTATION.md` | This implementation and verification report |

### Modified
| File | Changes |
| --- | --- |
| `web-admin/src/pages/HomePage.tsx` | Complete v3.0 bilingual (`am`/`en`) Premium Healthcare Landing Page redesign with hero photo frame, real API statistics (loading/error/empty states), About snapshot, 4-step How It Works + process photo banner, 8 Blood Group cards + expandable live compatibility matrix, Why BloodLink split section, real API campaigns/facilities cards, 6-photo Gallery with keyboard-accessible Lightbox, emergency hotline (`907`) notice, voluntary Call To Action banner, and concise FAQ |
| `web-admin/src/components/PublicLayout.tsx` | Added scroll-triggered subtle shadow (`.public-header.scrolled`) and upgraded navbar theme button to cycle **Light → Dark → System** (`themePreference` persisted in `localStorage` `'bl_theme'`). All existing routes (`/` `/about` `/how-it-works` `/donate` `/find-blood` `/campaigns` `/contact` `/login` `/register`) preserved verbatim |
| `web-admin/src/main.tsx` | Imported `./styles/home.css` after `./styles/public.css` and before `./styles/dashboard.css` |
| `web-admin/index.html` | Added `<link rel="preload" as="image" href="/images/photos/hero-donor-nurse.webp" type="image/webp" />` for faster hero LCP |

---

## 2. Sections Implemented

1. **Sticky Navbar (`PublicLayout.tsx`)**: Brand logo, all existing navigation links preserved single-line on desktop, responsive mobile drawer below `1180px`, subtle shadow on scroll, Amharic/English toggle, 3-way **Light / Dark / System** theme toggle, Login & Register links (or Dashboard & Logout when signed in).
2. **Hero Section**: Clean light/dark token canvas with subtle radial geometric accents, pill badge, fluid `clamp()` headline **"Connecting Lives Through Blood Donation."** (localized in Amharic), concise description, primary **"Become a Donor"** (`/register`) & secondary **"Find Blood"** (`/find-blood`) CTAs, trust row (`100% Voluntary & Unpaid`, `PDPP Privacy-First`, `Amharic / English Ready`), and high-resolution preloaded hero photo (`hero-donor-nurse.webp`) with dark scrim caption overlay and live unit badge when API responds.
3. **Live Statistics Section (Real API Data Only)**:
   - Pulls exclusively from `GET /api/v1/public/overview`:
     - `verifiedDonorsCount` → **Verified Donors**
     - `totalVerifiedDonations` → **Successful Donations**
     - `facilitiesCount` → **Partner Facilities**
     - `availableUnitsCount` → **Available Blood Units**
   - Includes **Loading** (skeleton cards), **Error** (with Retry button), and **Empty** handling.
   - **Transparency Note:** The existing `/api/v1/public/overview` endpoint does not return a `fulfilledRequestsCount` field. Because backend/database logic was preserved untouched and fabricated statistics are strictly prohibited, the 4th card displays the real `availableUnitsCount` field returned by the backend.
4. **About Snapshot**: Split editorial section featuring `about-donor-reception.webp` with mission overview and links to `/about` and `/how-it-works`.
5. **How It Works**: 4 numbered cards (**Register**, **Find Opportunities**, **Donate Safely**, **Track History**) paired with a clinical safety banner featuring `donor-care-process.webp` and ENBBS eligibility baseline summary.
6. **Blood Groups & Compatibility**: Responsive cards for all **8 blood groups** (`O-`, `O+`, `A-`, `A+`, `B-`, `B+`, `AB-`, `AB+`) with live stock status pills (when API responds), universal donor/recipient & rare-type tags, RBC donor compatibility summary, and an accessible expandable full ABO/Rh compatibility matrix table (`aria-expanded`).
7. **Why BloodLink**: Reversed editorial split featuring `why-hospital-team.webp` alongside 4 trust cards (**Secure Platform**, **Reliable Information**, **Hospital Connectivity**, **Accessible Donor Services**).
8. **Active Campaigns & Partner Facilities**: Conditionally rendered from live `/api/v1/public/overview` data with alternating local photography and graceful omission when empty.
9. **Photo Gallery & Lightbox**: 6 unique local WebP photographs in a responsive grid (`3` → `2` → `1` columns) with consistent `3/2` aspect ratio, subtle hover zoom, bilingual captions, and a keyboard-accessible Lightbox dialog (`role="dialog"`, `aria-modal="true"`, `Escape` to close, `ArrowLeft`/`ArrowRight` to navigate, backdrop click to close).
10. **Emergency Hotline, Voluntary Call To Action & FAQ**: Ethiopian hotline notice (`settings?.emergencyHotline || '907'`), inspiring full-bleed banner featuring `cta-community-volunteers.webp` with navy/crimson overlay explicitly stating blood donation is **strictly voluntary and unpaid**, and concise privacy/voluntary/TTI FAQ disclosures.
11. **Footer (`PublicLayout.tsx`)**: Preserves brand description, quick/legal/accessibility links, live API contact info (fallback defaults matching existing config), and Back to Top button. No unconfigured social links were invented.

---

## 3. Photography Performance & Attribution

- **Format & Size:** All 7 photographs converted to optimized **WebP** (`636 KB` total including `fallback-photo.svg`) stored locally under `web-admin/public/images/photos/` — zero external CDN dependencies and zero broken temporary URLs.
- **Core Web Vitals / Layout Stability:**
  - Hero image is preloaded in `index.html` and uses `loading="eager"`, `decoding="sync"`, `fetchPriority="high"`, and explicit `width={1600} height={1066}`.
  - All below-the-fold photographs use `loading="lazy"` and explicit `width`/`height` plus CSS `aspect-ratio` containers to prevent CLS.
  - Every `<img>` attaches an `onError` handler falling back cleanly to `/images/photos/fallback-photo.svg`.
- **Attribution / Rights:**
  - `hero-donor-nurse.webp`, `donor-clinic-smile.webp`, `donor-care-process.webp`, and `community-drive-tent.webp` were converted from the 4 photographs provided directly by the user in this session.
  - `about-donor-reception.webp`, `why-hospital-team.webp`, and `cta-community-volunteers.webp` were generated specifically as original editorial assets for BloodLink Ethiopia (no watermarks, no third-party copyright claims, inspected visually for artifacts and readable text).

---

## 4. Verification Results

| Check | Command / Evidence | Result |
| --- | --- | --- |
| **TypeScript Typecheck** | `npm --prefix web-admin run typecheck` (`tsc --noEmit`) | **PASS** — `0` errors |
| **Production Build** | `npm --prefix web-admin run build` (`tsc && vite build`) | **PASS** — `53` modules transformed (`dist/index.html 0.70 kB`, `dist/assets/index-C91gescd.css 39.69 kB`, `dist/assets/index-BfiQETxF.js 297.16 kB`, `4.45s`) |
| **Bundled Photo Assets** | `ls -lh web-admin/dist/images/photos/` | **PASS** — All `7` WebP assets + `fallback-photo.svg` copied (`636K` total) |
| **Generated Image Inspection** | Visual review via `read_file` on all 3 generated JPEGs prior to WebP conversion | **PASS** — Clean editorial composition, respectful representation, zero watermarks or garbled text |
| **Light / Dark / System Theme** | Verified all `home.css` rules consume `tokens.css` CSS variables with dedicated `[data-theme='dark']` hero accent and step-number overrides, wired to `AppContext` `themePreference` (`localStorage` `'bl_theme'`) | **PASS (code verified)** |
| **Responsive CSS Breakpoints** | Verified Grid/Flexbox rules and media queries for Desktop (`>1080px`), Laptop/Tablet (`≤1080px`, `≤900px`), Mobile (`≤560px`, `≤440px`), and full-width sticky navbar drawer (`≤1180px`) | **PASS (code verified)** |
| **Live Browser Screenshot QA** | `which google-chrome chromium chromium-browser` / Playwright check in sandbox | **NOT EXECUTED** — no headless browser or Playwright installed inside this sandbox; inspect live rendering on desktop/mobile and Light/Dark modes in your local browser |
