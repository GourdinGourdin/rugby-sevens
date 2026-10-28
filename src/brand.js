// Brand: the SEVENS mark (a gold leather rugby ball in 3/4 view: four panels, stitched seam, grip pimples,
// navy panel stripe, specular highlight), wordmark and lockup as inline SVG. ball() is shared by
// iconDataURI and tools/site/icons.js (the boot screen in index.html inlines a copy).
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const C = { ink: '#0A0E1A', volt: '#E8B64C', gold: '#E8B64C', light: '#F5D58A', dark: '#B8862A', crimson: '#E5484D', coral: '#FF5A3C', paper: '#F4F1EA', ivory: '#F4EFE6' };
  // prolate outline along x (pointed tips, full belly), drawn level then tilted -34deg
  const BALL = 'M5 50C9 33 30 26 50 26C70 26 91 33 95 50C91 67 70 74 50 74C30 74 9 67 5 50Z';
  let n = 0;
  // ball(id, {detail}) -> SVG fragment in a 0..100 box. detail=false drops the pimples (tiny favicons).
  function ball(id, o = {}) {
    const det = o.detail !== false;
    return `<defs><radialGradient id="${id}b" cx=".42" cy=".34" r=".78"><stop offset="0" stop-color="${C.light}"/><stop offset=".5" stop-color="${C.gold}"/><stop offset="1" stop-color="#7A5717"/></radialGradient>`
      + `<radialGradient id="${id}h" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFF8E6" stop-opacity=".95"/><stop offset="1" stop-color="#FFF8E6" stop-opacity="0"/></radialGradient>`
      + `<linearGradient id="${id}s" x1="0" y1="0" x2="0" y2="1"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#2A1A00" stop-opacity=".45"/></linearGradient>`
      + (det ? `<pattern id="${id}p" width="3.2" height="3.2" patternUnits="userSpaceOnUse"><circle cx="1.6" cy="1.6" r=".55" fill="#6B4A10" opacity=".35"/></pattern>` : '')
      + `<clipPath id="${id}c"><path d="${BALL}"/></clipPath></defs>`
      + `<g transform="rotate(-34 50 50)"><path d="${BALL}" fill="url(#${id}b)"/><g clip-path="url(#${id}c)">`
      + (det ? `<rect x="0" y="20" width="100" height="60" fill="url(#${id}p)"/>` : '')
      + `<path d="M70 24C67 40 67 60 70 76L78 76C75 60 75 40 78 24Z" fill="${C.ink}" opacity=".92"/>`
      + `<path d="M5 50C25 64 75 64 95 50" fill="none" stroke="#5A3E0C" stroke-width="1.2" opacity=".55"/>`
      + `<path d="M5 50C28 30 72 30 95 50" fill="none" stroke="#5A3E0C" stroke-width="1" opacity=".3"/>`
      + `<path d="M5 50C25 40 75 40 95 50" fill="none" stroke="#4A320A" stroke-width="${det ? 2.2 : 2.6}"/>`
      + `<path d="M14 46.6C32 40.8 68 40.8 86 46.6" fill="none" stroke="${C.ivory}" stroke-width="${det ? 3.6 : 4}" stroke-dasharray="${det ? '1.2 2.6' : '2 3'}"/>`
      + `<rect x="0" y="20" width="100" height="60" fill="url(#${id}s)"/>`
      + `<ellipse cx="38" cy="36" rx="20" ry="6" fill="url(#${id}h)"/></g>`
      + `<path d="${BALL}" fill="none" stroke="#3A2806" stroke-width="1" opacity=".5"/></g>`;
  }
  // mark({ size, cls, detail })
  function mark(o = {}) {
    const id = 'sv' + (n++).toString(36), sz = o.size ? ` width="${o.size}" height="${o.size}"` : '';
    return `<svg class="${o.cls || 'sv-mark'}" viewBox="0 0 100 100"${sz} role="img" aria-label="Sevens">${ball(id, o)}</svg>`;
  }
  function wordmark(o = {}) { return `<span class="sv-word${o.cls ? ' ' + o.cls : ''}">SEVENS</span>`; }
  function lockup(o = {}) {
    return `<span class="sv-lockup${o.cls ? ' ' + o.cls : ''}">${mark({ cls: 'sv-mark' })}<span class="sv-lockup-txt">${wordmark()}${o.tag === false ? '' : `<span class="sv-tag">${o.tag || 'Rugby · Top 14 · Nations · Legends'}</span>`}</span></span>`;
  }
  // favicon / app icon as a data URI (rounded ink tile with the ball)
  function iconDataURI(size = 64) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}"><rect width="100" height="100" rx="22" fill="${C.ink}"/><g transform="translate(4 4) scale(.92)">${ball('f', { detail: size > 48 })}</g></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  R.Brand = { mark, wordmark, lockup, iconDataURI, ball, COLORS: C, BALL };
  if (typeof module !== 'undefined' && module.exports) module.exports = R.Brand;
})(typeof window !== 'undefined' ? window : globalThis);
