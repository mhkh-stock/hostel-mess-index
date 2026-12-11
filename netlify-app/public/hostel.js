'use strict';
const id = new URLSearchParams(location.search).get('id');
(async () => {
  const out = document.getElementById('out');
  if (!id) { out.innerHTML = '<p class="msg msg-err">No hostel selected. <a href="/">Browse hostels</a></p>'; return; }
  const { status, data } = await api('/api/listings/' + encodeURIComponent(id));
  if (status !== 200) { out.innerHTML = '<p class="msg msg-err">' + esc(data.error || 'Not found.') + ' <a href="/">Browse hostels</a></p>'; return; }
  const l = data.listing;
  document.title = l.name + ' — Hostel + Mess Index';
  const fee = (label, v) => v === null || v === undefined ? '' : '<tr><th>' + label + '</th><td>' + pkr(v) + '</td></tr>';
  const amenities = Object.entries(l.amenities || {})
    .map(([k, v]) => '<tr><th>' + esc(k.replace(/_/g, ' ')) + '</th><td>' + esc(v.replace(/_/g, ' ')) + '</td></tr>').join('');
  out.innerHTML =
    '<section class="hero">' + badge(l.status) +
    (l.sample_label ? '<p class="warn">' + esc(l.sample_label) + '</p>' : '') +
    '<h1>' + esc(l.name) + '</h1>' +
    '<p class="sub">' + esc(l.area) + ', ' + esc(l.city) + (l.near_university ? ' · near ' + esc(l.near_university) : '') + '</p>' +
    (l.verified_stale_warning ? '<p class="warn">' + esc(l.verified_stale_warning) + '</p>' : '') +
    '</section>' +
    (data.photos.length ? '<section class="card"><h2>Photos (master-approved)</h2><div class="photos">' +
      data.photos.map((ph) => '<figure><img src="' + esc(ph.url) + '" alt="' + esc(ph.caption || ph.kind + ' photo') +
        '" loading="lazy"><figcaption class="note">' + esc(ph.kind) + (ph.caption ? ' — ' + esc(ph.caption) : '') +
        '</figcaption></figure>').join('') + '</div></section>'
      : '<section class="card"><p class="note">No approved photos yet. Manager photos appear only after master approval.</p></section>') +
    '<section class="card"><h2>Price &amp; mess</h2><table>' +
    '<tr><th>Rent</th><td>' + pkr(l.rent_pkr) + ' / ' + (l.price_basis === 'semester' ? 'semester (≈ ' + pkr(l.monthly_rent_equivalent) + '/month)' : 'month') + '</td></tr>' +
    '<tr><th>Mess</th><td>' + (l.mess_included ? 'Included' + (l.meals_per_day ? ' · ' + l.meals_per_day + ' meals/day' : '')
      : (l.mess_pkr ? pkr(l.mess_pkr) + '/month separate' : 'Not included / not stated')) + '</td></tr>' +
    (l.mess_menu ? '<tr><th>Mess menu</th><td>' + esc(l.mess_menu) + '</td></tr>' : '') +
    '<tr><th>Estimated monthly total</th><td><b>' + pkr(l.monthly_total_estimate) + '</b></td></tr>' +
    fee('Security deposit', l.fees.security_deposit_pkr) + fee('Advance', l.fees.advance_pkr) +
    fee('Admission fee', l.fees.admission_fee_pkr) +
    '<tr><th>Type / room</th><td>' + esc(l.type) + ' / ' + esc(l.room) + '</td></tr>' +
    (l.seats_total !== null ? '<tr><th>Seats</th><td>' + esc(l.seats_available ?? '—') + ' available of ' + esc(l.seats_total) + ' (manager claim)</td></tr>' : '') +
    '</table></section>' +
    '<section class="card"><h2>Details</h2><table>' +
    (l.facilities.length ? '<tr><th>Facilities</th><td>' + l.facilities.map(esc).join(', ') + '</td></tr>' : '') +
    amenities +
    (l.address ? '<tr><th>Address</th><td>' + esc(l.address) + '</td></tr>' : '') +
    (l.distance_text ? '<tr><th>Distance</th><td>' + esc(l.distance_text) + '</td></tr>' : '') +
    (l.rules ? '<tr><th>Rules</th><td>' + esc(l.rules) + '</td></tr>' : '') +
    (l.contact_phone ? '<tr><th>Contact</th><td><a href="tel:' + esc(l.contact_phone) + '">' + esc(l.contact_phone) + '</a>' +
      (l.whatsapp ? ' · WhatsApp ' + esc(l.whatsapp) : '') + '</td></tr>' : '') +
    (l.maps_url ? '<tr><th>Map</th><td><a href="' + esc(l.maps_url) + '" rel="noopener noreferrer" target="_blank">Open in Google Maps</a></td></tr>' : '') +
    '<tr><th>Source</th><td>' + esc(l.source) + '</td></tr>' +
    (l.status === 'VERIFIED' ? '<tr><th>Last verified</th><td>' + esc(l.last_verified) +
      (l.verified_age_days !== null ? ' (' + l.verified_age_days + ' days ago)' : '') + '</td></tr>' : '') +
    '</table></section>' +
    (data.history.length ? '<section class="card"><h2>Price history</h2><table><tr><th>Date</th><th>Field</th><th>Change</th></tr>' +
      data.history.map((h) => '<tr><td>' + esc(h.changed_date) + '</td><td>' + esc(h.field) + '</td><td>' +
        pkr(h.old_value) + ' → ' + pkr(h.new_value) + '</td></tr>').join('') + '</table></section>' : '');
})();
