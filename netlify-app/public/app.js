'use strict';
const $ = (id) => document.getElementById(id);
let META = null, verifiedOnly = false;
const compareIds = new Set();

function listingCard(l) {
  const basis = l.price_basis === 'semester'
    ? pkr(l.rent_pkr) + ' / semester (≈ ' + pkr(l.monthly_rent_equivalent) + '/month)'
    : pkr(l.rent_pkr) + ' / month';
  const mess = l.mess_included ? 'Mess included' + (l.meals_per_day ? ' · ' + l.meals_per_day + ' meals/day' : '')
    : (l.mess_pkr ? 'Mess separate: ' + pkr(l.mess_pkr) + '/month' : 'Mess not included / not stated');
  return '<article class="card listing">' + badge(l.status) +
    (l.sample_label ? '<p class="warn">' + esc(l.sample_label) + '</p>' : '') +
    '<h3><a href="/hostel.html?id=' + l.id + '">' + esc(l.name) + '</a></h3>' +
    '<p class="note">' + esc(l.area) + ', ' + esc(l.city) +
      (l.near_university ? ' · near ' + esc(l.near_university) : '') + '</p>' +
    '<p class="price">' + esc(basis) + '</p>' +
    '<p>' + esc(l.type) + ' · ' + esc(l.room) + ' room<br>' + esc(mess) +
      '<br>Estimated monthly total: <b>' + pkr(l.monthly_total_estimate) + '</b></p>' +
    (l.facilities && l.facilities.length ? '<p class="note">' + l.facilities.map(esc).join(' · ') + '</p>' : '') +
    (l.status === 'VERIFIED'
      ? '<p class="note">Verified ' + esc(l.last_verified) + (l.verified_age_days !== null ? ' (' + l.verified_age_days + ' days ago)' : '') + ' — ' + esc(l.source) + '</p>'
      : '<p class="note">Source: ' + esc(l.source) + '</p>') +
    (l.verified_stale_warning ? '<p class="warn">' + esc(l.verified_stale_warning) + '</p>' : '') +
    '<label class="checks"><span><input type="checkbox" data-compare="' + l.id + '"' +
      (compareIds.has(l.id) ? ' checked' : '') + '> Compare</span></label></article>';
}

async function loadListings() {
  const q = new URLSearchParams();
  const set = (k, v) => { if (v) q.set(k, v); };
  set('q', $('fQ').value.trim()); set('city', $('fCity').value); set('area', $('fArea').value);
  set('type', $('fType').value); set('room', $('fRoom').value); set('mess', $('fMess').value);
  set('max_rent', $('fMax').value); set('sort', $('fSort').value); set('show_examples', $('fExamples').value);
  const { status, data } = await api('/api/listings?' + q.toString());
  if (status !== 200) {
    $('msg').innerHTML = '<p class="msg msg-err">' + esc(data.error || 'Could not load listings.') + '</p>';
    return;
  }
  $('msg').innerHTML = '';
  let listings = data.listings;
  if (verifiedOnly) listings = listings.filter((l) => l.status === 'VERIFIED');
  $('results').innerHTML = listings.map(listingCard).join('');
  $('emptyNote').hidden = listings.length > 0;
  $('counts').textContent = data.counts.total + ' real listings shown (' + data.counts.verified +
    ' verified, ' + data.counts.listed + ' listed/unverified). SAMPLE examples never counted.';
  $('calcListing').innerHTML = data.listings.filter((l) => !l.is_example)
    .map((l) => '<option value="' + l.id + '">' + esc(l.name) + '</option>').join('');
  document.querySelectorAll('[data-compare]').forEach((box) => {
    box.addEventListener('change', () => {
      const id = Number(box.dataset.compare);
      if (box.checked) { if (compareIds.size >= 3) { box.checked = false; return; } compareIds.add(id); }
      else compareIds.delete(id);
      loadCompare();
    });
  });
}

