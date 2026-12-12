# Hostel + Mess Index — Netlify conversion

Static frontend (`public/`) + Netlify Functions (`/api/*`, `/health`) +
Netlify Database (managed Postgres) + Netlify Blobs (photos).
Conversion of `~/workspace/hostel-mess-index` (original untouched).
Same proven pattern as Salary + Mehngai Netlify packages.

## Flows

- **Browse**: search + city/area/type/room/mess/max-rent filters, sort,
  quick-filter chips (plain filters — no AI label anywhere), compare
  2–3, monthly cost calculator, market reference ranges with sources.
- **Detail** (`/hostel.html?id=`): price/mess/fees, facilities,
  amenities, contact, map link, price history, master-approved photos.
- **Manager submit** (`/manager.html`): listing goes **PENDING and
  invisible** until master approval → then LISTED (unverified claim).
  No manager account in this conversion (see Scope note).
- **Master** (`/admin.html`): pending listing queue (approve/reject),
  pending photo queue with preview (approve/reject), verify with
  mandatory source note, hide/unhide, price edit with history, audit.

## Honesty rules baked in

- VERIFIED = master-confirmed with source + date; age shown publicly,
  warning after 90 days ("verified N days ago — re-check").
- LISTED = manager-submitted claim, unverified. EXAMPLE seed rows are
  labelled SAMPLE/EXAMPLE, excluded from default search and all counts.
- Manager photos are **pending until master approval** — never public
  before that; pending photo files require the master code.
- **Fail-closed admin**: `ADMIN_CODE` unset or <16 chars → every admin
  endpoint 503, public site keeps working. No default code anywhere.
  Timing-safe compare; code never in URL, never stored in browser.
- **DB-backed throttling**: submit 3/hour, photo 10/hour, admin-code
  failures 10/15 min per IP-hash + 100/15 min global. Only a salted
  HMAC hash of the IP is stored, pruned after 24h.
- Server-side validation on every field (enums, PK mobile format,
  Google-Maps-only links, rent/fee ranges); XSS-safe rendering
  (`esc()` on all user data) + CSP/security headers.

## Photos — payload discipline

Netlify Functions request limit is ~4.5 MB, so the original 5 MB
upload cap cannot work here. Instead:

1. Browser resizes before upload (`public/shared.js` `resizePhoto`):
   max 1600px, JPEG re-encode stepping down to **≤800 KB**.
2. Server hard-caps decoded photo at **1.5 MB** (413 above), checks
   magic bytes (JPG/PNG/WebP) and declared-type match, max 8 photos
   per listing, throttled 10/hour.
3. Bytes go to **Netlify Blobs** (`@netlify/blobs`, strong consistency);
   Postgres holds metadata + status. Production store `hostel-photos`;
   non-production contexts use `hostel-photos-preview` because Blobs
   `getStore` is shared across deploy contexts — preview uploads can
   never touch production photos.

## Scope note (plain)

Not ported from the original in this conversion: student/manager
accounts + login, student reviews + review photos, manager
self-service editing of own listings. Manager submission is a
moderated form instead of an account. If Hashir wants accounts/reviews
live, that is a follow-up conversion round — do not claim them.

## Environment variables (names only — values set in Netlify, never in code)

| Name | Who sets it | Notes |
|---|---|---|
| `ADMIN_CODE` | **Hashir only**, Netlify site settings | ≥16 chars, long + random. Until set, admin = 503 fail-closed. Safe to deploy before setting. |
| `THROTTLE_SALT` | Optional | Extra salt for IP hashing; derived from `ADMIN_CODE` if unset. |
| `NETLIFY_DB_URL` | Netlify automatically | Do not set manually. `@netlify/database` in package.json triggers provisioning. |
| `CONTEXT` | Netlify automatically | Used only to isolate preview photo blobs. |

## Local test (no Netlify account needed)

