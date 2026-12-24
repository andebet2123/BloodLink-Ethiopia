# BloodLink Ethiopia — ነፃ Cloud Hosting Deployment መመሪያ (Zero-Secret Leak)

ይህ መመሪያ **BloodLink Ethiopia**ን ያለ ምንም ሚስጥር መፍሰስ በነፃ የክላውድ አገልግሎቶች ላይ ደረጃ በደረጃ እንዴት deploy እንደሚያደርጉ ያሳያል፦
- **Supabase** → PostgreSQL + PostGIS Database
- **Upstash** → Managed Redis (`rediss://` TLS)
- **Render.com** → NestJS Backend REST API (`render.yaml`)
- **Vercel** → React/Vite Web Admin & Public Site (`web-admin/vercel.json`)
- **Flutter Android APK** → ከLive Render API URL ጋር የተገናኘ

> [!CAUTION]
> **የደህንነት ሕግ (Zero-Secret Leak):** ምንም እውነተኛ `DATABASE_URL`፣ `REDIS_URL`፣ `JWT_SECRET`፣ `QR_SECRET` ወይም ፓስወርድ በGitHub ወይም በኮድ ፋይል ውስጥ **በፍጹም አታስቀምጡ**። ሁሉም ሚስጥሮች በRender እና Vercel Dashboards ውስጥ ብቻ መሞላት አለባቸው።

---

## ደረጃ 1፡ Supabase (PostgreSQL + PostGIS)
1. [supabase.com](https://supabase.com) ላይ ነፃ Account ፍጠሩና አዲስ **Project** ይፍጠሩ (ጠንካራ Database Password ያስቀምጡ)።
2. **Database → Extensions** ውስጥ **`postgis`** ፈልገው **Enable** ያድርጉ።
3. **SQL Editor** ውስጥ በዚህ ቅደም ተከተል የproject migrationsን (`backend/db/migrations/`) አስኪዱ፦
   1. `001_init_schema.sql`
   2. `002_platform_expansion.sql`
   3. `003_hierarchical_rbac_payments_alerts.sql`
   4. `004_notifications_and_sync_persistence.sql`
   5. `005_payment_webhook_events.sql`
   6. `006_db_security_rls.sql`
   7. `007_admin_totp_mfa.sql`
   *(ማሳሰቢያ፡ ለproduction `001_seed_data.sql` የዲሞ አካውንቶችን አታስኪዱ።)*
4. **Settings → Database → Connection string (URI)** ውስጥ **Direct / Transaction Pooler** connection stringን ገልብጡ (ለ`DATABASE_URL` በRender ላይ ይጠቅማል)።

---

## ደረጃ 2፡ Upstash (ነፃ Redis)
1. [upstash.com](https://upstash.com) ላይ ነፃ Account ፍጠሩና **Create Database** (Redis) ይምረጡ።
2. ከተፈጠረ በኋላ **Details → TLS Endpoint** ውስጥ **`rediss://...`** (በሁለት `s`!) የሚጀምረውን URL ገልብጡ (ለ`REDIS_URL`)።
   - የBloodLink `redis-resp.mjs` client `rediss://` TLSን በራሱ ይደግፋል።

---

## ደረጃ 3፡ ጠንካራ ሚስጥራዊ ቁልፎች (Secrets) መፍጠር
በTerminal ላይ 3 የተለያዩ 64-character ቁልፎችን ይፍጠሩ (እያንዳንዱን ለራሱ variable ብቻ ይጠቀሙ)፦
```bash
openssl rand -hex 32   # ለ JWT_SECRET
openssl rand -hex 32   # ለ QR_SECRET
openssl rand -hex 32   # ለ PAYMENT_WEBHOOK_SECRET
```

---

## ደረጃ 4፡ Render.com (Backend REST API)
1. ኮዱን ወደ የግል (private) GitHub repository push ያድርጉ (`.env` እንደማይገባ `.gitignore` ያረጋግጣል)።
2. [render.com](https://render.com) → **New → Blueprint** → Repositoryን ይምረጡ (`render.yaml` በራስ-ሰር ይነበባል)።
3. በRender Dashboard **Environment** ክፍል ውስጥ `sync: false` የሆኑትን 6ቱን ሚስጥሮች ይሙሉ፦
   - `DATABASE_URL` → ከSupabase የገለበጡት URI
   - `REDIS_URL` → ከUpstash የገለበጡት `rediss://...` URI
   - `JWT_SECRET` → 1ኛው `openssl rand -hex 32`
   - `QR_SECRET` → 2ኛው `openssl rand -hex 32`
   - `PAYMENT_WEBHOOK_SECRET` → 3ኛው `openssl rand -hex 32`
   - `CORS_ORIGIN` → የVercel URL (ለምሳሌ `https://bloodlink-ethiopia.vercel.app` — ያለ trailing `/`!)
4. `COOKIE_SAMESITE=None` እና `PG_SSL=true` አስቀድመው በ`render.yaml` ተቀምጠዋል (cross-domain `*.vercel.app` ↔ `*.onrender.com` HttpOnly refresh cookie እንዲሠራ)።
5. Deploy ሲያልቅ `https://<your-app>.onrender.com/api/v1/health/live` ይክፈቱ → `200 OK` መሆኑን ያረጋግጡ።

---

## ደረጃ 5፡ Vercel (Web Admin & Public Website)
1. [vercel.com](https://vercel.com) → **Add New Project** → Repositoryን ይምረጡ።
2. **Root Directory** = **`web-admin`** ይምረጡ።
3. Framework Preset: **Vite** (`Build Command`: `npm run build`, `Output Directory`: `dist`)።
4. **Environment Variables** ውስጥ አንድ variable ብቻ ይጨምሩ፦
   - **`VITE_API_BASE_URL`** = `https://<your-app>.onrender.com/api/v1`
5. **Deploy** ይጫኑ። የVercel URL ሲወጣ፣ በRender `CORS_ORIGIN` ላይ ያስተካክሉና Backendን redeploy ያድርጉ።
6. `/tools`, `/login`, `/about`, `/dashboard` ላይ refresh ቢያደርጉ `web-admin/vercel.json` 404 እንዳይመጣ ወደ `/index.html` ያስተላልፋል።

---

## ደረጃ 6፡ Flutter Android APK ከLive Render Backend ጋር ማገናኘት
```bash
cd mobile
flutter build apk --debug --dart-define=API_BASE_URL=https://<your-app>.onrender.com/api/v1
```
*(ለproduction signed release APK የራስዎን keystore በCI env vars በመጠቀም `flutter build apk --release --dart-define=API_BASE_URL=https://<your-app>.onrender.com/api/v1` ያስኪዱ።)*

---

## ማሳሰቢያ (Free Tier Behavior)
- Render ነፃ እቅድ ከ15 ደቂቃ እንቅስቃሴ-አልባነት በኋላ ይተኛል (spin-down)፤ የመጀመሪያው request 30–50 ሰከንድ ሊወስድ ይችላል።
- ለእውነተኛ ሕዝባዊ የሆስፒታል production ከpaid always-on plan፣ live `SMS/FCM/Fayda/Payment` credentials እና `MFA_ENFORCE_ADMINS=true` ጋር መጠቀም ይመከራል።
