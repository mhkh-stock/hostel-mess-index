// Build-time verification: required files, JS syntax, no secrets,
// no fake-AI label, photo resize present. Runs as `npm run build`.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const required = [
  'public/index.html', 'public/app.js', 'public/hostel.html', 'public/hostel.js',
  'public/manager.html', 'public/manager.js', 'public/admin.html', 'public/admin.js',
  'public/shared.js', 'public/styles.css', 'public/favicon.svg',
  'lib/core.mjs', 'lib/store-pg.mjs', 'lib/db.mjs',
  'netlify/functions/api.mjs', 'netlify/functions/health.mjs',
  'netlify.toml', 'package.json', 'README.md',
];
let failed = false;
for (const f of required) {
  if (!fs.existsSync(path.join(DIR, f))) { console.error('MISSING ' + f); failed = true; }
}
const migrations = fs.readdirSync(path.join(DIR, 'netlify/database/migrations'))
  .filter((f) => f.endsWith('.sql'));
if (!migrations.length) { console.error('MISSING database migration'); failed = true; }

for (const f of required.filter((x) => /\.(mjs|js)$/.test(x))) {
  try { execFileSync(process.execPath, ['--check', path.join(DIR, f)]); }
  catch { console.error('SYNTAX ERROR ' + f); failed = true; }
}

const skip = new Set(['node_modules', '.netlify']);
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full);
    else if (/\.(mjs|js|json|toml|html|md|sql)$/.test(e.name) && e.name !== 'package-lock.json') {
      const text = fs.readFileSync(full, 'utf8');
      const rel = path.relative(DIR, full);
      if (/ADMIN_CODE\s*=\s*['"][^'"]+['"]/.test(text) && !full.endsWith('test.mjs')) {
        console.error('POSSIBLE SECRET (ADMIN_CODE assignment) in ' + rel); failed = true;
      }
      if (/postgres(ql)?:\/\/[^\s'"]+:[^\s'"]+@/.test(text)) {
        console.error('POSSIBLE SECRET (DB connection string) in ' + rel); failed = true;
      }
      if (/Ask Hostel AI/i.test(text) && !full.endsWith('test.mjs') && !full.endsWith('verify.mjs')) {
        console.error('FAKE AI LABEL present in ' + rel); failed = true;
      }
    }
  }
}
walk(DIR);

const shared = fs.readFileSync(path.join(DIR, 'public/shared.js'), 'utf8');
if (!shared.includes('resizePhoto') || !shared.includes('createImageBitmap')) {
  console.error('client-side photo resize missing from public/shared.js'); failed = true;
}
const pkg = JSON.parse(fs.readFileSync(path.join(DIR, 'package.json'), 'utf8'));
for (const dep of ['@netlify/database', '@netlify/blobs']) {
  if (!pkg.dependencies || !pkg.dependencies[dep]) {
    console.error(dep + ' dependency missing'); failed = true;
  }
}
if (failed) process.exit(1);
console.log('verify: OK (' + migrations.length + ' migration(s), no secrets, no fake-AI label, photo resize present)');