async function loadCompare() {
  if (compareIds.size < 2) {
    $('compareOut').innerHTML = '<p class="note">Tick “Compare” on 2 or 3 listings.</p>';
    return;
  }
  const { status, data } = await api('/api/compare?ids=' + [...compareIds].join(','));
  if (status !== 200) { $('compareOut').innerHTML = '<p class="msg msg-err">' + esc(data.error || 'Compare failed.') + '</p>'; return; }
  const rows = [['Status', (l) => l.status], ['Area', (l) => l.area + ', ' + l.city],
    ['Type / room', (l) => l.type + ' / ' + l.room],
    ['Monthly rent (equiv.)', (l) => pkr(l.monthly_rent_equivalent)],
    ['Mess', (l) => l.mess_included ? 'Included' : (l.mess_pkr ? pkr(l.mess_pkr) : 'Not stated')],
    ['Est. monthly total', (l) => pkr(l.monthly_total_estimate)],
    ['Facilities', (l) => (l.facilities || []).join(', ') || '—']];
  $('compareOut').innerHTML = '<table><tr><th></th>' +
    data.listings.map((l) => '<th>' + esc(l.name) + '</th>').join('') + '</tr>' +
    rows.map(([label, fn]) => '<tr><th>' + esc(label) + '</th>' +
      data.listings.map((l) => '<td>' + esc(fn(l)) + '</td>').join('') + '</tr>').join('') + '</table>';
}

async function loadReference() {
  const { status, data } = await api('/api/reference');
  if (status !== 200) { $('referenceOut').innerHTML = '<p class="note">Reference ranges unavailable.</p>'; return; }
  $('referenceOut').innerHTML = '<table><tr><th>Scope</th><th>Figure</th><th>Source</th><th>Date</th></tr>' +
    data.rows.map((r) => '<tr><td>' + esc(r.scope) + (r.note ? '<br><span class="note">' + esc(r.note) + '</span>' : '') +
      '</td><td>' + esc(r.figure) + '</td><td>' + esc(r.source) + '</td><td>' + esc(r.date_label) + '</td></tr>').join('') + '</table>';
}

function fillAreas() {
  const city = $('fCity').value;
  const areas = city ? (META.areas[city] || []) : Object.values(META.areas).flat();
  $('fArea').innerHTML = '<option value="">All areas</option>' +
    areas.map((a) => '<option>' + esc(a) + '</option>').join('');
}

async function init() {
  const { data } = await api('/api/meta');
  META = data;
  $('fCity').innerHTML = '<option value="">All cities</option>' +
    META.cities.map((c) => '<option>' + esc(c) + '</option>').join('');
  fillAreas();
  $('fCity').addEventListener('change', fillAreas);
  $('searchBtn').addEventListener('click', loadListings);
  $('fQ').addEventListener('keydown', (e) => { if (e.key === 'Enter') loadListings(); });
  $('quickChips').addEventListener('click', (e) => {
    const q = e.target.dataset && e.target.dataset.q;
    if (!q) return;
    verifiedOnly = false;
    if (q === 'girls') $('fType').value = 'girls';
    if (q === 'boys') $('fType').value = 'boys';
    if (q === 'mess') $('fMess').value = 'included';
    if (q === 'cheap') $('fMax').value = '15000';
    if (q === 'verified') verifiedOnly = true;
    if (q === 'clear') {
      ['fQ', 'fMax'].forEach((id) => { $(id).value = ''; });
      ['fCity', 'fArea', 'fType', 'fRoom', 'fMess', 'fExamples'].forEach((id) => { $(id).value = ''; });
      $('fSort').value = 'asc'; fillAreas();
    }
    loadListings();
    document.getElementById('results').scrollIntoView({ behavior: 'smooth' });
  });
  $('calcBtn').addEventListener('click', async () => {
    const id = $('calcListing').value;
    if (!id) { $('calcOut').innerHTML = '<p class="note">No listing available to calculate.</p>'; return; }
    const { status, data: d } = await api('/api/calc?listing_id=' + id + '&extras=' + ($('calcExtras').value || 0));
    $('calcOut').innerHTML = status === 200
      ? '<p>Rent: <b>' + pkr(d.rent) + '</b> (' + esc(d.rent_basis) + ')<br>Mess: <b>' + pkr(d.mess) +
        '</b><br>Extras: <b>' + pkr(d.extras) + '</b><br>Estimated monthly total: <b>' + pkr(d.total) + '</b></p>'
      : '<p class="msg msg-err">' + esc(d.error || 'Calculation failed.') + '</p>';
  });
  await loadListings();
  await loadReference();
}
init();
