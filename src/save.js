// Player profile: credits, card collection, record. Stored in localStorage (per browser).
(function (root) {
  'use strict';
  const KEY = 'rugby7.save.v1';
  const fresh = () => ({ credits: 100, cards: {}, played: 0, won: 0, drawn: 0, packsOpened: 0, tutorialDone: false, myTeam: null, musicVol: 0.5, sfxMuted: true });

  let data = fresh();
  try { const raw = localStorage.getItem(KEY); if (raw) data = Object.assign(fresh(), JSON.parse(raw)); } catch (e) { /* private mode: play without saving */ }

  // one-off testing gift requested by the user (2026-10-25)
  if (!data.gift10k) { data.credits += 10000; data.gift10k = true; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* ignore */ } }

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
    reset() { data = fresh(); changed(); },
  };
})(globalThis);