```
npm install
npm test        # handler flows (in-memory) + migration/Postgres store on pg-mem
npm run build   # file/syntax/secret/fake-AI-label verification (Netlify build command)
```

## Deploy — credit discipline first

Free plan: **300 credits/month shared across the whole team**.
Production deploy = **15 credits**; deploy previews are free;
bandwidth/requests/compute also draw credits. Photo-heavy traffic is
the main variable cost — approved photos are served through a
function with 1-day cache headers.

1. **Never enable auto-deploy on push.** Batch changes.
2. Always **preview first**, test the preview URL, then **one**
   production deploy.
3. Do not redeploy to "check" — each production deploy is 15 credits.

### Exact steps (repo route — this folder becomes `netlify-app/`)

1. Parent pushes this folder into the hostel repo as `netlify-app/`
   (exact file list in the handoff report; exclude `node_modules/`).
2. Netlify dashboard → Add new site → Import from Git → hostel repo.
   **Base directory: `netlify-app`** · Build command: `npm run build`
   · Publish directory: `public` (relative to base) · Functions:
   `netlify/functions` (from netlify.toml).
3. Immediately turn **OFF** automatic production deploys
   (Site settings → Build & deploy → Continuous deployment).
4. Hashir sets `ADMIN_CODE` himself (Site configuration →
   Environment variables). Value never in chat/code.
5. Deploy a **preview/draft first (free)**. Verify on the draft URL:
   - `/` loads; 6 real listings, counts exclude SAMPLE; filters work
   - `/health` → `{"ok":true,...,"admin_configured":true/false}`
   - Submit a test listing on `/manager.html` → invisible in search
   - Upload a large phone photo → resized in browser, accepted,
     still invisible publicly
   - `/admin.html`: wrong code 403 (or 503 if unset); correct code
     shows queues; approve listing + photo → both become visible
   - Detail page shows approved photo; verified-age line present
   - Mobile width check (375px) — not proven locally
6. Record credit balance, then **ONE production deploy (15 credits)**,
   re-run the same checks on the production URL, record balance after.

CLI route also works (`netlify deploy --build` preview, then
`netlify deploy --build --prod`) from inside `netlify-app/`.

## Database

- Migrations in `netlify/database/migrations/`, applied by Netlify on
  deploy (preview branch first). **Never edit/rename an applied
  migration** — add a new timestamped one.
- Preview deploys get a DB branch forked from production — treat
  preview data as real. Photo blobs are isolated by store name (above).
- Seed: 2 VERIFIED + 4 LISTED + 3 EXAMPLE listings, 16 reference
  ranges. Zero real manager submissions.

## Rollback

- Code: Deploys → previous deploy → Publish deploy.
- Data: migrations forward-only; corrective migration for bad data.
  Snapshot restore overwrites data — owner decision, last resort.
- Admin lockout clears itself after 15 minutes.

## Unproven until first preview deploy

Real Netlify Database provisioning/credit burn, Blobs behaviour on
the platform, function routing, browser photo-resize on a real phone,
and 375px visual layout. Local tests prove handler logic, SQL,
migration, seed, throttling, and photo guards.

## Updates

Current version: **1.1.0** (2026-12-12). The app checks `public/version.json`
on load and every 30 minutes (`public/update.js`); when a newer version is
published, visitors see a "New version available" banner and a footer chip
(`v1.1.0 · Check for updates`) for a manual check. "Update now" clears Cache
Storage, unregisters any service worker and reloads with `?v=<new version>`.

On **every push**, bump all three together: `version` in
`public/version.json`, `APP_VERSION` in `public/update.js`, and `version` in
`package.json` (plus `buildDate`/`notes` in `version.json`). If they drift,
visitors either never see the banner or see it forever.

Netlify credit freeze: this code is pushed to GitHub only — **no Netlify
deploy was made for v1.1.0**. The update feature goes live on the site after
the Vercel move / Netlify credit reset, whichever publishes this code first;
until then the live site does not have it yet.
