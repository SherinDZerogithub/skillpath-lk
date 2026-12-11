# SkillPath LK — Android app

The Android version of SkillPath LK. It is a second client for the **same FastAPI backend** in `../backend`, so the
web app and the Android app share one PostgreSQL/PostGIS database, one Neo4j knowledge graph and one CGU/IT Admin
governance model.

| Layer | Technology |
|---|---|
| App | React Native 0.88 + Expo SDK 58, TypeScript (strict) |
| Navigation | Expo Router (file-based routes in `src/app/`) |
| Server data | TanStack Query (caching, pull-to-refresh, polling for chat) |
| Session | University e-mail OTP → JWT saved in the Android Keystore via `expo-secure-store` |
| Files | `expo-document-picker` for certificate PDFs and LinkedIn ZIP/PDF exports |

## Objective → screen map

| Objective | Screens (`src/app/`) |
|---|---|
| O1 Multi-source extraction | `(tabs)/skills.tsx`, `import/[source].tsx` (GitHub, LinkedIn text/ZIP/PDF, certificate PDF → review suggestions → confirm), `add-skill.tsx` |
| O2 Graph + roadmaps | `(tabs)/careers.tsx`, `career.tsx` (colour-coded skill gap, prerequisite-ordered roadmap with 3-state milestones and learning resources), `(tabs)/index.tsx` (career comparison) |
| O3 Local intelligence + governance | `career.tsx` → Salary tab (CGU-approved LKR medians, "demo figures" badge), `(tabs)/review.tsx` + `cgu-add.tsx` (CGU), `(tabs)/admin.tsx` (IT Admin) |
| O4 Peer marketplace | `(tabs)/marketplace.tsx` (filters by skill, price, distance), `listing/new.tsx`, `listing/[id].tsx`, `chat/[id].tsx` (request status + messages + reports) |
| Onboarding | `onboarding.tsx` — name, 18-item RIASEC interest check, target career (sorted by interest fit), postal area, research consent |

Tabs adapt to the role in the JWT: students see Home · My skills · Careers · Peer help · Profile; CGU accounts also
get **Review**; IT Admin accounts get **IT Admin**.

## Run it on your phone (fastest, no Android Studio)

1. Start the backend as usual: double-click `start.bat` in the project root (Docker Desktop running).
2. Install **Expo Go** from the Play Store on your Android phone. Phone and PC must be on the same Wi-Fi.
3. In this folder:
   ```bash
   npm install
   npx expo start
   ```
   (or double-click `start-mobile.bat` in the project root). Scan the QR code with Expo Go.
4. On the sign-in screen tap **Server** and enter `http://<your PC's IPv4 address>:18000`
   (`ipconfig` on Windows shows it, e.g. `http://192.168.1.25:18000`). Tap **Test & save**.
5. Sign in with your university e-mail; the 6-digit code is in Mailpit on the PC: http://localhost:18025.

If the phone can't reach the server: allow port 18000 through Windows Defender Firewall for *Private* networks,
and make sure the Wi-Fi is set to *Private*, not *Public*. Campus Wi-Fi often blocks device-to-device traffic; use a
phone hotspot with the PC connected to it instead.

## Demo mode (optional)

The normal test build starts without demo records. For a supervisor demo, set `SEED_DEMO=true` before starting
Docker Compose (for example, `$env:SEED_DEMO="true"; docker compose up -d --build`). Demo sign-ins are
`demo.nimal@sjp.ac.lk` (student), `demo.cgu@sjp.ac.lk` (CGU reviewer), and `demo.itadmin@sjp.ac.lk` (IT admin).
Their one-time codes appear in Mailpit at http://localhost:18025.

## Run it on the Android emulator

Install Android Studio, create a device (Pixel, API 35+), start it, then `npx expo start` and press **a**.
The default server address `http://10.0.2.2:18000` already points the emulator at your PC, so no change is needed.

## Build an installable APK (for supervisors / the demo)

```bash
npx eas-cli@latest login          # free Expo account
npx eas-cli@latest build -p android --profile preview
```
Expo builds it in the cloud and gives you a download link for the `.apk`. Profiles are in `eas.json`
(`preview` = APK, `production` = Play Store AAB). To build on your own PC instead: `npx expo run:android`
(needs Android Studio and the Android SDK).

### Build variants and plain HTTP

`app.config.ts` reads `APP_VARIANT` (set per profile in `eas.json`; unset means `development`):

- **development** and **preview** builds allow plain `http://` (`usesCleartextTraffic` via `expo-build-properties`),
  so the APK, the emulator (`http://10.0.2.2:18000`) and `npm run usb` (`adb reverse`, `http://localhost:8000`)
  can talk to the local Docker backend.
- **production** (Play Store AAB) turns cleartext off and needs `EXPO_PUBLIC_API_URL=https://…`. The build fails
  early with a clear error if it is missing or not `https://`. Set it as an EAS environment variable
  for the production environment:
  `npx eas-cli@latest env:create --environment production --name EXPO_PUBLIC_API_URL --value https://<your api host>`.
  In the app, the server screen refuses `http://` addresses in this build, and a stored `http://` address from a
  test install is ignored.

Check what a variant resolves to with `npx expo config --type public` (for example,
`APP_VARIANT=production EXPO_PUBLIC_API_URL=https://api.example.lk npx expo config --type public`).

To bake in a server address instead of typing it, create `mobile/.env` with
`EXPO_PUBLIC_API_URL=http://192.168.1.25:18000` before `npx expo start` or a build.

## Checks

```bash
npm run typecheck         # tsc --noEmit, strict mode
npm run bundle:android    # full Android JS bundle, catches import/route errors without a device
```

## Notes for the thesis

* All business rules stay in the backend (gap analysis, roadmap ordering, governance, PostGIS distance). The app only
  displays and submits, so the web and Android clients can never disagree, and the tests in `backend/tests/` cover the logic both use.
* Skills from extraction are only saved after the student ticks them (`/profile/skills/confirm-many`), matching the
  web flow and the ethics guideline.
* The RIASEC check (`src/lib/riasec.ts`) is a short in-house interest screener, not a validated instrument; describe it
  as such, or swap in the O*NET Interest Profiler Short Form items if your supervisors want a validated one.
* Demo data shows the same yellow banner and "demo figures" badges as the web app. Never report demo numbers in Chapter 6.
