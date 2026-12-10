// Match format helpers: turn the configurable league format into a concrete list of games.

export const TYPE_LABEL = { doubles: 'Doppel', singles: 'Einzel', goalie: 'Goalie', choice: 'Wahlspiel' };
export const TYPE_SHORT = { doubles: 'D', singles: 'E', goalie: 'G', choice: 'W' };
export const TYPE_SIZE = { doubles: 2, singles: 1, goalie: 1 };
export const GAME_TYPES = ['doubles', 'singles', 'goalie'];
export const CHOICE_LABEL = { auto: 'Auto', doubles: 'Doppel', singles: '2× Einzel', goalie: '2× Goalie' };

export const PREF_KEYS = ['position', 'early', 'late', 'singles', 'doubles', 'goalie', 'rest'];
export const DEFAULT_PREFS = { position: 50, early: 50, late: 50, singles: 50, doubles: 50, goalie: 50, rest: 50 };

/** Flat list of template slots with their running number (as on the league sheet). */
export function numberedSlots(format) {
  const out = [];
  let num = 0;
  format.halves.forEach((h, half) => {
    h.slots.forEach((s) => {
      num += 1;
      out.push({ ...s, num, half });
    });
  });
  return out;
}

export const totalSlots = (format) => format.halves.reduce((n, h) => n + h.slots.length, 0);

export function halfRange(format, half) {
  const first = format.halves[0].slots.length;
  return half === 0 ? { from: 1, to: Math.max(1, first) } : { from: first + 1, to: totalSlots(format) };
}

/** Is a choice slot decided by our team, given whether we play at home? */
export const isOurs = (chooser, venue) => (chooser === 'home') === (venue === 'home');

export const choiceSlots = (format) => numberedSlots(format).filter((s) => s.type === 'choice');

const pad = (n) => String(n).padStart(2, '0');

/**
 * Expand the template into concrete games. `resolved` maps choice slot numbers to
 * 'doubles' | 'singles' | 'goalie'. A choice resolved to singles/goalie yields two games (a/b).
 */
export function expandGames(format, resolved = {}, autoNums = new Set()) {
  const games = [];
  for (const s of numberedSlots(format)) {
    if (s.type !== 'choice') {
      games.push({ key: String(s.num), label: pad(s.num), num: s.num, half: s.half, type: s.type });
      continue;
    }
    const type = resolved[s.num] || 'doubles';
    const extra = { choice: s.chooser, ...(autoNums.has(s.num) ? { auto: true } : {}) };
    if (type === 'doubles') {
      games.push({ key: String(s.num), label: pad(s.num), num: s.num, half: s.half, type, ...extra });
    } else {
      for (const suffix of ['a', 'b']) {
        games.push({ key: `${s.num}${suffix}`, label: `${pad(s.num)}${suffix}`, num: s.num, half: s.half, type, ...extra });
      }
    }
  }
  return games;
}

export function countTypes(games) {
  const c = { doubles: 0, singles: 0, goalie: 0, assignments: 0 };
  for (const g of games) {
    c[g.type] += 1;
    c.assignments += TYPE_SIZE[g.type];
  }
  return c;
}

export function effectivePrefs(player, override) {
  return { ...DEFAULT_PREFS, ...player.prefs, ...(override?.prefs || {}) };
}

export function availability(override, format) {
  const total = totalSlots(format);
  const from = Math.max(1, Math.min(total, override?.from ?? 1));
  const to = Math.max(from, Math.min(total, override?.to ?? total));
  return { from, to, full: from === 1 && to === total };
}

/** Symmetric chemistry between two players in [-1, 1]; 0 = neutral. */
export function chemistry(a, b) {
  const vals = [];
  if (a?.chemistry?.[b.id] !== undefined) vals.push(a.chemistry[b.id]);
  if (b?.chemistry?.[a.id] !== undefined) vals.push(b.chemistry[a.id]);
  if (!vals.length) return 0;
  return (vals.reduce((x, y) => x + y, 0) / vals.length - 50) / 50;
}

// ---------- dates & text ----------

const WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export function formatDate(iso, { weekday = false, year = true } = {}) {
  if (!iso) return '';
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const base = `${pad(d)}.${pad(m)}.${year ? y : ''}`;
  return weekday ? `${WEEKDAYS[date.getDay()]}, ${base}` : base;
}

export function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function matchTitle(md) {
  return md.opponent ? `vs. ${md.opponent}` : 'Spieltag';
}

/** Plain-text lineup for sharing in a group chat. */
export function shareText(md, nameOf, format) {
  const lines = [];
  lines.push(`${matchTitle(md)} · ${formatDate(md.date, { weekday: true })} · ${md.venue === 'home' ? 'Heim' : 'Auswärts'}`);
  const halves = format?.halves?.map((h) => h.name) || ['1. Hälfte', '2. Hälfte'];
  let lastHalf = -1;
  for (const g of md.games) {
    if (g.half !== lastHalf) {
      lines.push('', halves[g.half] || `${g.half + 1}. Hälfte`);
      lastHalf = g.half;
    }
    const names = g.players.map((p) => (p ? nameOf(p) : '–'));
    let who;
    if (g.type === 'doubles') who = `${names[0]} (hinten) / ${names[1]} (vorne)`;
    else who = names[0];
    lines.push(`${g.label}  ${TYPE_LABEL[g.type].padEnd(7)}${who}`);
  }
  return lines.join('\n');
}
