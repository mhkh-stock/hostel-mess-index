// Hostel + Mess Index — Netlify Functions core.
// Pure handler factory: store + env injected, tests run production logic
// against in-memory store and pg-mem. Deployed function wires Postgres
// (lib/store-pg.mjs) + Netlify Blobs photo storage (lib/db.mjs).
//
// Honesty model (unchanged from original): VERIFIED = master-confirmed
// with source note + date (age shown, warning after 90 days); LISTED =
// manager-submitted claim, unverified; EXAMPLE = demo only, excluded
// from default search and all counts; PENDING/REJECTED never public.
// Manager photos wait PENDING until master approval — never public
// before that. No "AI" label anywhere: quick filters are plain filters.
// Admin fails CLOSED when ADMIN_CODE unset/<16 chars (503, public OK).
// Throttling is DB-backed (throttle_events, salted HMAC IP hash only).
import crypto from 'node:crypto';

export const CITIES = ['Peshawar', 'Lahore', 'Islamabad'];
export const AREAS = {
  Peshawar: ['UET Road', 'University Road', 'Hayatabad'],
  Lahore: ['Johar Town', 'Gulberg', 'Model Town', 'Wapda Town', 'Raiwind Road', 'UET Campus Area'],
  Islamabad: ['Hostel City / Park Road', 'H-8', 'I-8'],
};
export const TYPES = ['boys', 'girls', 'family'];
export const ROOMS = ['single', 'double', 'triple', 'dorm'];
export const FACILITIES = ['WiFi', 'laundry', 'security', 'generator', 'attached bath'];
export const AMENITIES = ['wifi', 'mess', 'laundry', 'ac', 'generator', 'geyser', 'parking',
  'cctv', 'security_guard', 'attached_bath', 'fridge', 'tv_lounge', 'library',
  'mineral_water', 'daily_cleaning', 'kitchen_access', 'gym'];
export const PHOTO_KINDS = ['hostel', 'location', 'room', 'mess'];
export const MAX_RENT = 500000;
// Photo payload discipline: Netlify Functions request limit is ~4.5 MB.
// The browser resizes/compresses to <=800 KB before upload; the server
// hard-caps decoded bytes at 1.5 MB so even a bypassing client cannot
// approach the platform limit. Original 5 MB cap does NOT carry over.
export const PHOTO_MAX_BYTES = 1500 * 1024;
export const MAX_PHOTOS_PER_LISTING = 8;
export const SUBMIT_LIMIT_PER_HOUR = 3;
export const PHOTO_LIMIT_PER_HOUR = 10;
export const ADMIN_FAIL_LIMIT = 10;
export const ADMIN_FAIL_GLOBAL_LIMIT = 100;
export const VERIFIED_STALE_DAYS = 90;
const MAX_BODY = 2_200_000; // base64 photo (~1.5MB decoded) + fields

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
function json(status, obj, extra) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...SECURITY_HEADERS, ...(extra || {}) },
  });
}
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
function toInt(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return null;
}
function parseJson(v, fallback) {
  if (v && typeof v === 'object') return v;
  try { const p = JSON.parse(v || ''); return p && typeof p === 'object' ? p : fallback; }
  catch { return fallback; }
}
export function detectImage(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}
export const PHOTO_MIME = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
export const PHOTO_EXT = { jpeg: 'jpg', png: 'png', webp: 'webp' };

