'use strict';
const $ = (id) => document.getElementById(id);
// Code lives only in this variable (page memory) — never localStorage.
let code = '';
function headers() { return { 'Content-Type': 'application/json', Authorization: 'Bearer ' + code }; }
function show(ok, text) {
  $('msg').innerHTML = '<p class="msg ' + (ok ? 'msg-ok' : 'msg-err') + '">' + esc(text) + '</p>';
}
async function post(path, body) {
  const { status, data } = await api(path, { method: 'POST', headers: headers(), body: JSON.stringify(body || {}) });
  if (status !== 200) { show(false, data.error || ('Failed (' + status + ')')); return false; }
  show(true, 'Done: ' + (data.status || 'ok'));
  await load();
  return true;
}
async function loadPhotoPreview(img, url) {
  const res = await fetch(url, { headers: { Authorization: 'Bearer ' + code } });
  if (!res.ok) { img.alt = 'Preview unavailable (' + res.status + ')'; return; }
  img.src = URL.createObjectURL(await res.blob());
}
async function load() {
  code = $('code').value;
  const { status, data } = await api('/api/admin/queue', { headers: headers() });
  if (status !== 200) { show(false, data.error || ('Failed (' + status + ')')); return; }
  show(true, 'Queue loaded: ' + data.pending_listings.length + ' pending listing(s), ' +
    data.pending_photos.length + ' pending photo(s).');
  $('pendingListings').innerHTML = data.pending_listings.length ? data.pending_listings.map((l) =>
    '<article class="card">' + badge(l.status) + '<h3>' + esc(l.name) + '</h3>' +
    '<p class="note">' + esc(l.area) + ', ' + esc(l.city) + ' · ' + esc(l.type) + ' / ' + esc(l.room) + '</p>' +
    '<p>' + pkr(l.rent_pkr) + ' / ' + esc(l.price_basis) + ' · mess ' +
      (l.mess_included ? 'included' : pkr(l.mess_pkr)) + '<br>Manager: ' + esc(l.manager_name) +
      ' · ' + esc(l.contact_phone) + (l.contact_gmail ? ' · ' + esc(l.contact_gmail) : '') + '</p>' +
    '<p><button class="btn" data-approve-listing="' + l.id + '">Approve as LISTED</button> ' +
    '<button class="btn btn-danger" data-reject-listing="' + l.id + '">Reject</button></p></article>').join('')
    : '<p class="note">No pending listings.</p>';
  $('pendingPhotos').innerHTML = data.pending_photos.length
    ? '<div class="photos">' + data.pending_photos.map((ph) =>
      '<figure><img data-photo-preview="' + esc(ph.url) + '" alt="Pending ' + esc(ph.kind) + ' photo for ' + esc(ph.listing_name) + '">' +
      '<figcaption class="note">' + esc(ph.listing_name) + ' · ' + esc(ph.kind) +
      (ph.caption ? ' — ' + esc(ph.caption) : '') + ' · ' + Math.round(ph.byte_size / 1024) + ' KB</figcaption>' +
      '<p><button class="btn" data-approve-photo="' + ph.id + '">Approve photo</button> ' +
      '<button class="btn btn-danger" data-reject-photo="' + ph.id + '">Reject</button></p></figure>').join('') + '</div>'
    : '<p class="note">No pending photos.</p>';
  document.querySelectorAll('[data-photo-preview]').forEach((img) => loadPhotoPreview(img, img.dataset.photoPreview));
  const all = await api('/api/admin/listings', { headers: headers() });
  if (all.status === 200) {
    $('allListings').innerHTML = '<table><tr><th>ID</th><th>Name</th><th>Status</th><th>Rent</th><th>Actions</th></tr>' +
      all.data.listings.map((l) => '<tr><td>' + l.id + '</td><td>' + esc(l.name) +
        (l.hidden ? ' (hidden)' : '') + '</td><td>' + badge(l.status) + '</td><td>' + pkr(l.rent_pkr) + '</td>' +
        '<td>' + (l.status === 'LISTED' ? '<button class="btn btn-light" data-verify="' + l.id + '">Verify…</button> ' : '') +
        '<button class="btn btn-light" data-hide="' + l.id + '" data-hidden="' + (l.hidden ? '1' : '') + '">' +
        (l.hidden ? 'Unhide' : 'Hide') + '</button></td></tr>').join('') + '</table>';
  }
  document.querySelectorAll('[data-approve-listing]').forEach((b) => b.onclick = () =>
    post('/api/admin/listings/decide', { id: Number(b.dataset.approveListing), decision: 'approve' }));
  document.querySelectorAll('[data-reject-listing]').forEach((b) => b.onclick = () =>
    post('/api/admin/listings/decide', { id: Number(b.dataset.rejectListing), decision: 'reject' }));
  document.querySelectorAll('[data-approve-photo]').forEach((b) => b.onclick = () =>
    post('/api/admin/photos/' + b.dataset.approvePhoto + '/approve', {}));
  document.querySelectorAll('[data-reject-photo]').forEach((b) => b.onclick = () =>
    post('/api/admin/photos/' + b.dataset.rejectPhoto + '/reject', {}));
  document.querySelectorAll('[data-verify]').forEach((b) => b.onclick = () => {
    const note = prompt('Source note (required — nothing is verified without a source):');
    if (note) post('/api/admin/verify', { id: Number(b.dataset.verify), source_note: note });
  });
  document.querySelectorAll('[data-hide]').forEach((b) => b.onclick = () =>
    post('/api/admin/hide', { id: Number(b.dataset.hide), hidden: !b.dataset.hidden }));
}
$('loadBtn').addEventListener('click', load);
