# Launch checklist

SEVENS is a static site: no server, no build. Any static host works. Recommended: **Cloudflare Pages** (free, works with a
private GitHub repo, HTTPS, global CDN, reads `_headers` and `_redirects` from the repo root).

## 1. Host it (about 10 minutes)
1. Create a free Cloudflare account, then **Workers & Pages → Create → Pages → Connect to Git**, pick `GourdinGourdin/rugby-sevens`.
2. Build settings: framework preset **None**, build command **empty**, build output directory **`/`** (the repo root). Deploy.
3. You get `https://<project>.pages.dev`. Every push to `main` redeploys; other branches get preview URLs.

Alternatives: Netlify (same `_headers`/`_redirects`), GitHub Pages (needs a public repo or a paid plan; ignores `_headers`).

## 2. Domain
1. Buy one (Cloudflare Registrar sells at cost; e.g. `sevens-rugby.com`, `playsevens.fr`; check trademarks first).
2. In the Pages project: **Custom domains → Set up a domain**. Cloudflare creates the DNS records and the certificate.
3. Suggested layout: the game at the root (`/`, it is also the installable app), the marketing site at `/site/` (`/about` redirects there).
   If you prefer the marketing page at the root, use a `www.` vs `play.` split: two Pages projects or a redirect.

## 3. Before going public
- Fill `site/legal.json` (publisher name, address, contact e-mail, publication director, host details), then run
  `python3 tools/site/build_legal.py`. French law (LCEN art. 6) requires these on any public site.
  Cloudflare, Inc. host details: 101 Townsend St, San Francisco, CA 94107, USA, +1 650 319 8930 (check their current legal page).
- Set absolute Open Graph URLs once the domain is known: in `site/index.html` and `index.html`, `og:image` must be a full URL
  (e.g. `https://yourdomain/assets/site/og.jpg`) for WhatsApp/X/LinkedIn previews.
- Analytics (optional, cookie-free so no consent banner): Cloudflare Web Analytics (free, one script tag) or Plausible.
  If you add one, write its name in `site/legal.json` → `analytics` and rebuild the legal page.
- Image rights: real player photos are used on 27 cards under free licences (credited on the legal page). The licence covers copyright,
  not the players' image rights; using public figures in their sporting role is usually tolerated, but get advice before commercialising
  and honour removal requests quickly.
- Club and league names/crests: the game draws its own crests and never uses official logos. Keep it that way.
- Run `python3 tools/build_sw.py` after changing files so installed players get the update.

## 4. After launch
- Test on a real iPhone and Android phone (Graphics → Low if it stutters).
- Share card: the Open Graph image is `assets/site/og.jpg` (1200×630).
