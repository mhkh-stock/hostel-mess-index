// Postgres store (Netlify Database) + photo blob adapter.
// Every query parameterised. `query(text, params)` -> { rows }.
// `blobs` = { put(key, buffer, mime), get(key) -> ArrayBuffer|null }.
export function createPgStore(query, blobs) {
  return {
    async listReference() {
      const { rows } = await query('SELECT * FROM reference_ranges ORDER BY id');
      return rows;
    },
    async listPublicListings({ city, area, type, room, mess, showExamples }) {
      const conds = ['hidden = 0', showExamples
        ? "status IN ('VERIFIED','LISTED','EXAMPLE')"
        : "status IN ('VERIFIED','LISTED')"];
      const params = [];
      for (const [val, col] of [[city, 'city'], [area, 'area'], [type, 'type'], [room, 'room']]) {
        if (val) { params.push(val); conds.push(col + ' = $' + params.length); }
      }
      if (mess === 'included') conds.push('mess_included = 1');
      if (mess === 'separate') conds.push('mess_included = 0');
      const { rows } = await query(
        `SELECT * FROM listings WHERE ${conds.join(' AND ')} ORDER BY id`, params);
      return rows;
    },
    async getListing(id) {
      const { rows } = await query('SELECT * FROM listings WHERE id = $1', [id]);
      return rows.length ? rows[0] : null;
    },
    async insertListing(v) {
      const cols = ['name','city','area','near_university','type','room','rent_pkr','price_basis',
        'mess_included','mess_pkr','meals_per_day','facilities','amenities','source','status',
        'contact_phone','whatsapp','contact_gmail','manager_name','address','maps_url',
        'distance_text','rules','mess_menu','security_deposit_pkr','advance_pkr',
        'admission_fee_pkr','seats_total','seats_available'];
      const placeholders = cols.map((_, i) => '$' + (i + 1)).join(',');
      const { rows } = await query(
        `INSERT INTO listings (${cols.join(',')}) VALUES (${placeholders}) RETURNING id`,
        cols.map((c) => v[c] ?? null));
      return Number(rows[0].id);
    },
    async listListingsByStatus(status) {
      const { rows } = await query('SELECT * FROM listings WHERE status = $1 ORDER BY id', [status]);
      return rows;
    },
    async listAllListings() {
      const { rows } = await query('SELECT * FROM listings ORDER BY id');
      return rows;
    },
    async setListingStatus(id, status) {
      await query('UPDATE listings SET status = $1 WHERE id = $2', [status, id]);
    },
    async verifyListing(id, source, date) {
      await query("UPDATE listings SET status = 'VERIFIED', source = $1, last_verified = $2 WHERE id = $3",
        [source, date, id]);
    },
    async setListingHidden(id, hidden) {
      await query('UPDATE listings SET hidden = $1 WHERE id = $2', [hidden, id]);
    },
    async updateListingPrice(id, field, value) {
      // field is an internal constant from core ('rent_pkr' | 'mess_pkr').
      if (!['rent_pkr', 'mess_pkr'].includes(field)) throw new Error('bad field');
      await query(`UPDATE listings SET ${field} = $1 WHERE id = $2`, [value, id]);
    },
    async insertPriceHistory(listingId, field, oldValue, newValue, date) {
      await query(
        'INSERT INTO price_history (listing_id, field, old_value, new_value, changed_date) VALUES ($1,$2,$3,$4,$5)',
        [listingId, field, oldValue, newValue, date]);
    },
    async listPriceHistory(listingId) {
      const { rows } = await query(
        'SELECT * FROM price_history WHERE listing_id = $1 ORDER BY id DESC', [listingId]);
      return rows.map((r) => ({ ...r, old_value: Number(r.old_value), new_value: Number(r.new_value) }));
    },
    async countPhotos(listingId) {
      const { rows } = await query(
        "SELECT COUNT(*)::int AS c FROM photos WHERE listing_id = $1 AND status IN ('pending','approved')",
        [listingId]);
      return rows[0].c;
    },
    async insertPhoto(ph) {
      const { rows } = await query(
        `INSERT INTO photos (listing_id, kind, caption, blob_key, content_type, byte_size, status)
         VALUES ($1,$2,$3,$4,$5,$6,'pending') RETURNING id`,
        [ph.listing_id, ph.kind, ph.caption, ph.blob_key, ph.content_type, ph.byte_size]);
      return Number(rows[0].id);
    },
    async getPhoto(id) {
      const { rows } = await query('SELECT * FROM photos WHERE id = $1', [id]);
      return rows.length ? rows[0] : null;
    },
    async listPhotos(listingId, status) {
      const { rows } = await query(
        'SELECT * FROM photos WHERE listing_id = $1 AND status = $2 ORDER BY id', [listingId, status]);
      return rows;
    },
    async listPendingPhotos() {
      const { rows } = await query(
        `SELECT p.*, l.name AS listing_name FROM photos p
         JOIN listings l ON l.id = p.listing_id
         WHERE p.status = 'pending' ORDER BY p.id`);
      return rows;
    },
    async setPhotoStatus(id, status, reason) {
      await query('UPDATE photos SET status = $1, decide_reason = $2, decided_at = NOW() WHERE id = $3',
        [status, reason || '', id]);
    },
    async putPhotoBlob(key, buffer, mime) { await blobs.put(key, buffer, mime); },
    async getPhotoBlob(key) { return blobs.get(key); },
    async insertAudit(a) {
      await query(
        'INSERT INTO audit (actor_role, action, target_type, target_id, detail) VALUES ($1,$2,$3,$4,$5)',
        [a.actor_role, a.action, a.target_type, a.target_id, a.detail]);
    },
    async listAudit(limit) {
      const { rows } = await query('SELECT * FROM audit ORDER BY id DESC LIMIT $1', [limit]);
      return rows.map((r) => ({ ...r,
        created_at: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at) }));
    },
    async throttleCount(kind, hash, sinceMs) {
      const { rows } = await query(
        'SELECT COUNT(*)::int AS c FROM throttle_events WHERE kind = $1 AND ip_hash = $2 AND created_at > $3',
        [kind, hash, sinceMs]);
      return rows[0].c;
    },
    async throttleGlobalCount(kind, sinceMs) {
      const { rows } = await query(
        'SELECT COUNT(*)::int AS c FROM throttle_events WHERE kind = $1 AND created_at > $2',
        [kind, sinceMs]);
      return rows[0].c;
    },
    async throttleRecord(kind, hash, nowMs) {
      await query('INSERT INTO throttle_events(kind, ip_hash, created_at) VALUES($1,$2,$3)',
        [kind, hash, nowMs]);
    },
    async throttlePrune(beforeMs) {
      await query('DELETE FROM throttle_events WHERE created_at <= $1', [beforeMs]);
    },
  };
}
