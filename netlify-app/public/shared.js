'use strict';
// Shared helpers. esc() is mandatory for every user-supplied string
// rendered into HTML (XSS-safe rendering rule).
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
function pkr(n) { return 'PKR ' + Number(n).toLocaleString('en-PK'); }
async function api(path, opts) {
  const res = await fetch(path, opts);
  let data = {};
  try { data = await res.json(); } catch { /* non-JSON */ }
  return { status: res.status, data };
}
function badge(status) {
  const map = { VERIFIED: 'b-verified', LISTED: 'b-listed', EXAMPLE: 'b-example', PENDING: 'b-pending' };
  const label = status === 'EXAMPLE' ? 'SAMPLE / EXAMPLE' : status;
  return '<span class="badge ' + (map[status] || 'b-listed') + '">' + esc(label) + '</span>';
}
// Client-side photo resize/compression BEFORE upload.
// Netlify Functions payload limit is ~4.5 MB; a raw 5 MB phone photo
// would fail. We downscale to max 1600px and re-encode as JPEG,
// stepping quality/size down until <= 800 KB (server hard cap 1.5 MB).
async function resizePhoto(file) {
  const TARGET = 800 * 1024;
  const bitmap = await createImageBitmap(file);
  let { width, height } = bitmap;
  const MAX_DIM = 1600;
  if (width > MAX_DIM || height > MAX_DIM) {
    const scale = MAX_DIM / Math.max(width, height);
    width = Math.round(width * scale); height = Math.round(height * scale);
  }
  for (let attempt = 0; attempt < 6; attempt++) {
    const canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    const quality = Math.max(0.5, 0.85 - attempt * 0.08);
    const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', quality));
    if (blob && (blob.size <= TARGET || attempt === 5)) return blob;
    width = Math.round(width * 0.8); height = Math.round(height * 0.8);
  }
  throw new Error('could not resize photo');
}
function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}
