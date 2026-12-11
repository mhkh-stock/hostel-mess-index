// Hostel + Mess Index (Netlify) tests: handler flows on an in-memory
// store + real migration/Postgres store on pg-mem. Run: npm test
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHandler, validateSubmission, detectImage, PHOTO_MAX_BYTES } from './lib/core.mjs';
import { createPgStore } from './lib/store-pg.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; } else { fail++; console.error('FAIL: ' + name); }
}
function eq(a, b, name) { ok(a === b, name + ' (got ' + JSON.stringify(a) + ', want ' + JSON.stringify(b) + ')'); }

// ---------- in-memory store (same interface as store-pg) ----------
function memStore() {
  let lid = 0, pid = 0;
  const listings = [], photos = [], refs = [], history = [], audit = [], throttle = [];
  const blobs = new Map();
  const seed = (r) => listings.push({ id: ++lid, hidden: 0, last_verified: '', facilities: '[]',
    amenities: '{}', contact_phone: '', whatsapp: '', address: '', maps_url: '', distance_text: '',
    rules: '', mess_menu: '', security_deposit_pkr: null, advance_pkr: null,
    admission_fee_pkr: null, seats_total: null, seats_available: null,
    manager_name: '', contact_gmail: '', created_at: '2026-12-11', ...r });
  seed({ name: 'UET Dorm', city: 'Lahore', area: 'UET Campus Area', near_university: 'UET Lahore',
    type: 'boys', room: 'dorm', rent_pkr: 11644, price_basis: 'semester', mess_included: 0,
    mess_pkr: 0, meals_per_day: 0, source: 'Official fee breakup', status: 'VERIFIED', last_verified: '2026-11-04' });
  seed({ name: 'Old Verified', city: 'Lahore', area: 'Johar Town', near_university: '',
    type: 'girls', room: 'single', rent_pkr: 18000, price_basis: 'month', mess_included: 1,
    mess_pkr: 0, meals_per_day: 3, source: 'Visited', status: 'VERIFIED', last_verified: '2026-01-01' });
  seed({ name: 'Wapda Boys', city: 'Lahore', area: 'Wapda Town', near_university: 'PU',
    type: 'boys', room: 'double', rent_pkr: 20000, price_basis: 'month', mess_included: 1,
    mess_pkr: 0, meals_per_day: 3, facilities: '["WiFi"]', source: 'site claim', status: 'LISTED' });
  seed({ name: 'Example Boys', city: 'Peshawar', area: 'University Road', near_university: 'UoP',
    type: 'boys', room: 'double', rent_pkr: 15000, price_basis: 'month', mess_included: 0,
    mess_pkr: 8000, meals_per_day: 3, source: 'EXAMPLE', status: 'EXAMPLE' });
  refs.push({ id: 1, scope: 'Lahore budget', figure: 'PKR 10,000–15,000', source: 'guide', date_label: 'Jan 2026', note: 'range' });
  return {
    _listings: listings, _photos: photos, _blobs: blobs, _audit: audit,
    async listReference() { return refs; },
    async listPublicListings({ city, area, type, room, mess, showExamples }) {
      return listings.filter((l) => !l.hidden &&
        (showExamples ? ['VERIFIED', 'LISTED', 'EXAMPLE'] : ['VERIFIED', 'LISTED']).includes(l.status) &&
        (!city || l.city === city) && (!area || l.area === area) && (!type || l.type === type) &&
        (!room || l.room === room) &&
        (mess !== 'included' || l.mess_included === 1) && (mess !== 'separate' || l.mess_included === 0));
    },
    async getListing(id) { return listings.find((l) => l.id === id) || null; },
    async insertListing(v) { const r = { id: ++lid, hidden: 0, last_verified: '', created_at: 'now', ...v }; listings.push(r); return r.id; },
    async listListingsByStatus(s) { return listings.filter((l) => l.status === s); },
    async listAllListings() { return listings; },
    async setListingStatus(id, s) { listings.find((l) => l.id === id).status = s; },
    async verifyListing(id, source, date) { const l = listings.find((x) => x.id === id); l.status = 'VERIFIED'; l.source = source; l.last_verified = date; },
    async setListingHidden(id, h) { listings.find((l) => l.id === id).hidden = h; },
    async updateListingPrice(id, field, v) { listings.find((l) => l.id === id)[field] = v; },
    async insertPriceHistory(listing_id, field, old_value, new_value, changed_date) {
      history.push({ listing_id, field, old_value, new_value, changed_date }); },
    async listPriceHistory(id) { return history.filter((h) => h.listing_id === id); },
    async countPhotos(id) { return photos.filter((p) => p.listing_id === id && p.status !== 'rejected').length; },
    async insertPhoto(ph) { const r = { id: ++pid, status: 'pending', ...ph }; photos.push(r); return r.id; },
    async getPhoto(id) { return photos.find((p) => p.id === id) || null; },
    async listPhotos(id, s) { return photos.filter((p) => p.listing_id === id && p.status === s); },
    async listPendingPhotos() {
      return photos.filter((p) => p.status === 'pending')
        .map((p) => ({ ...p, listing_name: (listings.find((l) => l.id === p.listing_id) || {}).name || '' })); },
    async setPhotoStatus(id, s) { photos.find((p) => p.id === id).status = s; },
    async putPhotoBlob(k, buf) { blobs.set(k, buf); },
    async getPhotoBlob(k) { return blobs.get(k) || null; },
    async insertAudit(a) { audit.push(a); },
    async listAudit() { return audit; },
    async throttleCount(kind, hash, since) {
      return throttle.filter((t) => t.kind === kind && t.hash === hash && t.at > since).length; },
    async throttleGlobalCount(kind, since) {
      return throttle.filter((t) => t.kind === kind && t.at > since).length; },
    async throttleRecord(kind, hash, at) { throttle.push({ kind, hash, at }); },
    async throttlePrune(before) {
      for (let i = throttle.length - 1; i >= 0; i--) if (throttle[i].at <= before) throttle.splice(i, 1); },
  };
}

