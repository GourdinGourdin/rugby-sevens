// Player profile: credits, card collection, record. Stored in localStorage (per browser).
(function (root) {
  'use strict';
  const KEY = 'rugby7.save.v1';
  // player-facing settings (kept when progress is reset); sound defaults to OFF
  const SETTINGS = () => ({ musicVol: 0.5, sfxMuted: false, difficulty: 'normal', halfLength: 180, timeScale: 0.75, replays: true, commentary: true, camera: 'broadcast', quality: 'high', weather: 'auto', lang: null, nickname: null });
  const fresh = () => Object.assign({
    credits: 500, cards: {}, played: 0, won: 0, drawn: 0, packsOpened: 0, tutorialDone: false, myTeam: null,
    cup: null,                      // Sevens Cup run in progress (see cup.js), or null
    trophies: 0, cupHistory: [],    // trophy cabinet
    training: { done: [], rewarded: false },
    daily: { last: null, streak: 0 },  // daily login rewards (daily.js)
    welcomed: false,                   // free welcome pack claimed
    season: null, seasonHistory: [], shields: 0,   // Top 14 season in progress (season.js), past seasons, titles
    cardLv: {},                        // card upgrades { id: { lv, xp } } (upgrade.js)
  }, SETTINGS());

  let data = fresh();
  try { const raw = localStorage.getItem(KEY); if (raw) data = Object.assign(fresh(), JSON.parse(raw)); } catch (e) { /* private mode: play without saving */ }
  // 2026-10-30 launch: sound on by default and everyone starts with at least 500 credits (applied once to existing saves)
  if (!data.mig1030) { data.mig1030 = true; data.sfxMuted = false; if (data.credits < 500) data.credits = 500; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }
  // dev: ?credits=N adds N credits once (the param is then stripped from the URL)
  try { const q = new URLSearchParams(location.search), n = parseInt(q.get("credits"), 10); if (n > 0) { data.credits += n; localStorage.setItem(KEY, JSON.stringify(data)); q.delete("credits"); history.replaceState(null, "", location.pathname + (q.toString() ? "?" + q : "") + location.hash); } } catch (e) { /* no location in node */ }

  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } };
  const listeners = new Set();
  const changed = () => { persist(); for (const f of listeners) f(data); };

  root.Rugby.Save = {
    get data() { return data; },
    get credits() { return data.credits; },
    onChange(f) { listeners.add(f); },
    addCredits(n) { data.credits += n; changed(); },
    spend(n) { if (data.credits < n) return false; data.credits -= n; changed(); return true; },
    // returns true if the card is new
    addCard(id) { const isNew = !data.cards[id]; data.cards[id] = (data.cards[id] || 0) + 1; changed(); return isNew; },
    owned() { return Object.keys(data.cards); },
    has(id) { return !!data.cards[id]; },
    record(result) { data.played++; if (result === 'win') data.won++; if (result === 'draw') data.drawn++; changed(); },
    set(k, v) { data[k] = v; changed(); },
    // player nickname (registration screen, Settings): 3-16 letters, digits, spaces, _ or -; null when not set yet
    get nickname() { return data.nickname || null; },
    cleanNick(s) { const v = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return /^[\p{L}\p{N} _-]{3,16}$/u.test(v) ? v : null; },
    setNickname(s) { const v = this.cleanNick(s); if (!v) return false; data.nickname = v; changed(); return true; },
    // wipe progress (credits, cards, record, cup, training) but keep the player's settings
    reset() {
      const keep = {};
      for (const k of Object.keys(SETTINGS())) keep[k] = data[k];
      data = Object.assign(fresh(), keep, { welcomed: true });
      changed();
    },
  };
})(globalThis);
