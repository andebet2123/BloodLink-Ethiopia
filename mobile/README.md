# BloodLink Ethiopia — Flutter Mobile App (`bloodlink_mobile`)

Role-based, offline-first Donor & Staff Mobile App targeting **Android 8.0+ (API 26+)**, with iOS and Web support scaffolding.

- **Organization:** `et.bloodlink`
- **Project Name:** `bloodlink_mobile`
- **Android Application ID:** `et.bloodlink.bloodlink_mobile` (`minSdk 26`)
- **Localization:** Amharic (`am`) & English (`en`) ARB files in `lib/l10n/` + Gregorian UTC ↔ Ethiopian Calendar converter in `lib/core/ethiopian_calendar.dart`

## Existing Application Modules (Preserved)
- `lib/main.dart` — Role-based shell (`donor`, `bloodBankStaff`, `hospitalStaff`, `labTech`), offline banner, Amharic/English toggle, Ethiopian calendar toggle, QR donor card, badges (1/5/10/25/50), PDPP notice.
- `lib/core/offline_sync_queue.dart` — Durable offline action queue with `idempotencyKey` deduplication and FIFO flush.
- `lib/core/ethiopian_calendar.dart` — Ethiopian calendar converter matching the backend API.
- `lib/core/certificate_pdf.dart` — PDF milestone certificate builder.
- `lib/l10n/app_am.arb` & `lib/l10n/app_en.arb` — Bilingual ARB localization strings.

## Syncing Native Platform Files & Running Locally (When Flutter SDK is Installed)
```bash
cd mobile
# Regenerates official Xcode project / Gradle wrapper binaries if needed while keeping lib/ intact:
flutter create . --org et.bloodlink --project-name bloodlink_mobile --platforms=android,ios,web
flutter pub get
flutter gen-l10n
flutter analyze
flutter test
flutter run
```