const CODE = 'test-master-code-0123456789';
function req(pathname, { method = 'GET', body, code, ip = '1.2.3.4' } = {}) {
  const headers = { 'x-nf-client-connection-ip': ip };
  if (code) headers.authorization = 'Bearer ' + code;
  if (body) headers['content-type'] = 'application/json';
  return new Request('https://example.netlify.app' + pathname,
    { method, headers, body: body ? JSON.stringify(body) : undefined });
}
const validSubmit = { name: 'New Boys Hostel', city: 'Peshawar', area: 'Hayatabad',
  near_university: 'UET Peshawar', type: 'boys', room: 'double', rent_pkr: 14000,
  mess_included: false, mess_pkr: 7000, meals_per_day: 3, manager_name: 'Test Manager',
  contact_phone: '03001234567', facilities: ['WiFi', 'security'] };
const jpegB64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');
const pngB64 = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 3)]).toString('base64');

// ---------- unit: validation + image sniffing ----------
eq(detectImage(Buffer.from([0xff, 0xd8, 0xff])), 'jpeg', 'detect jpeg magic');
eq(detectImage(Buffer.from('GIF89a......')), null, 'gif rejected by sniff');
ok(validateSubmission(validSubmit).value, 'valid submission passes');
ok(validateSubmission({ ...validSubmit, city: 'Karachi' }).errors, 'unknown city rejected');
ok(validateSubmission({ ...validSubmit, area: 'Johar Town' }).errors, 'area/city mismatch rejected');
ok(validateSubmission({ ...validSubmit, contact_phone: '12345' }).errors, 'bad phone rejected');
ok(validateSubmission({ ...validSubmit, rent_pkr: -5 }).errors, 'negative rent rejected');
ok(validateSubmission({ ...validSubmit, rent_pkr: 14000.5 }).errors, 'fractional rent rejected');
ok(validateSubmission({ ...validSubmit, maps_url: 'https://evil.example/maps' }).errors, 'non-google maps url rejected');
ok(validateSubmission({ ...validSubmit, facilities: ['pool'] }).errors, 'unknown facility rejected');
ok(validateSubmission({ ...validSubmit, name: '<script>alert(1)</script> Hostel' }).value.name.includes('<script>'),
  'xss payload stored as data (escaped at render, checked below)');

