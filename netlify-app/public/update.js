// Update feature: checks version.json (next to this script) on load and
// every 30 minutes. If a newer version is published, shows a banner;
// "Update now" clears Cache Storage, unregisters any service worker and
// reloads with ?v=<new version>. A small footer chip shows the current
// version and re-checks on click. No dependencies; styles are applied
// via CSSOM so a strict CSP (style-src 'self') does not block them.
(function () {
  'use strict';
  var APP_VERSION = "1.1.0";
  var script = document.currentScript;
  var base = script && script.src ? script.src : window.location.href;
  var versionUrl;
  try { versionUrl = new URL('version.json', base).href; }
  catch (e) { versionUrl = 'version.json'; }

  function parse(v) {
    return String(v || '').replace(/^v/i, '').split('-')[0].split('.')
      .map(function (n) { var x = parseInt(n, 10); return isNaN(x) ? 0 : x; });
  }
  function isNewer(remote, local) {
    var r = parse(remote), l = parse(local);
    for (var i = 0; i < Math.max(r.length, l.length); i++) {
      if ((r[i] || 0) > (l[i] || 0)) return true;
      if ((r[i] || 0) < (l[i] || 0)) return false;
    }
    return false;
  }
  function style(el, css) { for (var k in css) el.style[k] = css[k]; return el; }

  var banner = null, chip = null, chipTimer = null;

  function showBanner(newVersion) {
    if (banner) return;
    banner = document.createElement('div');
    banner.setAttribute('role', 'status');
    style(banner, {
      position: 'fixed', top: '0', left: '0', right: '0', zIndex: '99999',
      display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center',
      justifyContent: 'center', padding: '10px 12px', boxSizing: 'border-box',
      background: '#1d4ed8', color: '#fff',
      font: '600 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif',
      boxShadow: '0 2px 10px rgba(0,0,0,.35)'
    });
    var text = document.createElement('span');
    text.textContent = 'New version available (v' + newVersion + ') \u2014 Update now';
    var updateBtn = document.createElement('button');
    updateBtn.type = 'button';
    updateBtn.textContent = 'Update now';
    style(updateBtn, {
      minHeight: '36px', padding: '6px 14px', border: '0', borderRadius: '8px',
      background: '#fff', color: '#1d4ed8', font: 'inherit', cursor: 'pointer'
    });
    updateBtn.addEventListener('click', function () { applyUpdate(newVersion); });
    var dismissBtn = document.createElement('button');
    dismissBtn.type = 'button';
    dismissBtn.textContent = 'Dismiss';
    dismissBtn.setAttribute('aria-label', 'Dismiss update notice');
    style(dismissBtn, {
      minHeight: '36px', padding: '6px 12px', border: '1px solid rgba(255,255,255,.7)',
      borderRadius: '8px', background: 'transparent', color: '#fff',
      font: 'inherit', cursor: 'pointer'
    });
    dismissBtn.addEventListener('click', function () {
      if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
      banner = null;
    });
    banner.appendChild(text);
    banner.appendChild(updateBtn);
    banner.appendChild(dismissBtn);
    document.body.appendChild(banner);
  }

  function applyUpdate(newVersion) {
    var jobs = [];
    if (window.caches && caches.keys) {
      jobs.push(caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) { return caches.delete(k); }));
      }).catch(function () {}));
    }
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
      jobs.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
        return Promise.all(regs.map(function (r) { return r.unregister(); }));
      }).catch(function () {}));
    }
    Promise.all(jobs).then(function () {
      var url = new URL(window.location.href);
      url.searchParams.set('v', newVersion);
      window.location.replace(url.href);
    });
  }

  function check(manual) {
    var url = versionUrl + (versionUrl.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now();
    return fetch(url, { cache: 'no-store' })
      .then(function (res) { if (!res.ok) throw new Error('HTTP ' + res.status); return res.json(); })
      .then(function (data) {
        var remote = data && data.version;
        if (remote && isNewer(remote, APP_VERSION)) {
          showBanner(remote);
          return remote;
        }
        if (manual) flashChip('You are on the latest version (v' + APP_VERSION + ')');
        return null;
      })
      .catch(function () {
        if (manual) flashChip('Could not check for updates right now');
        return null;
      });
  }

  function chipLabel() { return 'v' + APP_VERSION + ' \u00b7 Check for updates'; }
  function flashChip(msg) {
    if (!chip) return;
    chip.textContent = msg;
    if (chipTimer) clearTimeout(chipTimer);
    chipTimer = setTimeout(function () { chip.textContent = chipLabel(); }, 3500);
  }

  function addChip() {
    if (chip || !document.body) return;
    chip = document.createElement('button');
    chip.type = 'button';
    chip.textContent = chipLabel();
    chip.setAttribute('aria-label', 'Check for updates, current version ' + APP_VERSION);
    style(chip, {
      display: 'inline-block', margin: '10px auto', padding: '6px 12px',
      minHeight: '32px', borderRadius: '999px', cursor: 'pointer',
      border: '1px solid rgba(127,127,127,.55)', background: 'transparent',
      color: 'inherit', opacity: '.85',
      font: '500 12px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif'
    });
    chip.addEventListener('click', function () {
      chip.textContent = 'Checking for updates\u2026';
      check(true);
    });
    var footer = document.querySelector('footer');
    if (footer) {
      var wrap = document.createElement('div');
      style(wrap, { textAlign: 'center' });
      wrap.appendChild(chip);
      footer.appendChild(wrap);
    } else {
      style(chip, {
        position: 'fixed', right: '10px', bottom: '10px', zIndex: '99998',
        margin: '0', background: 'rgba(20,24,38,.88)', color: '#e5e7eb'
      });
      document.body.appendChild(chip);
    }
  }

  function start() {
    addChip();
    check(false);
    setInterval(function () { check(false); }, 30 * 60 * 1000);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }
})();
