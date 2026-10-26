// Brand: the SEVENS mark (a gold rugby ball with an italic 7 cut through it), wordmark and lockup as inline SVG.
(function (root) {
  'use strict';
  const R = root.Rugby = root.Rugby || {};
  const C = { ink: '#0A0E1A', volt: '#E8B64C', gold: '#E8B64C', coral: '#FF5A3C', paper: '#F4F1EA' };
  const BALL = 'M3 50C18 20 82 20 97 50C82 80 18 80 3 50Z';
  let n = 0;
  // mark({ size, fg, bg, cls }) — bg is the colour the 7 is cut with (the background it sits on)
  function mark(o = {}) {
    const id = 'sv' + (n++).toString(36), fg = o.fg || `url(#${id}g)`, bg = o.bg || C.ink, sz = o.size ? ` width="${o.size}" height="${o.size}"` : '';
    return `<svg class="${o.cls || 'sv-mark'}" viewBox="0 0 100 100"${sz} role="img" aria-label="Sevens"><defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#F5D58A"/><stop offset=".55" stop-color="#E8B64C"/><stop offset="1" stop-color="#B8862A"/></linearGradient><clipPath id="${id}"><path transform="rotate(-36 50 50)" d="${BALL}"/></clipPath></defs>`
      + `<path transform="rotate(-36 50 50)" d="${BALL}" fill="${fg}"/>`
      + `<g clip-path="url(#${id})" fill="${bg}"><path d="M14 25H84L77 38H32Z"/><path d="M67 38H81L50 96H35Z"/></g></svg>`;
  }
  function wordmark(o = {}) { return `<span class="sv-word${o.cls ? ' ' + o.cls : ''}">SEVENS</span>`; }
  function lockup(o = {}) {
    return `<span class="sv-lockup${o.cls ? ' ' + o.cls : ''}">${mark({ fg: o.fg, bg: o.bg, cls: 'sv-mark' })}<span class="sv-lockup-txt">${wordmark()}${o.tag === false ? '' : `<span class="sv-tag">${o.tag || 'Rugby · Top 14 · Nations · Legends'}</span>`}</span></span>`;
  }
  // favicon / app icon as a data URI (rounded ink tile with the mark)
  function iconDataURI(size = 64) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}"><rect width="100" height="100" rx="22" fill="${C.ink}"/><g transform="translate(9 9) scale(.82)"><defs><clipPath id="f"><path transform="rotate(-36 50 50)" d="${BALL}"/></clipPath></defs><path transform="rotate(-36 50 50)" d="${BALL}" fill="${C.volt}"/><g clip-path="url(#f)" fill="${C.ink}"><path d="M14 25H84L77 38H32Z"/><path d="M67 38H81L50 96H35Z"/></g></g></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }
  R.Brand = { mark, wordmark, lockup, iconDataURI, COLORS: C, BALL };
})(typeof window !== 'undefined' ? window : globalThis);