export function publicListing(row, now = Date.now()) {
  const monthly = row.price_basis === 'semester' ? Math.round(row.rent_pkr / 6) : row.rent_pkr;
  let verifiedAgeDays = null;
  if (row.last_verified) {
    const t = Date.parse(row.last_verified + 'T00:00:00Z');
    if (Number.isFinite(t)) verifiedAgeDays = Math.max(0, Math.floor((now - t) / 86400000));
  }
  return {
    id: Number(row.id), name: row.name, city: row.city, area: row.area,
    near_university: row.near_university || '', type: row.type, room: row.room,
    rent_pkr: Number(row.rent_pkr), price_basis: row.price_basis,
    monthly_rent_equivalent: monthly,
    mess_included: Number(row.mess_included) === 1, mess_pkr: Number(row.mess_pkr),
    meals_per_day: Number(row.meals_per_day),
    monthly_total_estimate: monthly + (Number(row.mess_included) === 1 ? 0 : Number(row.mess_pkr)),
    facilities: parseJson(row.facilities, []),
    amenities: parseJson(row.amenities, {}),
    source: row.source || '', status: row.status,
    is_example: row.status === 'EXAMPLE',
    sample_label: row.status === 'EXAMPLE' ? 'SAMPLE / EXAMPLE — demo listing, not a real hostel' : null,
    last_verified: row.last_verified || '',
    verified_age_days: verifiedAgeDays,
    verified_stale_warning: row.status === 'VERIFIED' && verifiedAgeDays !== null && verifiedAgeDays > VERIFIED_STALE_DAYS
      ? `Verified ${verifiedAgeDays} days ago — prices may have changed. Re-check before paying.` : null,
    contact_phone: row.contact_phone || '', whatsapp: row.whatsapp || '',
    address: row.address || '', maps_url: row.maps_url || '',
    distance_text: row.distance_text || '', rules: row.rules || '',
    seats_total: row.seats_total === null || row.seats_total === undefined ? null : Number(row.seats_total),
    seats_available: row.seats_available === null || row.seats_available === undefined ? null : Number(row.seats_available),
    mess_menu: row.mess_menu || '',
    fees: {
      security_deposit_pkr: row.security_deposit_pkr ?? null,
      advance_pkr: row.advance_pkr ?? null,
      admission_fee_pkr: row.admission_fee_pkr ?? null,
    },
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
  };
}

function validMapsUrl(raw) {
  if (!raw) return true;
  let u; try { u = new URL(raw); } catch { return false; }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (host === 'maps.app.goo.gl') return true;
  if (host !== 'www.google.com' && host !== 'maps.google.com' && host !== 'google.com') return false;
  return u.pathname === '/maps' || u.pathname.startsWith('/maps/');
}
const PHONE_RE = /^(\+92|0)3\d{9}$/;
const GMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