// ---------- handler flows ----------
const store = memStore();
const h = createHandler({ store, env: { ADMIN_CODE: CODE } });
let r = await h(req('/health')); let d = await r.json();
eq(r.status, 200, 'health 200'); eq(d.admin_configured, true, 'health admin_configured');
r = await h(req('/api/meta')); d = await r.json();
eq(d.photo_max_bytes, PHOTO_MAX_BYTES, 'meta photo cap');
ok(!JSON.stringify(d).match(/Ask Hostel AI/i), 'no fake AI label in meta');

r = await h(req('/api/listings')); d = await r.json();
eq(d.listings.length, 3, 'default search excludes EXAMPLE');
eq(d.counts.total, 3, 'counts exclude EXAMPLE');
eq(d.counts.verified, 2, 'verified count');
ok(d.listings.every((l) => l.status !== 'EXAMPLE'), 'no example rows by default');
const uet = d.listings.find((l) => l.name === 'UET Dorm');
eq(uet.monthly_rent_equivalent, 1941, 'semester rent monthly equivalent');
ok(uet.verified_age_days >= 0, 'verified age computed');
const old = d.listings.find((l) => l.name === 'Old Verified');
ok(old.verified_stale_warning && old.verified_stale_warning.includes('days ago'), 'stale verified warning >90d');
r = await h(req('/api/listings?show_examples=1')); d = await r.json();
eq(d.listings.length, 4, 'examples shown on request');
eq(d.counts.total, 3, 'counts still exclude examples when shown');
ok(d.listings.find((l) => l.is_example).sample_label.includes('SAMPLE'), 'example SAMPLE labelled');
r = await h(req('/api/listings?city=Lahore&type=girls')); d = await r.json();
eq(d.listings.length, 1, 'city+type filter');
r = await h(req('/api/listings?mess=included')); d = await r.json();
eq(d.listings.length, 2, 'mess included filter');
r = await h(req('/api/listings?max_rent=5000')); d = await r.json();
eq(d.listings.length, 1, 'max_rent uses monthly equivalent (semester row kept)');
r = await h(req('/api/listings?q=wapda')); d = await r.json();
eq(d.listings.length, 1, 'search by name');
r = await h(req('/api/listings?city=Karachi')); eq(r.status, 400, 'unknown city filter 400');
r = await h(req('/api/listings?sort=desc')); d = await r.json();
ok(d.listings[0].monthly_rent_equivalent >= d.listings[1].monthly_rent_equivalent, 'sort desc');
r = await h(req('/api/listings/3')); d = await r.json();
eq(d.listing.name, 'Wapda Boys', 'detail'); eq(d.photos.length, 0, 'detail no photos yet');
r = await h(req('/api/listings/999')); eq(r.status, 404, 'detail 404');
r = await h(req('/api/compare?ids=1,3')); d = await r.json();
eq(d.listings.length, 2, 'compare 2');
r = await h(req('/api/compare?ids=1')); eq(r.status, 400, 'compare needs 2-3');
r = await h(req('/api/calc?listing_id=3&extras=2000')); d = await r.json();
eq(d.total, 22000, 'calc total mess included');
r = await h(req('/api/calc?listing_id=4')); d = await r.json();
eq(d.total, 23000, 'calc total mess separate');
r = await h(req('/api/reference')); d = await r.json();
eq(d.rows.length, 1, 'reference rows');

