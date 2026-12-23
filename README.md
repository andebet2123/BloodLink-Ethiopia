# BloodLink Ethiopia — Blood Donation Management System

**ብለድሊንክ ኢትዮጵያ** — 4th-year Software Engineering Capstone monorepo implementing a privacy-first, offline-capable Blood Donation Management System tailored for Ethiopia.

> **Source Document Note:** `BloodLink Ethiopia – SRS and Project Plan.docx` was not found inside this workspace directory; implementation reflects the full SRS requirements provided in the prompt. Place the `.docx` in `docs/` anytime for line-by-line traceability review.

## Architecture & Stack

- **Backend (`backend/`):** NestJS (Node.js 20+ / TypeScript) + single-source zero-dependency core engine (`src/core/*.mjs` + `index.d.ts`) + runnable local preview server (`scripts/dev-server.mjs`).
- **Database (`backend/db/`):** PostgreSQL 16/17 + **PostGIS** (`GEOGRAPHY(Point, 4326)`, GiST indexes, `blood_compatibility` lookup table, configurable `eligibility_rules`, immutable audit/history tables, FEFO & expiry alert views).
- **Mobile (`mobile/`):** Flutter (**Android 8.0+ / API 26+**), role-based, offline sync queue with idempotency keys, signed offline QR donor card & staff check-in, self-screening, milestone badges (`1, 5, 10, 25, 50`), PDF certificate builder, Amharic/English ARB i18n, Ethiopian calendar display, PDPP rights screen.
- **Web Admin (`web-admin/`):** React 18 + Vite + TypeScript portal for `BLOOD_BANK_ADMIN`, `HOSPITAL_STAFF`, `LAB_TECH`, and `SYSTEM_ADMIN` with bilingual UI and Gregorian/Ethiopian calendar toggle.
- **Infrastructure (`infra/`):** Docker Compose (`postgis/postgis:16-3.4`, Redis, Backend, Web Admin Nginx) + `.env.example`.
- **Docs (`docs/`):** [ERD.md](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/ERD.md), [openapi.yaml](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/openapi.yaml), [API_GUIDE.md](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/API_GUIDE.md), [PDPP_COMPLIANCE.md](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/PDPP_COMPLIANCE.md), [LOCALIZATION.md](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/LOCALIZATION.md), [TEST_REPORT.md](file:///home/maedot/Documents/Blood%20Donation%20Management%20System/docs/TEST_REPORT.md).

## Quickstart

### 1. Backend Tests & NestJS TypeScript Build
```bash
cd backend
npm install
npm run build   # tsc -p tsconfig.json -> 0 errors
npm test        # 35 / 35 PASS (unit, integration, E2E including POST /api/v1/sync/batch replay)
```

### 2. Flutter Mobile Verification
```bash
cd mobile
flutter analyze --no-pub   # No issues found!
flutter test               # 3 / 3 PASS
```

### 2. Run Local REST API Preview
```bash
cd backend
node scripts/dev-server.mjs
# Open http://localhost:3000/api/v1/health
```

### 3. Run Full Stack with Docker Compose (PostGIS + API + Web Admin)
```bash
cd infra
cp .env.example .env
docker compose up --build
```

### 4. React Web Admin Portal
```bash
cd web-admin
npm install
npm run typecheck   # tsc --noEmit -> 0 errors
npm run build       # Vite production build -> ✓ built in 3.77s
npm run dev
```

## Key Business Rules Verified
- **EligibilityService:** Configurable age, weight, sex-specific Hb & donation intervals, self-screening deferrals (`ELIGIBLE`, `TEMPORARILY_DEFERRED`, `PERMANENTLY_DEFERRED`, `UNKNOWN`).
- **MatchingService:** DB-backed `blood_compatibility` lookup table (no hardcoded `if` chains), **10 km urban / 50 km rural** radius, **72h anti-fatigue** bypassed only for `CRITICAL`, wave notifications, FEFO inventory ordering.
- **Inventory & TTI Safety Gate:** `COLLECTED -> QUARANTINE -> AVAILABLE -> RESERVED -> ISSUED | DISCARDED | EXPIRED`, strict TTI `NEGATIVE` gate, reactive TTI auto-discards & dispatches private counseling invite only, **3-day RBC / 1-day Platelet** expiry alerts.
- **Privacy & PDPP (Proclamation No. 1321/2024):** No patient names, optional Fayda sandbox hash only, data export JSON, anonymization-based erasure.
