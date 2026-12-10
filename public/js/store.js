// Client-side state mirror of the server, with optimistic updates and debounced saves.

export const state = {
  loaded: false,
  team: { name: '' },
  players: [],
  format: null,
  matchdays: [],
};

let errorHandler = () => {};
export const onError = (fn) => { errorHandler = fn; };

const timers = new Map();
let inflight = 0;

async function api(method, url, body) {
  inflight += 1;
  try {
    const res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
    if (res.status === 401 && url !== '/api/login') {
      location.replace('/login');
      throw new Error('Bitte anmelden');
    }
    if (!res.ok) {
      let msg = `Fehler ${res.status}`;
      try { msg = (await res.json()).error || msg; } catch { /* ignore */ }
      throw new Error(msg);
    }
    return res.status === 204 ? null : await res.json();
  } finally {
    inflight -= 1;
  }
}

function debounced(key, fn, delay = 350) {
  clearTimeout(timers.get(key));
  timers.set(
    key,
    setTimeout(async () => {
      timers.delete(key);
      try { await fn(); } catch (e) { errorHandler(e); }
    }, delay),
  );
}

export const hasPending = () => timers.size > 0 || inflight > 0;

export async function load() {
  const data = await api('GET', '/api/state');
  state.team = data.team;
  state.players = data.players;
  state.format = data.format;
  state.matchdays = data.matchdays;
  state.auth = !!data.auth;
  state.loaded = true;
}

export const playerById = (id) => state.players.find((p) => p.id === id);
export const sortedPlayers = () => [...state.players].sort((a, b) => a.name.localeCompare(b.name, 'de'));

// ---------- players ----------

export async function createPlayer(name) {
  const player = await api('POST', '/api/players', { name });
  state.players.push(player);
  return player;
}

export function updatePlayer(id, patch) {
  const p = playerById(id);
  if (!p) return;
  if (patch.name !== undefined) p.name = patch.name;
  if (patch.prefs) p.prefs = { ...p.prefs, ...patch.prefs };
  if (patch.chemistry) p.chemistry = patch.chemistry;
  debounced(`player:${id}`, async () => {
    const cur = playerById(id);
    if (cur) await api('PUT', `/api/players/${id}`, { name: cur.name, prefs: cur.prefs, chemistry: cur.chemistry });
  });
}

export async function deletePlayer(id) {
  clearTimeout(timers.get(`player:${id}`));
  timers.delete(`player:${id}`);
  await api('DELETE', `/api/players/${id}`);
  state.players = state.players.filter((p) => p.id !== id);
  for (const p of state.players) delete p.chemistry[id];
}

// ---------- settings ----------

export function updateSettings({ teamName, format }) {
  if (teamName !== undefined) state.team.name = teamName;
  if (format !== undefined) state.format = format;
  debounced('settings', () => api('PUT', '/api/settings', { teamName: state.team.name, format: state.format }), 500);
}

// ---------- matchdays ----------

export async function saveMatchday(md) {
  if (md.id && state.matchdays.some((m) => m.id === md.id)) {
    const saved = await api('PUT', `/api/matchdays/${md.id}`, md);
    state.matchdays = state.matchdays.map((m) => (m.id === saved.id ? saved : m));
    return saved;
  }
  const saved = await api('POST', '/api/matchdays', { ...md, id: undefined });
  state.matchdays.push(saved);
  return saved;
}

export async function deleteMatchday(id) {
  await api('DELETE', `/api/matchdays/${id}`);
  state.matchdays = state.matchdays.filter((m) => m.id !== id);
}

export const matchdaysByDate = () =>
  [...state.matchdays].sort((a, b) => (b.date + b.createdAt).localeCompare(a.date + a.createdAt));

export async function logout() {
  await api('POST', '/api/logout');
  location.replace('/login');
}

export async function importData(json) {
  const data = await api('POST', '/api/import', json);
  Object.assign(state, { team: data.team, players: data.players, format: data.format, matchdays: data.matchdays });
}