// submit -> pending -> invisible -> approve -> visible
r = await h(req('/api/submit', { method: 'POST', body: validSubmit })); d = await r.json();
eq(r.status, 201, 'submit 201'); eq(d.status, 'PENDING', 'submit pending');
const newId = d.id;
r = await h(req('/api/listings?q=New%20Boys')); d = await r.json();
eq(d.listings.length, 0, 'pending listing invisible in search');
r = await h(req('/api/listings/' + newId)); eq(r.status, 404, 'pending detail 404');
r = await h(req('/api/submit', { method: 'POST', body: { ...validSubmit, contact_phone: 'abc' } }));
eq(r.status, 400, 'invalid submit 400');

// photo upload guards + pending invisibility
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: newId, kind: 'room',
  caption: 'Room <b>1</b>', content_type: 'image/jpeg', data_base64: jpegB64 } })); d = await r.json();
eq(r.status, 201, 'photo upload 201'); eq(d.status, 'pending', 'photo pending');
const photoId = d.id;
r = await h(req('/api/photos/file/' + photoId)); eq(r.status, 403, 'pending photo not public');
r = await h(req('/api/photos/file/' + photoId, { code: CODE })); eq(r.status, 200, 'master can preview pending photo');
eq(r.headers.get('content-type'), 'image/jpeg', 'photo content type');
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: newId, kind: 'room',
  content_type: 'image/png', data_base64: jpegB64 } }));
eq(r.status, 400, 'declared/content type mismatch rejected');
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: newId, kind: 'room',
  data_base64: Buffer.from('not an image at all').toString('base64') } }));
eq(r.status, 400, 'non-image rejected by magic bytes');
const bigB64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(PHOTO_MAX_BYTES + 10, 1)]).toString('base64');
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: newId, kind: 'room', data_base64: bigB64 } }));
eq(r.status, 413, 'oversized photo 413 (server cap 1.5MB)');
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: 4, kind: 'room', data_base64: jpegB64 } }));
eq(r.status, 404, 'photo on EXAMPLE listing rejected');
r = await h(req('/api/photos', { method: 'POST', body: { listing_id: newId, kind: 'review', data_base64: jpegB64 } }));
eq(r.status, 400, 'bad photo kind rejected');

// admin: wrong code, queue, approve listing + photo, visibility
r = await h(req('/api/admin/queue', { code: 'wrong-code-wrong-code' })); eq(r.status, 403, 'wrong admin code 403');
r = await h(req('/api/admin/queue?code=' + CODE)); eq(r.status, 403, 'code in query string rejected');
r = await h(req('/api/admin/queue', { code: CODE })); d = await r.json();
eq(d.pending_listings.length, 1, 'queue pending listing');
eq(d.pending_photos.length, 1, 'queue pending photo');
r = await h(req('/api/admin/listings/decide', { method: 'POST', code: CODE, body: { id: newId, decision: 'approve' } }));
d = await r.json(); eq(d.status, 'LISTED', 'approve -> LISTED');
r = await h(req('/api/listings?q=New%20Boys')); d = await r.json();
eq(d.listings.length, 1, 'approved listing visible');
r = await h(req('/api/listings/' + newId)); d = await r.json();
eq(d.photos.length, 0, 'pending photo still not on detail');
r = await h(req('/api/admin/photos/' + photoId + '/approve', { method: 'POST', code: CODE, body: {} }));
d = await r.json(); eq(d.status, 'approved', 'photo approved');
r = await h(req('/api/listings/' + newId)); d = await r.json();
eq(d.photos.length, 1, 'approved photo on detail');
r = await h(req('/api/photos/file/' + photoId)); eq(r.status, 200, 'approved photo public');
r = await h(req('/api/admin/photos/' + photoId + '/approve', { method: 'POST', code: CODE, body: {} }));
eq(r.status, 409, 'double photo approve 409');

