-- Hostel + Mess Index — initial schema + honest seed.
-- VERIFIED = master-confirmed with source+date. LISTED = published claim,
-- unverified. EXAMPLE = demo only, excluded from search/counts.
-- PENDING/REJECTED manager submissions are never public.
CREATE TABLE listings (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL, city TEXT NOT NULL, area TEXT NOT NULL,
  near_university TEXT NOT NULL DEFAULT '', type TEXT NOT NULL,
  room TEXT NOT NULL, rent_pkr INTEGER NOT NULL,
  price_basis TEXT NOT NULL DEFAULT 'month',
  mess_included INTEGER NOT NULL DEFAULT 0, mess_pkr INTEGER NOT NULL DEFAULT 0,
  meals_per_day INTEGER NOT NULL DEFAULT 0,
  facilities TEXT NOT NULL DEFAULT '[]', amenities TEXT NOT NULL DEFAULT '{}',
  source TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('VERIFIED','LISTED','EXAMPLE','PENDING','REJECTED')),
  last_verified TEXT NOT NULL DEFAULT '', hidden INTEGER NOT NULL DEFAULT 0,
  contact_phone TEXT NOT NULL DEFAULT '', whatsapp TEXT NOT NULL DEFAULT '',
  contact_gmail TEXT NOT NULL DEFAULT '', manager_name TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', maps_url TEXT NOT NULL DEFAULT '',
  distance_text TEXT NOT NULL DEFAULT '', rules TEXT NOT NULL DEFAULT '',
  mess_menu TEXT NOT NULL DEFAULT '',
  security_deposit_pkr INTEGER, advance_pkr INTEGER, admission_fee_pkr INTEGER,
  seats_total INTEGER, seats_available INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE price_history (
  id SERIAL PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id),
  field TEXT NOT NULL, old_value INTEGER NOT NULL, new_value INTEGER NOT NULL,
  changed_date TEXT NOT NULL
);
CREATE TABLE reference_ranges (
  id SERIAL PRIMARY KEY, scope TEXT NOT NULL, figure TEXT NOT NULL,
  source TEXT NOT NULL, date_label TEXT NOT NULL, note TEXT NOT NULL DEFAULT ''
);
CREATE TABLE photos (
  id SERIAL PRIMARY KEY,
  listing_id INTEGER NOT NULL REFERENCES listings(id),
  kind TEXT NOT NULL CHECK (kind IN ('hostel','location','room','mess')),
  caption TEXT NOT NULL DEFAULT '', blob_key TEXT NOT NULL,
  content_type TEXT NOT NULL, byte_size INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decide_reason TEXT NOT NULL DEFAULT '', decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE audit (
  id SERIAL PRIMARY KEY, actor_role TEXT NOT NULL DEFAULT '',
  action TEXT NOT NULL, target_type TEXT NOT NULL DEFAULT '',
  target_id INTEGER, detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE throttle_events (
  id SERIAL PRIMARY KEY, kind TEXT NOT NULL, ip_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL
);
CREATE INDEX idx_throttle ON throttle_events(kind, ip_hash, created_at);
CREATE INDEX idx_listings_public ON listings(status, hidden, city);
CREATE INDEX idx_photos_listing ON photos(listing_id, status);

INSERT INTO listings (name, city, area, near_university, type, room, rent_pkr, price_basis, mess_included, mess_pkr, meals_per_day, facilities, source, status, last_verified) VALUES
('UET Lahore Hostel — Dormitory (subsidized)','Lahore','UET Campus Area','UET Lahore','boys','dorm',11644,'semester',0,0,0,'[]','Official UET Lahore fee breakup, Fall 2026','VERIFIED','2026-11-04'),
('UET Lahore Hostel — Cubicle (subsidized)','Lahore','UET Campus Area','UET Lahore','boys','single',15846,'semester',0,0,0,'[]','Official UET Lahore fee breakup, Fall 2026','VERIFIED','2026-11-04'),
('Lahore Hostel (Wapda Town)','Lahore','Wapda Town','PU / UCP area','boys','double',20000,'month',1,0,3,'["WiFi","security"]','lahorehostel.com — rent with mess Rs 20,000/month','LISTED',''),
('Professional Lahore Hostels (Model Town)','Lahore','Model Town','','boys','single',12000,'month',0,0,0,'["WiFi","security"]','professionallahorehostels.com — from Rs 12,000/month','LISTED',''),
('Al Rahman Girls Hostel (Hostel City)','Islamabad','Hostel City / Park Road','','girls','double',20500,'month',1,0,3,'["WiFi","laundry","security"]','alrahmanhostels.com — from Rs 20,500/month all-inclusive','LISTED',''),
('Boys Hostel near Bahria Orchard','Lahore','Raiwind Road','UOL / PU area','boys','triple',9990,'month',0,0,0,'["WiFi","security"]','lahorehostel.pk — shared rooms from Rs 9,990/month','LISTED',''),
('Example Boys Hostel','Peshawar','University Road','University of Peshawar','boys','double',15000,'month',0,8000,3,'["WiFi","laundry","security"]','EXAMPLE — demo listing, not a real hostel','EXAMPLE',''),
('Example Girls Hostel','Lahore','Johar Town','UCP','girls','triple',13000,'month',1,0,3,'["WiFi","security"]','EXAMPLE — demo listing, not a real hostel','EXAMPLE',''),
('Example Family Hostel','Islamabad','H-8','NUST','family','single',28000,'month',0,9000,2,'["WiFi","generator"]','EXAMPLE — demo listing, not a real hostel','EXAMPLE','');

INSERT INTO reference_ranges (scope, figure, source, date_label, note) VALUES
('Lahore private hostels — budget range','PKR 10,000–15,000/month (basic shared rooms)','lahorehostel.pk guide','Jan 2026','Market range, not one hostel''s rent.'),
('Lahore private hostels — mid-range','PKR 16,000–25,000/month (food, WiFi, security)','lahorehostel.pk guide','Jan 2026','Market range, not one hostel''s rent.'),
('Lahore private hostels — luxury','PKR 26,000–45,000/month (private furnished, AC)','lahorehostel.pk guide','Jan 2026','Market range, not one hostel''s rent.'),
('Islamabad hostels — sharing (3–4 persons)','PKR 13,000–18,000/month','houstel.pk 2025 guide','2025','Market range, not one hostel''s rent.'),
('Islamabad hostels — twin sharing','PKR 20,000–28,000/month','houstel.pk 2025 guide','2025','Market range, not one hostel''s rent.'),
('Islamabad hostels — single room','PKR 30,000–45,000/month','houstel.pk 2025 guide','2025','Market range, not one hostel''s rent.'),
('Islamabad hostels — executive / luxury single','PKR 55,000–80,000/month','houstel.pk 2025 guide','2025','Market range, not one hostel''s rent.'),
('Islamabad girls hostels — single','PKR 18,000–22,000/month (some branches 21,000–30,000)','xmarla.com Islamabad girls-hostel guide','2026','Market range, not one hostel''s rent.'),
('Islamabad girls hostels — double','PKR 14,000–18,000/month (some branches 17,000–22,000)','xmarla.com Islamabad girls-hostel guide','2026','Market range, not one hostel''s rent.'),
('Islamabad girls hostels — triple','PKR 12,000–15,000/month (some branches 14,000–17,000)','xmarla.com Islamabad girls-hostel guide','2026','Market range, not one hostel''s rent.'),
('UET Lahore hostel — dormitory (subsidized)','Rs 11,644 per semester','Official UET Lahore fee breakup','Fall 2026','Per semester, not per month. Non-subsidized dormitory: Rs 14,512/semester.'),
('UET Lahore hostel — cubicle (subsidized)','Rs 15,846 per semester','Official UET Lahore fee breakup','Fall 2026','Per semester, not per month. Non-subsidized cubicle: Rs 21,582/semester.'),
('UET Taxila hostel — first semester','About Rs 36,000–40,000 (first semester)','UET Taxila admissions portal','2025-26','First-semester figure, not a monthly rent.'),
('UET Peshawar MS Research Hostel','Rs 30,000 per year per head (two-seater)','User-reported listing (worldorgs)','undated','Weaker evidence — a user report, not an official fee page.'),
('UET Peshawar hostel mess','Runs on a no-profit no-loss basis','UET Peshawar Students Handbook','2025','Mess policy, not a price.'),
('Lahore private hostels — top areas','Gulberg, Johar Town, Garden Town, Barkat Market are top areas','lahorehostel.pk guide','Jan 2026','Area note, not a price.');