export function validateSubmission(b) {
  const errors = [];
  const name = clean(b.name, 120);
  const city = clean(b.city, 40), area = clean(b.area, 60);
  const type = clean(b.type, 20), room = clean(b.room, 20);
  const rent = toInt(b.rent_pkr);
  const priceBasis = b.price_basis === 'semester' ? 'semester' : 'month';
  const messIncluded = b.mess_included === true || b.mess_included === 1 || b.mess_included === '1';
  const messPkr = b.mess_pkr === undefined || b.mess_pkr === '' ? 0 : toInt(b.mess_pkr);
  const meals = b.meals_per_day === undefined || b.meals_per_day === '' ? 0 : toInt(b.meals_per_day);
  const phone = clean(b.contact_phone, 20).replace(/[\s-]/g, '');
  const whatsapp = clean(b.whatsapp, 20).replace(/[\s-]/g, '');
  const gmail = clean(b.contact_gmail, 120).toLowerCase();
  const managerName = clean(b.manager_name, 80);
  if (name.length < 3) errors.push('hostel name required (min 3 chars)');
  if (!CITIES.includes(city)) errors.push('city must be Peshawar, Lahore or Islamabad');
  else if (!AREAS[city].includes(area)) errors.push('area must be one of the listed areas for ' + city);
  if (!TYPES.includes(type)) errors.push('type must be boys, girls or family');
  if (!ROOMS.includes(room)) errors.push('room must be single, double, triple or dorm');
  if (rent === null || rent <= 0 || rent >= MAX_RENT) errors.push('rent_pkr must be a whole number under PKR 500,000');
  if (messPkr === null || messPkr < 0 || messPkr >= MAX_RENT) errors.push('mess_pkr must be 0 or more, under PKR 500,000');
  if (meals === null || meals < 0 || meals > 5) errors.push('meals_per_day must be 0-5');
  if (!PHONE_RE.test(phone)) errors.push('contact_phone must be a Pakistani mobile (03xxxxxxxxx or +923xxxxxxxxx)');
  if (whatsapp && !PHONE_RE.test(whatsapp)) errors.push('whatsapp must be a Pakistani mobile number');
  if (gmail && !GMAIL_RE.test(gmail)) errors.push('contact_gmail is not a valid email');
  if (managerName.length < 2) errors.push('manager_name required');
  const mapsUrl = clean(b.maps_url, 500);
  if (!validMapsUrl(mapsUrl)) errors.push('maps_url must be a Google Maps https link');
  let facilities = [];
  if (b.facilities !== undefined) {
    if (!Array.isArray(b.facilities) || !b.facilities.every((f) => FACILITIES.includes(f))) {
      errors.push('facilities must be chosen from the listed facilities');
    } else facilities = [...new Set(b.facilities)];
  }
  let amenities = {};
  if (b.amenities !== undefined) {
    if (!b.amenities || typeof b.amenities !== 'object' || Array.isArray(b.amenities)) errors.push('amenities must be an object');
    else {
      for (const [k, v] of Object.entries(b.amenities)) {
        if (!AMENITIES.includes(k) || !['included', 'charged', 'not_available'].includes(v)) {
          errors.push('unknown amenity or state: ' + k); break;
        }
        amenities[k] = v;
      }
    }
  }
  const fee = (key) => {
    if (b[key] === undefined || b[key] === '' || b[key] === null) return null;
    const n = toInt(b[key]);
    if (n === null || n < 0 || n >= MAX_RENT * 4) { errors.push(key + ' invalid'); return null; }
    return n;
  };
  const seatsTotal = b.seats_total === undefined || b.seats_total === '' ? null : toInt(b.seats_total);
  const seatsAvail = b.seats_available === undefined || b.seats_available === '' ? null : toInt(b.seats_available);
  if ((seatsTotal !== null && (seatsTotal < 0 || seatsTotal > 10000)) ||
      (seatsAvail !== null && (seatsAvail < 0 || seatsAvail > 10000)) ||
      (seatsTotal !== null && seatsAvail !== null && seatsAvail > seatsTotal)) errors.push('seats values invalid');
  if (errors.length) return { errors };
  return {
    value: {
      name, city, area, near_university: clean(b.near_university, 120), type, room,
      rent_pkr: rent, price_basis: priceBasis, mess_included: messIncluded ? 1 : 0,
      mess_pkr: messIncluded ? 0 : messPkr, meals_per_day: meals,
      facilities: JSON.stringify(facilities), amenities: JSON.stringify(amenities),
      source: 'Manager-submitted — unverified claim', status: 'PENDING',
      contact_phone: phone, whatsapp, contact_gmail: gmail, manager_name: managerName,
      address: clean(b.address, 300), maps_url: mapsUrl,
      distance_text: clean(b.distance_text, 120), rules: clean(b.rules, 1000),
      mess_menu: clean(b.mess_menu, 1000),
      security_deposit_pkr: fee('security_deposit_pkr'), advance_pkr: fee('advance_pkr'),
      admission_fee_pkr: fee('admission_fee_pkr'),
      seats_total: seatsTotal, seats_available: seatsAvail,
    },
  };
}