// verify requires source; hide; edit + history; reject path
r = await h(req('/api/admin/verify', { method: 'POST', code: CODE, body: { id: newId } }));
eq(r.status, 400, 'verify without source 400');
r = await h(req('/api/admin/verify', { method: 'POST', code: CODE,
  body: { id: newId, source_note: 'Visited 2026-12-11, rent confirmed' } })); d = await r.json();
eq(d.status, 'VERIFIED', 'verify with source');
ok(d.last_verified, 'verify date set');
r = await h(req('/api/admin/edit', { method: 'POST', code: CODE, body: { id: newId, rent_pkr: 15000 } }));
eq(r.status, 200, 'admin edit rent');
r = await h(req('/api/listings/' + newId)); d = await r.json();
eq(d.history.length, 1, 'price history recorded');
eq(d.history[0].old_value, 14000, 'history old value');
r = await h(req('/api/admin/hide', { method: 'POST', code: CODE, body: { id: newId } }));
eq(r.status, 200, 'hide');
r = await h(req('/api/listings/' + newId)); eq(r.status, 404, 'hidden detail 404');
r = await h(req('/api/photos/file/' + photoId)); eq(r.status, 404, 'photo of hidden listing not public');
await h(req('/api/admin/hide', { method: 'POST', code: CODE, body: { id: newId, hidden: false } }));
r = await h(req('/api/submit', { method: 'POST', ip: '9.9.9.9', body: { ...validSubmit, name: 'Spam Hostel' } }));
d = await r.json(); const spamId = d.id;
r = await h(req('/api/admin/listings/decide', { method: 'POST', code: CODE, body: { id: spamId, decision: 'reject' } }));
d = await r.json(); eq(d.status, 'REJECTED', 'reject path');
r = await h(req('/api/listings?q=Spam')); d = await r.json();
eq(d.listings.length, 0, 'rejected invisible');
ok(store._audit.length >= 5, 'audit entries written');

// throttling: submit 3/hr, admin fails 10/15min
const store2 = memStore();
const h2 = createHandler({ store: store2, env: { ADMIN_CODE: CODE } });
for (let i = 0; i < 3; i++) {
  r = await h2(req('/api/submit', { method: 'POST', body: { ...validSubmit, name: 'Throttle ' + i } }));
  eq(r.status, 201, 'submit under limit ' + i);
}
r = await h2(req('/api/submit', { method: 'POST', body: validSubmit }));
eq(r.status, 429, 'submit throttled at 3/hr');
r = await h2(req('/api/submit', { method: 'POST', ip: '5.5.5.5', body: validSubmit }));
eq(r.status, 201, 'throttle is per-IP');
for (let i = 0; i < 10; i++) await h2(req('/api/admin/queue', { code: 'bad-bad-bad-bad-bad1', ip: '6.6.6.6' }));
r = await h2(req('/api/admin/queue', { code: CODE, ip: '6.6.6.6' }));
eq(r.status, 429, 'admin throttled after 10 fails');
r = await h2(req('/api/admin/queue', { code: CODE, ip: '7.7.7.7' }));
eq(r.status, 200, 'admin throttle per-IP, correct code elsewhere works');

// fail-closed admin
for (const env of [{}, { ADMIN_CODE: 'short' }]) {
  const hf = createHandler({ store: memStore(), env });
  r = await hf(req('/health')); d = await r.json();
  eq(d.admin_configured, false, 'fail-closed health');
  r = await hf(req('/api/listings')); eq(r.status, 200, 'public works fail-closed');
  r = await hf(req('/api/admin/queue', { code: 'anything-anything-any' }));
  eq(r.status, 503, 'admin 503 fail-closed');
  r = await hf(req('/api/admin/listings/decide', { method: 'POST', body: { id: 1, decision: 'approve', code: 'x'.repeat(20) } }));
  eq(r.status, 503, 'admin decide 503 fail-closed');
}

