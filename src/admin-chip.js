/* Admin chips on the hub: shown only on a browser that signed in to admin.html once (device token in
   localStorage, re-checked with /api/admin/check on every load). ADMIN opens the dashboard, +20 000 adds test credits. */
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const KEY = 'rugby7.admin', GRANT = 20000;
  if (!/^https?:/.test(location.protocol)) return;

  function mount() {
    const bar = document.querySelector('#hub .top-chips');
    if (!bar || bar.querySelector('.admin-chip')) return;
    const a = document.createElement('a');
    a.className = 'chip admin-chip'; a.href = '/admin.html'; a.target = '_blank'; a.rel = 'noopener'; a.title = 'Dashboard';
    a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6l8-3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg><b>ADMIN</b>';
    const plus = document.createElement('button');
    plus.type = 'button'; plus.className = 'chip admin-credits'; plus.title = '+20 000';
    plus.innerHTML = '<i class="coin"></i><b>+20 000</b>';
    plus.addEventListener('click', () => {
      R.Save.addCredits(GRANT);
      plus.classList.remove('pop'); void plus.offsetWidth; plus.classList.add('pop');
    });
    const credits = bar.querySelector('.credits');
    bar.insertBefore(a, bar.firstChild);
    if (credits) credits.after(plus); else bar.appendChild(plus);
  }

  function verify(tok) {
    if (!tok) return;
    fetch('/api/admin/check', { headers: { Authorization: 'Bearer ' + tok }, cache: 'no-store' })
      .then((r) => {
        if (r.status === 401) { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } return; }
        if (!r.ok) return;
        if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
      })
      .catch(() => {});
  }
  try { verify(localStorage.getItem(KEY) || ''); } catch (e) { /* ignore */ }
  // signing in to admin.html in another tab shows the chips here at once
  addEventListener('storage', (e) => { if (e.key === KEY) verify(e.newValue || ''); });
})(typeof window !== 'undefined' ? window : globalThis);
