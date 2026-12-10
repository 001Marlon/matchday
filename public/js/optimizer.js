// Lineup optimizer: simulated annealing over slot assignments.
// Runs in the browser (and in Node for tests). Pure functions, no DOM.

import {
  TYPE_SIZE, GAME_TYPES, choiceSlots, isOurs, expandGames, effectivePrefs, availability, chemistry,
} from './format.js';

const TYPE_INDEX = { doubles: 0, singles: 1, goalie: 2 };

// Weights for the preference ("serious") part of the score.
const W = {
  position: 3.0, // doubles back/front fit — the most important preference
  type: 1.6, // likes singles/doubles/goalie
  none: 3.0, // extra penalty when a player wants none of a game type
  time: 1.2, // early/late preference
  chem: 2.2, // chemistry of a doubles pair
  balance: 0.55, // squared deviation from target game count
  // "fun" part
  repeatPair: 3.0,
  historyPair: 2.0,
  typeVariety: 0.9,
  roleVariety: 0.6,
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Count how often each doubles pair played together in saved matchdays. */
export function pairHistory(matchdays, excludeId) {
  const pairs = new Map();
  let n = 0;
  for (const md of matchdays) {
    if (md.id === excludeId) continue;
    n += 1;
    for (const g of md.games || []) {
      if (g.type !== 'doubles' || !g.players[0] || !g.players[1]) continue;
      const k = [g.players[0], g.players[1]].sort().join('|');
      pairs.set(k, (pairs.get(k) || 0) + 1);
    }
  }
  return { pairs, matchdays: n };
}

/** Describe how strongly each factor counts at a given fun level (0..1). Used by the UI. */
export function factorWeights(fun) {
  const pref = 1 - 0.75 * fun;
  return [
    { key: 'position', label: 'Positionswunsch', value: pref },
    { key: 'chem', label: 'Eingespielte Duos', value: pref * 0.85 },
    { key: 'type', label: 'Einzel / Doppel / Goalie', value: pref * 0.7 },
    { key: 'variety', label: 'Neue Doppel & Abwechslung', value: Math.min(1, 0.05 + fun) },
    { key: 'balance', label: 'Gleich viele Spiele', value: Math.min(1, 0.35 + 0.55 * fun) },
    { key: 'random', label: 'Zufall', value: Math.min(1, 0.03 + 0.9 * fun) },
  ];
}

function buildContext(games, input, rng) {
  const { players, overrides, format, fun, maxGames, minOne, history, lockedByKey } = input;
  const P = players.length;
  const N = games.length;
  const index = new Map(players.map((p, i) => [p.id, i]));
  const prefs = players.map((p) => {
    const e = effectivePrefs(p, overrides[p.id]);
    const o = {};
    for (const k in e) o[k] = e[k] / 100;
    return o;
  });
  const avail = players.map((p) => availability(overrides[p.id], format));

  const slots = [];
  const gameSlots = [];
  games.forEach((g, gi) => {
    const arr = [];
    for (let r = 0; r < TYPE_SIZE[g.type]; r++) {
      arr.push(slots.length);
      slots.push({ g: gi, role: g.type === 'doubles' ? r : -1, type: TYPE_INDEX[g.type] });
    }
    gameSlots.push(arr);
  });
  const S = slots.length;

  // -2 = free slot, -1 = locked empty, >= 0 = locked player index
  const fixed = new Int16Array(S).fill(-2);
  games.forEach((g, gi) => {
    const lg = lockedByKey.get(g.key);
    if (!lg) return;
    gameSlots[gi].forEach((s, r) => {
      const pid = lg.players?.[r];
      fixed[s] = pid && index.has(pid) ? index.get(pid) : -1;
    });
  });

  const prefScale = 1 - 0.75 * fun;
  const noise = 0.08 + 2.2 * fun;
  const isAvailable = (p, gi) => games[gi].num >= avail[p].from && games[gi].num <= avail[p].to;

  const staticFit = new Float64Array(P * S);
  for (let p = 0; p < P; p++) {
    const pr = prefs[p];
    for (let s = 0; s < S; s++) {
      const { g: gi, role, type } = slots[s];
      const t = N > 1 ? gi / (N - 1) : 0.5;
      let v = 0;
      if (role >= 0) {
        const fit = role === 0 ? 1 - pr.position : pr.position;
        v += W.position * (fit - 0.5) * 2;
      }
      const typePref = pr[GAME_TYPES[type]];
      v += W.type * (typePref - 0.5) * 2;
      if (typePref < 0.12) v -= W.none;
      v += W.time * ((pr.early - 0.5) * (1 - t) + (pr.late - 0.5) * t) * 2;
      v *= prefScale;
      if (!isAvailable(p, gi)) v -= 60;
      v += (rng() * 2 - 1) * noise;
      staticFit[p * S + s] = v;
    }
  }

  const chem = new Float64Array(P * P);
  for (let a = 0; a < P; a++) {
    for (let b = 0; b < P; b++) {
      if (a === b) continue;
      let v = W.chem * chemistry(players[a], players[b]) * prefScale;
      if (history && fun > 0) {
        const k = [players[a].id, players[b].id].sort().join('|');
        const c = history.pairs.get(k) || 0;
        if (c) v -= fun * W.historyPair * Math.min(1, c / Math.max(2, history.matchdays * 0.5));
      }
      chem[a * P + b] = v;
    }
  }

  const restPen = prefs.map((pr) => (0.15 + 2.4 * Math.pow(1 - pr.rest, 1.5)) * (1 - 0.4 * fun));

  // Target game counts: preference-weighted in serious mode, equal in fun mode.
  const typeSlots = [0, 0, 0];
  for (const s of slots) typeSlots[s.type] += 1;
  const availShare = avail.map((a) => {
    let n = 0;
    games.forEach((g) => { if (g.num >= a.from && g.num <= a.to) n += TYPE_SIZE[g.type]; });
    return S ? n / S : 0;
  });
  const desire = prefs.map((pr) => (typeSlots[0] * pr.doubles + typeSlots[1] * pr.singles + typeSlots[2] * pr.goalie) / Math.max(1, S));
  const wPref = prefs.map((_, p) => availShare[p] * (0.3 + desire[p]));
  const sumPref = wPref.reduce((x, y) => x + y, 0) || 1;
  const sumAvail = availShare.reduce((x, y) => x + y, 0) || 1;
  const target = prefs.map((_, p) => {
    const tp = (S * wPref[p]) / sumPref;
    const te = (S * availShare[p]) / sumAvail;
    return tp * (1 - fun) + te * fun;
  });

  return {
    P, N, S, games, slots, gameSlots, fixed, staticFit, chem, restPen, target, fun,
    maxGames: maxGames || 0, minOne, isAvailable,
    balanceW: W.balance * (1 + 0.8 * fun),
    // scratch buffers
    counts: new Int16Array(P), tmask: new Uint8Array(P), rmask: new Uint8Array(P),
    last: new Int16Array(P), streak: new Int16Array(P), pairCnt: new Int16Array(P * P),
  };
}

function evaluate(ctx, assign) {
  const { P, N, S, slots, gameSlots, staticFit, chem, restPen, target, fun, counts, tmask, rmask, last, streak, pairCnt } = ctx;
  counts.fill(0); tmask.fill(0); rmask.fill(0); last.fill(-9); streak.fill(0); pairCnt.fill(0);
  let score = 0;
  for (let gi = 0; gi < N; gi++) {
    const sl = gameSlots[gi];
    for (let i = 0; i < sl.length; i++) {
      const s = sl[i];
      const p = assign[s];
      if (p < 0) { score -= 40; continue; }
      score += staticFit[p * S + s];
      counts[p] += 1;
      tmask[p] |= 1 << slots[s].type;
      if (slots[s].role >= 0) rmask[p] |= 1 << slots[s].role;
      if (last[p] === gi - 1) {
        const run = streak[p] + 1;
        score -= run >= 2 ? restPen[p] * 2.2 + 0.5 : restPen[p];
        streak[p] = run;
      } else streak[p] = 0;
      last[p] = gi;
    }
    if (sl.length === 2) {
      const a = assign[sl[0]];
      const b = assign[sl[1]];
      if (a >= 0 && b >= 0) {
        if (a === b) score -= 1000;
        else {
          score += chem[a * P + b];
          const k = a < b ? a * P + b : b * P + a;
          const c = ++pairCnt[k];
          if (c > 1) score -= fun * W.repeatPair * (c - 1);
        }
      }
    }
  }
  for (let p = 0; p < P; p++) {
    const d = counts[p] - target[p];
    score -= ctx.balanceW * d * d;
    if (ctx.minOne && counts[p] === 0) score -= 10;
    if (ctx.maxGames > 0 && counts[p] > ctx.maxGames) score -= 50 * (counts[p] - ctx.maxGames);
    if (fun > 0) {
      const m = tmask[p];
      const types = (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1);
      if (types > 1) score += fun * W.typeVariety * (types - 1);
      if (rmask[p] === 3) score += fun * W.roleVariety;
    }
  }
  return score;
}

function inGame(ctx, assign, gi, p, exceptSlot) {
  const sl = ctx.gameSlots[gi];
  for (let i = 0; i < sl.length; i++) if (sl[i] !== exceptSlot && assign[sl[i]] === p) return true;
  return false;
}

function initial(ctx, rng) {
  const { S, P, fixed, slots } = ctx;
  const assign = new Int16Array(S).fill(-1);
  for (let s = 0; s < S; s++) if (fixed[s] !== -2) assign[s] = fixed[s];
  const count = new Int16Array(P);
  for (let s = 0; s < S; s++) if (assign[s] >= 0) count[assign[s]] += 1;
  const order = [];
  for (let s = 0; s < S; s++) if (fixed[s] === -2) order.push(s);
  for (const s of order) {
    const gi = slots[s].g;
    let best = -1;
    let bestKey = Infinity;
    for (let p = 0; p < P; p++) {
      if (inGame(ctx, assign, gi, p, s)) continue;
      const key = (ctx.isAvailable(p, gi) ? 0 : 1000) + count[p] + rng() * 0.9;
      if (key < bestKey) { bestKey = key; best = p; }
    }
    assign[s] = best;
    if (best >= 0) count[best] += 1;
  }
  return assign;
}

function anneal(ctx, rng, iters, start) {
  const free = [];
  for (let s = 0; s < ctx.S; s++) if (ctx.fixed[s] === -2) free.push(s);
  const assign = start ? Int16Array.from(start) : initial(ctx, rng);
  let cur = evaluate(ctx, assign);
  let best = cur;
  const bestA = Int16Array.from(assign);
  if (free.length === 0 || ctx.P === 0) return { score: cur, assign: bestA };

  const T0 = 3;
  const T1 = 0.02;
  for (let it = 0; it < iters; it++) {
    const T = T0 * Math.pow(T1 / T0, it / iters);
    const r = rng();
    let s1, s2, o1, o2;
    if (r < 0.5 || free.length < 2) {
      s1 = free[(rng() * free.length) | 0];
      const q = (rng() * ctx.P) | 0;
      o1 = assign[s1];
      if (q === o1 || inGame(ctx, assign, ctx.slots[s1].g, q, s1)) continue;
      assign[s1] = q;
      s2 = -1;
    } else {
      s1 = free[(rng() * free.length) | 0];
      s2 = free[(rng() * free.length) | 0];
      o1 = assign[s1];
      o2 = assign[s2];
      if (s1 === s2 || o1 === o2) continue;
      const g1 = ctx.slots[s1].g;
      const g2 = ctx.slots[s2].g;
      if (g1 !== g2 && ((o2 >= 0 && inGame(ctx, assign, g1, o2, s1)) || (o1 >= 0 && inGame(ctx, assign, g2, o1, s2)))) continue;
      assign[s1] = o2;
      assign[s2] = o1;
    }
    const next = evaluate(ctx, assign);
    if (next >= cur || rng() < Math.exp((next - cur) / T)) {
      cur = next;
      if (cur > best) { best = cur; bestA.set(assign); }
    } else {
      assign[s1] = o1;
      if (s2 >= 0) assign[s2] = o2;
    }
  }
  return { score: best, assign: bestA };
}

function solve(ctx, rng, iters, restarts, start) {
  let best = null;
  for (let r = 0; r < restarts; r++) {
    const res = anneal(ctx, rng, iters, r === 0 ? start : null);
    if (!best || res.score > best.score) best = res;
  }
  return best;
}

function cartesian(lists) {
  return lists.reduce((acc, list) => acc.flatMap((a) => list.map((x) => [...a, x])), [[]]);
}

/**
 * Generate a lineup.
 * @param {object} o
 * @param {object} o.format league format
 * @param {'home'|'away'} o.venue
 * @param {object} o.choices choice slot number -> 'auto'|'doubles'|'singles'|'goalie'
 * @param {Array} o.players selected player objects
 * @param {object} o.overrides per player match overrides { prefs, from, to }
 * @param {number} o.fun 0..100
 * @param {Array} o.lockedGames games (with key, num, type, players) to keep unchanged
 */
export function generateLineup(o) {
  const fun = Math.max(0, Math.min(1, (o.fun ?? 25) / 100));
  const rng = mulberry32(o.seed ?? (Date.now() ^ (Math.random() * 1e9)));
  const lockedGames = o.lockedGames || [];
  const lockedByKey = new Map(lockedGames.map((g) => [g.key, g]));
  const choices = o.choices || {};

  const slots = choiceSlots(o.format);
  const autoNums = new Set();
  const options = slots.map((c) => {
    const lockedType = lockedGames.find((g) => g.num === c.num)?.type;
    if (lockedType) return [lockedType];
    const v = choices[c.num];
    if (isOurs(c.chooser, o.venue) && (!v || v === 'auto')) {
      autoNums.add(c.num);
      return [...GAME_TYPES];
    }
    return [v && v !== 'auto' ? v : 'doubles'];
  });

  const input = {
    players: o.players,
    overrides: o.overrides || {},
    format: o.format,
    fun,
    maxGames: o.maxGames || 0,
    minOne: o.minOne !== false,
    history: o.history || null,
    lockedByKey,
  };

  const combos = cartesian(options);
  const many = combos.length > 1;
  const baseIters = 9000 + 500 * Math.max(10, o.players.length);
  let best = null;
  for (const combo of combos) {
    const resolved = {};
    slots.forEach((c, i) => { resolved[c.num] = combo[i]; });
    const games = expandGames(o.format, resolved, autoNums);
    const ctx = buildContext(games, input, rng);
    const res = solve(ctx, rng, many ? Math.round(baseIters * 0.45) : baseIters, many ? 1 : 3);
    if (!best || res.score > best.res.score) best = { resolved, games, ctx, res };
  }
  if (many) {
    const refined = solve(best.ctx, rng, baseIters, 3, best.res.assign);
    if (refined.score > best.res.score) best.res = refined;
  }

  const { ctx, res } = best;
  const out = best.games.map((g, gi) => {
    const locked = lockedByKey.has(g.key);
    return {
      ...g,
      players: ctx.gameSlots[gi].map((s) => (res.assign[s] >= 0 ? o.players[res.assign[s]].id : null)),
      locked,
    };
  });
  return { games: out, resolved: best.resolved, score: res.score };
}

// ---------- analysis for warnings & feedback ----------

/**
 * Find notable conflicts between a lineup and player preferences.
 * Returns per-game hints, global hints, game counts and the share of conflict-free assignments.
 */
export function analyzeLineup({ games, players, overrides = {}, format, maxGames = 0, minOne = true }) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const prefs = new Map(players.map((p) => [p.id, effectivePrefs(p, overrides[p.id])]));
  const byKey = {};
  const counts = Object.fromEntries(players.map((p) => [p.id, 0]));
  let assignments = 0;
  let conflicted = 0;
  const add = (key, text) => (byKey[key] ||= []).push(text);
  const nm = (id) => byId.get(id)?.name || 'Unbekannt';

  games.forEach((g, gi) => {
    const prev = games[gi - 1];
    const prev2 = games[gi - 2];
    g.players.forEach((pid, r) => {
      if (!pid) { add(g.key, 'Position unbesetzt'); return; }
      assignments += 1;
      if (!byId.has(pid)) { add(g.key, 'Spieler ist heute nicht dabei'); conflicted += 1; return; }
      if (counts[pid] !== undefined) counts[pid] += 1;
      const pr = prefs.get(pid);
      const name = nm(pid);
      let bad = false;
      const av = availability(overrides[pid], format);
      if (g.num < av.from || g.num > av.to) { add(g.key, `${name} ist hier nicht verfügbar`); bad = true; }
      if (g.type === 'doubles') {
        if (r === 0 && pr.position >= 75) { add(g.key, `${name} spielt lieber vorne`); bad = true; }
        if (r === 1 && pr.position <= 25) { add(g.key, `${name} spielt lieber hinten`); bad = true; }
      }
      if (pr[g.type] <= 12) {
        add(g.key, `${name} möchte eigentlich kein ${g.type === 'doubles' ? 'Doppel' : g.type === 'singles' ? 'Einzel' : 'Goalie'}`);
        bad = true;
      }
      const inPrev = prev?.players.includes(pid);
      if (inPrev && prev2?.players.includes(pid) && pr.rest < 70) { add(g.key, `${name}: dritte Partie in Folge`); bad = true; }
      else if (inPrev && pr.rest <= 30) { add(g.key, `${name} hat keine Pause`); bad = true; }
      if (bad) conflicted += 1;
    });
    if (g.type === 'doubles' && g.players[0] && g.players[1]) {
      if (g.players[0] === g.players[1]) add(g.key, `${nm(g.players[0])} ist doppelt eingeteilt`);
      else {
        const a = byId.get(g.players[0]);
        const b = byId.get(g.players[1]);
        if (a && b && chemistry(a, b) <= -0.5) add(g.key, `${a.name} & ${b.name} passen eher nicht zusammen`);
      }
    }
  });

  const global = [];
  if (minOne) {
    const idle = players.filter((p) => counts[p.id] === 0).map((p) => p.name);
    if (idle.length) global.push(`Ohne Einsatz: ${idle.join(', ')}`);
  }
  if (maxGames > 0) {
    const over = players.filter((p) => counts[p.id] > maxGames).map((p) => p.name);
    if (over.length) global.push(`Über dem Limit von ${maxGames} Spielen: ${over.join(', ')}`);
  }
  return {
    byKey,
    global,
    counts,
    conflictFree: assignments ? (assignments - conflicted) / assignments : 1,
  };
}
