# Localization & Calendar Specification

- **Mandatory Languages:** Amharic (`am`) and English (`en`) implemented across backend notification templates, Flutter ARB files (`mobile/lib/l10n/app_am.arb`, `app_en.arb`), and React Web Admin (`web-admin/src/i18n/messages.ts`).
- **Recommended Expansion:** `om` (Afaan Oromo) and `ti` (Tigrinya) are already permitted in the PostgreSQL `users.preferred_locale` constraint (`CHECK (preferred_locale IN ('am', 'en', 'om', 'ti'))`).
- **Date Storage Rule:** ALL timestamps stored in PostgreSQL and transmitted via REST API are **Gregorian UTC (ISO-8601 / `TIMESTAMPTZ`)**.
- **Ethiopian Calendar Display:** Shared JDN-based converter exists identically in:
  - Backend: `backend/src/core/localization.mjs` (`GET /api/v1/calendar/convert?iso=...`)
  - Flutter: `mobile/lib/core/ethiopian_calendar.dart`
  - Web Admin: `web-admin/src/utils/ethiopianCalendar.ts`
- **Verified Anchor:** `2026-09-11T00:00:00Z` -> `መስከረም 1፣ 2019 ዓ.ም` (`Meskerem 1, 2019 EC`).