// XSS: frontend escapes (static proof) + API returns raw data only as JSON
const shared = fs.readFileSync(path.join(DIR, 'public/shared.js'), 'utf8');
ok(shared.includes('function esc('), 'esc() helper present');
for (const f of ['app.js', 'hostel.js', 'manager.js', 'admin.js']) {
  const src = fs.readFileSync(path.join(DIR, 'public', f), 'utf8');
  ok(src.includes('esc('), f + ' uses esc()');
  ok(!/\.innerHTML\s*=\s*[^;]*\+\s*l\.name/.test(src), f + ' no unescaped name into innerHTML');
}
ok(shared.includes('resizePhoto') && shared.includes('800 * 1024'), 'client resize target 800KB');
const mgr = fs.readFileSync(path.join(DIR, 'public/manager.js'), 'utf8');
ok(mgr.includes('resizePhoto(file)'), 'manager upload resizes before send');

// ---------- pg-mem: real migration + Postgres store ----------
try {
  const { newDb } = await import('pg-mem');
  const db = newDb();
  const migDir = path.join(DIR, 'netlify/database/migrations');
  for (const f of fs.readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
    db.public.none(fs.readFileSync(path.join(migDir, f), 'utf8'));
  }
  const { Pool } = db.adapters.createPg();
  const pool = new Pool();
  const blobMap = new Map();
  const pgStore = createPgStore((t, p) => pool.query(t, p), {
    async put(k, buf) { blobMap.set(k, buf); },
    async get(k) { return blobMap.get(k) || null; },
  });
  const hp = createHandler({ store: pgStore, env: { ADMIN_CODE: CODE } });
  r = await hp(req('/api/listings')); d = await r.json();
  eq(d.listings.length, 6, 'pg seed: 6 public listings (2 verified + 4 listed)');
  eq(d.counts.verified, 2, 'pg seed verified count');
  r = await hp(req('/api/listings?show_examples=1')); d = await r.json();
  eq(d.listings.length, 9, 'pg seed: 9 with examples');
  eq(d.counts.total, 6, 'pg counts exclude examples');
  r = await hp(req('/api/reference')); d = await r.json();
  eq(d.rows.length, 16, 'pg seed: 16 reference ranges');
  r = await hp(req('/api/submit', { method: 'POST', body: validSubmit })); d = await r.json();
  eq(r.status, 201, 'pg submit');
  const pgId = d.id;
  r = await hp(req('/api/photos', { method: 'POST', body: { listing_id: pgId, kind: 'mess',
    content_type: 'image/png', data_base64: pngB64 } })); d = await r.json();
  eq(r.status, 201, 'pg photo upload');
  const pgPhoto = d.id;
  r = await hp(req('/api/admin/queue', { code: CODE })); d = await r.json();
  eq(d.pending_listings.length, 1, 'pg queue listing');
  eq(d.pending_photos[0].listing_name, 'New Boys Hostel', 'pg queue photo join');
  await hp(req('/api/admin/listings/decide', { method: 'POST', code: CODE, body: { id: pgId, decision: 'approve' } }));
  await hp(req('/api/admin/photos/' + pgPhoto + '/approve', { method: 'POST', code: CODE, body: {} }));
  r = await hp(req('/api/listings/' + pgId)); d = await r.json();
  eq(d.listing.status, 'LISTED', 'pg approved visible');
  eq(d.photos.length, 1, 'pg approved photo visible');
  r = await hp(req('/api/photos/file/' + pgPhoto));
  eq(r.status, 200, 'pg photo file served');
  eq(r.headers.get('content-type'), 'image/png', 'pg photo mime');
  // throttle rows really in DB
  for (let i = 0; i < 3; i++) await hp(req('/api/submit', { method: 'POST', ip: '8.8.8.8', body: { ...validSubmit, name: 'PG T' + i } }));
  r = await hp(req('/api/submit', { method: 'POST', ip: '8.8.8.8', body: validSubmit }));
  eq(r.status, 429, 'pg DB-backed submit throttle');
  await pool.end();
} catch (e) {
  fail++; console.error('FAIL: pg-mem section threw: ' + (e && e.stack || e));
}

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
