# BloodLink Ethiopia — Mobile Native Google Sign-In Setup

Native Google Sign-In in `mobile/` uses the official `google_sign_in` (`^6.2.2`, resolved `6.3.0`) package and exchanges **only the Google-signed ID token** with `POST /api/v1/auth/google`.

**Security rule:** Never embed `GOOGLE_CLIENT_SECRET` in the Flutter mobile app. Only public OAuth Client IDs are passed via `--dart-define`.

---

## 1. Existing App Identifiers (Verified in Repo)

| Platform | Identifier | File |
|---|---|---|
| **Android `applicationId` / package** | `et.bloodlink.bloodlink_mobile` | `mobile/android/app/build.gradle.kts` (`minSdk = 26`) |
| **iOS `PRODUCT_BUNDLE_IDENTIFIER`** | `et.bloodlink.bloodlinkMobile` | `mobile/ios/Runner/Info.plist` & `project.pbxproj` |

---

## 2. Google Cloud Console Setup

Create **three** OAuth 2.0 Client IDs under the same Google Cloud project (**APIs & Services → Credentials → Create Credentials → OAuth client ID**):

### A. Web Application Client ID (`serverClientId` — REQUIRED for ID tokens)
- Used by **both** Android & iOS native SDKs so Google issues a verifiable ID token whose `aud` claim matches the NestJS backend.
- Add this value to:
  - Backend Render env: `GOOGLE_CLIENT_ID=<web-client-id>` (and include in `GOOGLE_ALLOWED_CLIENT_IDS` if using multiple client IDs)
  - Flutter build flag: `--dart-define=GOOGLE_SERVER_CLIENT_ID=<web-client-id>`

### B. Android Client ID (`et.bloodlink.bloodlink_mobile`)
- **Application type:** Android
- **Package name:** `et.bloodlink.bloodlink_mobile`
- **SHA-1 & SHA-256 signing fingerprints:** Obtain **both** debug and release fingerprints (plus Google Play App Signing fingerprint if publishing to Play Store):
  ```bash
  # Debug keystore (local development)
  keytool -list -v -alias androiddebugkey \
    -keystore ~/.android/debug.keystore \
    -storepass android -keypass android | grep -E "SHA1|SHA256"

  # Release keystore (production — enter password interactively)
  keytool -list -v -alias <RELEASE_KEY_ALIAS> \
    -keystore <PATH_TO_RELEASE_KEYSTORE> | grep -E "SHA1|SHA256"

  # Or via Gradle signingReport
  cd mobile/android && ./gradlew signingReport
  ```
- Register **both** debug and release SHA-1 fingerprints in Google Cloud Console (create one Android OAuth Client ID per fingerprint if needed, or add via Firebase/GCP).
- Pass `--dart-define=GOOGLE_ANDROID_CLIENT_ID=<android-client-id>` for documentation/reference (Android SDK validates via package name + SHA-1).

### C. iOS Client ID (`et.bloodlink.bloodlinkMobile`)
- **Application type:** iOS
- **Bundle ID:** `et.bloodlink.bloodlinkMobile`
- Copy the generated **iOS Client ID** (`<id>.apps.googleusercontent.com`) and **iOS URL scheme / reversed client ID** (`com.googleusercontent.apps.<id>`).
- Add the following to `mobile/ios/Runner/Info.plist` inside the root `<dict>`:
  ```xml
  <key>GIDClientID</key>
  <string><IOS_CLIENT_ID>.apps.googleusercontent.com</string>
  <key>CFBundleURLTypes</key>
  <array>
    <dict>
      <key>CFBundleTypeRole</key>
      <string>Editor</string>
      <key>CFBundleURLSchemes</key>
      <array>
        <string>com.googleusercontent.apps.<IOS_REVERSED_CLIENT_ID></string>
      </array>
    </dict>
  </array>
  ```
- Pass `--dart-define=GOOGLE_IOS_CLIENT_ID=<ios-client-id>` when building for iOS.

---

## 3. Running & Building With Public Client IDs

```bash
# Development run
cd mobile
flutter run \
  --dart-define=API_BASE_URL=https://bloodlink-ethiopia-api.onrender.com/api/v1 \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=<WEB_OAUTH_CLIENT_ID> \
  --dart-define=GOOGLE_ANDROID_CLIENT_ID=<ANDROID_OAUTH_CLIENT_ID> \
  --dart-define=GOOGLE_IOS_CLIENT_ID=<IOS_OAUTH_CLIENT_ID>

# Production Android APK / App Bundle release
flutter build apk --release \
  --dart-define=API_BASE_URL=https://bloodlink-ethiopia-api.onrender.com/api/v1 \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=<WEB_OAUTH_CLIENT_ID> \
  --dart-define=GOOGLE_ANDROID_CLIENT_ID=<ANDROID_OAUTH_CLIENT_ID>

flutter build appbundle --release \
  --dart-define=API_BASE_URL=https://bloodlink-ethiopia-api.onrender.com/api/v1 \
  --dart-define=GOOGLE_SERVER_CLIENT_ID=<WEB_OAUTH_CLIENT_ID> \
  --dart-define=GOOGLE_ANDROID_CLIENT_ID=<ANDROID_OAUTH_CLIENT_ID>
```

---

## 4. Security & Behavior Guarantees

- **Zero frontend trust:** Only `idToken` (plus public non-privileged `role` and optional `mfaCode` / `preferredLocale`) is sent to `POST /api/v1/auth/google`. The backend validates signature, issuer, audience, expiration, `sub`, and `email_verified = true` using `google-auth-library`.
- **Anti-account-takeover:** Existing email/password accounts cannot be hijacked by email matching alone (`409 Conflict`).
- **No self-assigned admin roles:** Public registration sends `role: 'DONOR'` only.
- **MFA preserved:** If a privileged account (`SUPER_ADMIN` / `ADMIN`) with TOTP enabled signs in via Google, the mobile login screen shows the Authenticator / recovery code input automatically.
- **Sign-out & account switching:** Logout clears both local secure storage (`FlutterSecureStorage`) and the native Google Sign-In session. Tapping **Switch Google account** forces the native account chooser.
- **Preserved Android security:** `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and release signing configuration remain unchanged.