export function createHandler({ store, env }) {
  const adminCode = env.ADMIN_CODE || '';
  const adminConfigured = adminCode.length >= 16;

  function clientIp(req) {
    const nf = req.headers.get('x-nf-client-connection-ip');
    if (nf) return nf.trim();
    const xff = req.headers.get('x-forwarded-for');
    if (xff) return xff.split(',')[0].trim();
    return 'unknown';
  }
  function ipHash(req) {
    const salt = env.THROTTLE_SALT || adminCode || 'unconfigured';
    return crypto.createHmac('sha256', salt).update(clientIp(req)).digest('hex');
  }
  function adminOk(code) {
    if (!adminConfigured || typeof code !== 'string' || !code) return false;
    const a = crypto.createHash('sha256').update(code).digest();
    const b = crypto.createHash('sha256').update(adminCode).digest();
    return crypto.timingSafeEqual(a, b);
  }
  function codeFrom(req, body) {
    const auth = req.headers.get('authorization') || '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    const hdr = req.headers.get('x-master-code');
    if (hdr) return hdr.trim();
    return body && typeof body.code === 'string' ? body.code : '';
  }
  async function adminGate(req, code) {
    if (!adminConfigured) {
      return json(503, { error: 'admin is not configured on this deployment (ADMIN_CODE unset or too short)' });
    }
    const now = Date.now(), hash = ipHash(req);
    const fails = await store.throttleCount('admin_fail', hash, now - 15 * 60 * 1000);
    const globalFails = await store.throttleGlobalCount('admin_fail', now - 15 * 60 * 1000);
    if (fails >= ADMIN_FAIL_LIMIT || globalFails >= ADMIN_FAIL_GLOBAL_LIMIT) {
      return json(429, { error: 'too many failed admin attempts — try again in 15 minutes' }, { 'Retry-After': '900' });
    }
    if (!adminOk(code)) {
      await store.throttleRecord('admin_fail', hash, now);
      await store.throttlePrune(now - 24 * 3600 * 1000);
      return json(403, { error: 'bad admin code' });
    }
    return null;
  }
  async function throttle(req, kind, limit, windowMs, message) {
    const now = Date.now(), hash = ipHash(req);
    if (await store.throttleCount(kind, hash, now - windowMs) >= limit) {
      return json(429, { error: message }, { 'Retry-After': String(Math.ceil(windowMs / 1000)) });
    }
    await store.throttleRecord(kind, hash, now);
    await store.throttlePrune(now - 24 * 3600 * 1000);
    return null;
  }
  async function readJson(req) {
    const text = await req.text();
    if (text.length > MAX_BODY) return { error: json(413, { error: 'request body too large — photos are resized in the browser before upload; max photo size after resize is 1.5 MB' }) };
    if (!text) return { body: {} };
    try { return { body: JSON.parse(text) }; }
    catch { return { error: json(400, { error: 'body must be JSON' }) }; }
  }
  const audit = (action, targetType, targetId, detail) =>
    store.insertAudit({ actor_role: 'master', action, target_type: targetType, target_id: targetId, detail: clean(detail, 500) });

  return async function handler(req) {
    try {
      const url = new URL(req.url);
      const p = url.pathname, method = req.method;

      if (p === '/health' && method === 'GET') {
        return json(200, { ok: true, service: 'hostel-mess-index', admin_configured: adminConfigured });
      }
      if (p === '/api/meta' && method === 'GET') {
        return json(200, { cities: CITIES, areas: AREAS, types: TYPES, rooms: ROOMS,
          facilities: FACILITIES, amenities: AMENITIES, photo_kinds: PHOTO_KINDS,
          photo_max_bytes: PHOTO_MAX_BYTES, max_photos_per_listing: MAX_PHOTOS_PER_LISTING,
          notice: 'VERIFIED = master-confirmed with a source and date. LISTED = manager-submitted, unverified. EXAMPLE/SAMPLE rows are demo only and excluded from search and counts. No booking or payment happens here.' });
      }
      if (p === '/api/reference' && method === 'GET') {
        return json(200, { rows: await store.listReference() });
      }
      if (p === '/api/listings' && method === 'GET') {
        const q = clean(url.searchParams.get('q') || '', 80).toLowerCase();
        const city = url.searchParams.get('city') || '', area = url.searchParams.get('area') || '';
        const type = url.searchParams.get('type') || '', room = url.searchParams.get('room') || '';
        const mess = url.searchParams.get('mess') || '';
        const maxRentRaw = url.searchParams.get('max_rent');
        const sort = url.searchParams.get('sort') === 'desc' ? 'desc' : 'asc';
        const showExamples = url.searchParams.get('show_examples') === '1';
        if ((city && !CITIES.includes(city)) || (type && !TYPES.includes(type)) ||
            (room && !ROOMS.includes(room)) || (mess && !['included', 'separate'].includes(mess))) {
          return json(400, { error: 'unknown filter value' });
        }
        let maxRent = null;
        if (maxRentRaw !== null && maxRentRaw !== '') {
          maxRent = Number(maxRentRaw);
          if (!Number.isFinite(maxRent) || maxRent < 0) return json(400, { error: 'invalid max_rent' });
        }
        let rows = await store.listPublicListings({ city, area, type, room, mess, showExamples });
        let pubs = rows.map((r) => publicListing(r));
        if (q) pubs = pubs.filter((l) => [l.name, l.area, l.city, l.near_university]
          .join(' ').toLowerCase().includes(q));
        if (maxRent !== null) pubs = pubs.filter((l) => l.monthly_rent_equivalent <= maxRent);
        pubs.sort((a, b) => sort === 'desc'
          ? b.monthly_rent_equivalent - a.monthly_rent_equivalent
          : a.monthly_rent_equivalent - b.monthly_rent_equivalent);
        const counted = pubs.filter((l) => l.status !== 'EXAMPLE');
        return json(200, { listings: pubs, counts: {
          verified: counted.filter((l) => l.status === 'VERIFIED').length,
          listed: counted.filter((l) => l.status === 'LISTED').length,
          total: counted.length } });
      }
      const detail = p.match(/^\/api\/listings\/(\d+)$/);
      if (detail && method === 'GET') {
        const row = await store.getListing(Number(detail[1]));
        if (!row || Number(row.hidden) === 1 || !['VERIFIED', 'LISTED', 'EXAMPLE'].includes(row.status)) {
          return json(404, { error: 'not found' });
        }
        const photos = (await store.listPhotos(row.id, 'approved')).map((ph) => ({
          id: Number(ph.id), kind: ph.kind, caption: ph.caption || '',
          url: '/api/photos/file/' + ph.id }));
        const history = await store.listPriceHistory(row.id);
        return json(200, { listing: publicListing(row), photos, history });
      }
      if (p === '/api/compare' && method === 'GET') {
        const ids = [...new Set((url.searchParams.get('ids') || '').split(',')
          .map((s) => Number(s)).filter((n) => Number.isInteger(n) && n > 0))];
        if (ids.length < 2 || ids.length > 3) return json(400, { error: 'compare needs 2 or 3 different ids' });
        const showExamples = url.searchParams.get('show_examples') === '1';
        const rows = [];
        for (const id of ids) {
          const r = await store.getListing(id);
          if (r && Number(r.hidden) === 0 && ['VERIFIED', 'LISTED'].includes(r.status)) rows.push(r);
          else if (r && showExamples && r.status === 'EXAMPLE' && Number(r.hidden) === 0) rows.push(r);
        }
        return json(200, { listings: rows.map((r) => publicListing(r)) });
      }
      if (p === '/api/calc' && method === 'GET') {
        const id = toInt(url.searchParams.get('listing_id') || '');
        const row = id ? await store.getListing(id) : null;
        if (!row || Number(row.hidden) === 1 || !['VERIFIED', 'LISTED', 'EXAMPLE'].includes(row.status)) {
          return json(404, { error: 'not found' });
        }
        const extras = Number(url.searchParams.get('extras') || 0);
        if (!Number.isFinite(extras) || extras < 0 || extras >= MAX_RENT) return json(400, { error: 'invalid extras' });
        const pub = publicListing(row);
        return json(200, { listing_id: pub.id, rent: pub.monthly_rent_equivalent,
          rent_basis: pub.price_basis === 'semester' ? 'semester price / 6 (estimate)' : 'per month',
          mess: pub.mess_included ? 0 : pub.mess_pkr, extras,
          total: pub.monthly_rent_equivalent + (pub.mess_included ? 0 : pub.mess_pkr) + extras });
      }

      // Manager submit: listing goes PENDING, invisible until master approves.
      if (p === '/api/submit' && method === 'POST') {
        const { body, error } = await readJson(req);
        if (error) return error;
        const { value, errors } = validateSubmission(body);
        if (errors) return json(400, { error: errors.join('; ') });
        const stop = await throttle(req, 'submit', SUBMIT_LIMIT_PER_HOUR, 3600 * 1000,
          'too many submissions from this connection — please try again in an hour');
        if (stop) return stop;
        const id = await store.insertListing(value);
        return json(201, { ok: true, id, status: 'PENDING',
          note: 'Your listing is PENDING. It becomes public only after master approval, as LISTED (unverified). You can now add photos with this listing id; photos also wait for master approval.' });
      }

      // Photo upload: browser-resized base64 JSON. Pending until master approves.
      if (p === '/api/photos' && method === 'POST') {
        const { body, error } = await readJson(req);
        if (error) return error;
        const listingId = toInt(body.listing_id);
        const kind = clean(body.kind, 20);
        const caption = clean(body.caption, 200);
        if (!listingId || listingId <= 0) return json(400, { error: 'listing_id required' });
        if (!PHOTO_KINDS.includes(kind)) return json(400, { error: 'kind must be hostel, location, room or mess' });
        const listing = await store.getListing(listingId);
        if (!listing || Number(listing.hidden) === 1 || !['PENDING', 'LISTED', 'VERIFIED'].includes(listing.status)) {
          return json(404, { error: 'listing not found or not accepting photos' });
        }
        if (typeof body.data_base64 !== 'string' || !body.data_base64) {
          return json(400, { error: 'data_base64 required (browser resizes the photo before upload)' });
        }
        let buf;
        try { buf = Buffer.from(body.data_base64, 'base64'); } catch { buf = Buffer.alloc(0); }
        if (!buf.length) return json(400, { error: 'photo data is empty or not valid base64' });
        if (buf.length > PHOTO_MAX_BYTES) {
          return json(413, { error: 'photo too large after resize — max 1.5 MB. The browser resizer should prevent this; try a smaller photo.' });
        }
        const detected = detectImage(buf);
        if (!detected) return json(400, { error: 'only JPG, PNG or WebP photos are accepted (checked by file content, not name)' });
        const declared = clean(body.content_type, 60).toLowerCase();
        if (declared && declared !== PHOTO_MIME[detected]) {
          return json(400, { error: 'declared type does not match photo content' });
        }
        const existing = await store.countPhotos(listingId);
        if (existing >= MAX_PHOTOS_PER_LISTING) {
          return json(400, { error: 'this listing already has the maximum of ' + MAX_PHOTOS_PER_LISTING + ' photos' });
        }
        const stop = await throttle(req, 'photo', PHOTO_LIMIT_PER_HOUR, 3600 * 1000,
          'too many photo uploads from this connection — please try again in an hour');
        if (stop) return stop;
        const key = 'photos/' + listingId + '/' + crypto.randomUUID() + '.' + PHOTO_EXT[detected];
        await store.putPhotoBlob(key, buf, PHOTO_MIME[detected]);
        const id = await store.insertPhoto({ listing_id: listingId, kind, caption,
          blob_key: key, content_type: PHOTO_MIME[detected], byte_size: buf.length });
        return json(201, { ok: true, id, status: 'pending',
          note: 'Photo received and PENDING. It is not public until the master approves it.' });
      }
      const fileMatch = p.match(/^\/api\/photos\/file\/(\d+)$/);
      if (fileMatch && method === 'GET') {
        const photo = await store.getPhoto(Number(fileMatch[1]));
        if (!photo) return json(404, { error: 'not found' });
        if (photo.status !== 'approved') {
          // Pending/rejected photos: master only (preview in admin queue).
          const stop = await adminGate(req, codeFrom(req, null));
          if (stop) return stop;
        } else {
          const listing = await store.getListing(photo.listing_id);
          if (!listing || Number(listing.hidden) === 1 || !['VERIFIED', 'LISTED', 'EXAMPLE'].includes(listing.status)) {
            return json(404, { error: 'not found' });
          }
        }
        const data = await store.getPhotoBlob(photo.blob_key);
        if (!data) return json(404, { error: 'photo data missing' });
        return new Response(data, { status: 200, headers: {
          'Content-Type': photo.content_type, ...SECURITY_HEADERS,
          'Cache-Control': photo.status === 'approved' ? 'public, max-age=86400' : 'no-store',
          'Content-Disposition': 'inline; filename="photo-' + photo.id + '"',
        } });
      }

      // ---- Master / admin (fail-closed, throttled, timing-safe) ----
      if (p.startsWith('/api/admin/')) {
        if (url.searchParams.has('code')) {
          return json(403, { error: 'admin code must not be passed in the URL query string — use the Authorization header' });
        }
        let body = {};
        if (method === 'POST') {
          const parsed = await readJson(req);
          if (parsed.error) return parsed.error;
          body = parsed.body;
        }
        const stop = await adminGate(req, codeFrom(req, body));
        if (stop) return stop;

        if (p === '/api/admin/queue' && method === 'GET') {
          const pendingListings = (await store.listListingsByStatus('PENDING'))
            .map((r) => ({ ...publicListing(r), status: r.status,
              manager_name: r.manager_name || '', contact_gmail: r.contact_gmail || '' }));
          const pendingPhotos = (await store.listPendingPhotos()).map((ph) => ({
            id: Number(ph.id), listing_id: Number(ph.listing_id), kind: ph.kind,
            caption: ph.caption || '', byte_size: Number(ph.byte_size),
            listing_name: ph.listing_name || '', url: '/api/photos/file/' + ph.id }));
          return json(200, { pending_listings: pendingListings, pending_photos: pendingPhotos });
        }
        if (p === '/api/admin/listings' && method === 'GET') {
          const rows = await store.listAllListings();
          return json(200, { listings: rows.map((r) => ({ ...publicListing(r), status: r.status, hidden: Number(r.hidden) === 1 })) });
        }
        if (p === '/api/admin/audit' && method === 'GET') {
          return json(200, { rows: await store.listAudit(100) });
        }
        if (p === '/api/admin/listings/decide' && method === 'POST') {
          const id = toInt(body.id);
          if (!id) return json(400, { error: 'id required' });
          if (!['approve', 'reject'].includes(body.decision)) return json(400, { error: 'decision must be approve or reject' });
          const row = await store.getListing(id);
          if (!row) return json(404, { error: 'not found' });
          if (row.status !== 'PENDING') return json(409, { error: 'listing is not pending (status: ' + row.status + ')' });
          const next = body.decision === 'approve' ? 'LISTED' : 'REJECTED';
          await store.setListingStatus(id, next);
          await audit('listing.' + body.decision + 'd', 'listing', id, clean(body.reason, 500));
          return json(200, { ok: true, status: next });
        }
        if (p === '/api/admin/verify' && method === 'POST') {
          const id = toInt(body.id);
          const note = clean(body.source_note, 500);
          if (!id) return json(400, { error: 'id required' });
          if (!note) return json(400, { error: 'source note required — nothing is verified without a source' });
          const row = await store.getListing(id);
          if (!row) return json(404, { error: 'not found' });
          if (!['LISTED', 'VERIFIED'].includes(row.status)) return json(409, { error: 'only a LISTED listing can be verified' });
          const today = new Date().toISOString().slice(0, 10);
          await store.verifyListing(id, note, today);
          await audit('listing.verified', 'listing', id, note);
          return json(200, { ok: true, status: 'VERIFIED', last_verified: today });
        }
        if (p === '/api/admin/hide' && method === 'POST') {
          const id = toInt(body.id);
          if (!id) return json(400, { error: 'id required' });
          const row = await store.getListing(id);
          if (!row) return json(404, { error: 'not found' });
          await store.setListingHidden(id, body.hidden === false ? 0 : 1);
          await audit(body.hidden === false ? 'listing.unhidden' : 'listing.hidden', 'listing', id, '');
          return json(200, { ok: true });
        }
        if (p === '/api/admin/edit' && method === 'POST') {
          const id = toInt(body.id);
          if (!id) return json(400, { error: 'id required' });
          const row = await store.getListing(id);
          if (!row) return json(404, { error: 'not found' });
          let newRent = null, newMess = null;
          if (body.rent_pkr !== undefined) {
            newRent = toInt(body.rent_pkr);
            if (newRent === null || newRent <= 0 || newRent >= MAX_RENT) return json(400, { error: 'invalid rent' });
          }
          if (body.mess_pkr !== undefined) {
            newMess = toInt(body.mess_pkr);
            if (newMess === null || newMess < 0 || newMess >= MAX_RENT) return json(400, { error: 'invalid mess price' });
          }
          const today = new Date().toISOString().slice(0, 10);
          if (newRent !== null && newRent !== Number(row.rent_pkr)) {
            await store.insertPriceHistory(id, 'rent_pkr', Number(row.rent_pkr), newRent, today);
            await store.updateListingPrice(id, 'rent_pkr', newRent);
          }
          if (newMess !== null && newMess !== Number(row.mess_pkr)) {
            await store.insertPriceHistory(id, 'mess_pkr', Number(row.mess_pkr), newMess, today);
            await store.updateListingPrice(id, 'mess_pkr', newMess);
          }
          await audit('listing.updated', 'listing', id, '');
          return json(200, { ok: true });
        }
        const photoDecide = p.match(/^\/api\/admin\/photos\/(\d+)\/(approve|reject)$/);
        if (photoDecide && method === 'POST') {
          const photo = await store.getPhoto(Number(photoDecide[1]));
          if (!photo) return json(404, { error: 'not found' });
          if (photo.status !== 'pending') return json(409, { error: 'photo is not pending' });
          const next = photoDecide[2] === 'approve' ? 'approved' : 'rejected';
          await store.setPhotoStatus(photo.id, next, clean(body.reason, 500));
          await audit('photo.' + next, 'photo', Number(photo.id), clean(body.reason, 500));
          return json(200, { ok: true, status: next });
        }
        return json(404, { error: 'not found' });
      }
      return json(404, { error: 'not found' });
    } catch (e) {
      console.error(e);
      return json(500, { error: 'server error' });
    }
  };
}
