'use strict';
const $ = (id) => document.getElementById(id);
let META = null;
function show(id, ok, text) {
  $(id).innerHTML = '<p class="msg ' + (ok ? 'msg-ok' : 'msg-err') + '">' + esc(text) + '</p>';
}
function fillAreas() {
  $('area').innerHTML = (META.areas[$('city').value] || [])
    .map((a) => '<option>' + esc(a) + '</option>').join('');
}
(async () => {
  const { data } = await api('/api/meta');
  META = data;
  $('city').innerHTML = META.cities.map((c) => '<option>' + esc(c) + '</option>').join('');
  fillAreas();
  $('city').addEventListener('change', fillAreas);
  $('facilities').innerHTML = META.facilities.map((f) =>
    '<label><input type="checkbox" name="facility" value="' + esc(f) + '"> ' + esc(f) + '</label>').join('');

  $('submitForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('submitBtn').disabled = true;
    const fd = new FormData(e.target);
    const body = Object.fromEntries(fd.entries());
    body.facilities = [...document.querySelectorAll('input[name=facility]:checked')].map((c) => c.value);
    body.mess_included = body.mess_included === '1';
    for (const k of ['rent_pkr','mess_pkr','meals_per_day','security_deposit_pkr','advance_pkr',
                     'admission_fee_pkr','seats_total','seats_available']) {
      if (body[k] === '') delete body[k]; else if (body[k] !== undefined) body[k] = Number(body[k]);
    }
    const { status, data: d } = await api('/api/submit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    $('submitBtn').disabled = false;
    if (status === 201) {
      show('msg', true, 'Submitted. Listing ID ' + d.id + ' is PENDING master approval — not public yet. Add photos below with this ID.');
      $('photoListingId').value = d.id;
      e.target.reset(); fillAreas();
      document.getElementById('photoCard').scrollIntoView({ behavior: 'smooth' });
    } else show('msg', false, d.error || 'Submission failed.');
  });

  $('photoBtn').addEventListener('click', async () => {
    const file = $('photoFile').files[0];
    const listingId = Number($('photoListingId').value);
    if (!listingId) return show('photoMsg', false, 'Enter your listing ID first.');
    if (!file) return show('photoMsg', false, 'Choose a photo first.');
    $('photoBtn').disabled = true;
    try {
      const resized = await resizePhoto(file);
      const dataBase64 = await blobToBase64(resized);
      const { status, data: d } = await api('/api/photos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ listing_id: listingId, kind: $('photoKind').value,
          caption: $('photoCaption').value, content_type: 'image/jpeg', data_base64: dataBase64 }) });
      if (status === 201) {
        show('photoMsg', true, 'Photo uploaded (' + Math.round(resized.size / 1024) +
          ' KB after browser resize) and PENDING master approval — not public yet.');
        $('photoFile').value = ''; $('photoCaption').value = '';
      } else show('photoMsg', false, d.error || 'Upload failed.');
    } catch (err) {
      show('photoMsg', false, 'Could not process that photo in the browser: ' + err.message);
    }
    $('photoBtn').disabled = false;
  });
})();
