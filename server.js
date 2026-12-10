// Matchday – minimal zero-dependency server.
// Serves the static frontend and a small JSON API backed by a single JSON file.

import http from 'node:http';
import { readFile, writeFile, rename, mkdir, copyFile, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8080;
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'matchday.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const PASSWORD = process.env.MATCHDAY_PASSWORD || '';
const MAX_BODY = 4 * 1024 * 1024;

const PREF_KEYS = ['position', 'early', 'late', 'singles', 'doubles', 'goalie', 'rest'];
const DEFAULT_PREFS = { position: 50, early: 50, late: 50, singles: 50, doubles: 50, goalie: 50, rest: 50 };
const GAME_TYPES = ['doubles', 'singles', 'goalie'];
const SLOT_TYPES = [...GAME_TYPES, 'choice'];

// Placeholder league format until the exact Rookie-Liga rules are entered in the app settings.
const DEFAULT_FORMAT = {
  halves: [
    {
      name: '1. Hälfte',
      slots: [
        { type: 'doubles' }, { type: 'singles' }, { type: 'doubles' }, { type: 'singles' },
        { type: 'choice', chooser: 'home' }, { type: 'choice', chooser: 'home' }, { type: 'doubles' },
      ],
    },
    {
      name: '2. Hälfte',
      slots: [
        { type: 'doubles' }, { type: 'singles' }, { type: 'doubles' }, { type: 'singles' },
        { type: 'choice', chooser: 'away' }, { type: 'choice', chooser: 'away' }, { type: 'doubles' },
      ],
    },
  ],
  maxGamesPerPlayer: 0,
};

// ---------- persistence ----------

let db;
let writeChain = Promise.resolve();

function emptyDb() {
  return { version: 1, team: { name: 'Mein Team' }, players: [], format: structuredClone(DEFAULT_FORMAT), matchdays: [] };
}

async function loadDb() {
  await mkdir(DATA_DIR, { recursive: true });
  if (!existsSync(DB_FILE)) {
    db = emptyDb();
    await persist();
    return;
  }
  const raw = await readFile(DB_FILE, 'utf8');
  db = sanitizeDb(JSON.parse(raw));
  // Keep a copy of the last state the server started with.
  await copyFile(DB_FILE, DB_FILE + '.bak').catch(() => {});
}

function persist() {
  const snapshot = JSON.stringify(db, null, 1);
  writeChain = writeChain
    .then(async () => {
      const tmp = DB_FILE + '.tmp';
      await writeFile(tmp, snapshot);
      await rename(tmp, DB_FILE);
    })
    .catch((err) => console.error('persist failed', err));
  return writeChain;
}

// ---------- sanitizing ----------

const id = () => crypto.randomBytes(8).toString('hex');
const str = (v, max = 80) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
function int(v, min, max, def) {
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function sanitizePrefs(input, base = DEFAULT_PREFS) {
  const out = {};
  for (const k of PREF_KEYS) out[k] = int(input?.[k], 0, 100, base[k] ?? 50);
  return out;
}

function sanitizeChemistry(input) {
  const out = {};
  if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      if (typeof k === 'string' && k.length <= 32) out[k] = int(v, 0, 100, 50);
    }
  }
  return out;
}

function sanitizePlayer(p) {
  return {
    id: str(p?.id, 32) || id(),
    name: str(p?.name, 40) || 'Unbenannt',
    prefs: sanitizePrefs(p?.prefs),
    chemistry: sanitizeChemistry(p?.chemistry),
    createdAt: str(p?.createdAt, 40) || new Date().toISOString(),
  };
}

function sanitizeFormat(f) {
  const halves = Array.isArray(f?.halves) ? f.halves.slice(0, 2) : structuredClone(DEFAULT_FORMAT.halves);
  while (halves.length < 2) halves.push({ name: `${halves.length + 1}. Hälfte`, slots: [] });
  return {
    halves: halves.map((h, i) => ({
      name: str(h?.name, 30) || `${i + 1}. Hälfte`,
      slots: (Array.isArray(h?.slots) ? h.slots : []).slice(0, 30).map((s) => {
        const type = SLOT_TYPES.includes(s?.type) ? s.type : 'doubles';
        return type === 'choice' ? { type, chooser: s?.chooser === 'away' ? 'away' : 'home' } : { type };
      }),
    })),
    maxGamesPerPlayer: int(f?.maxGamesPerPlayer, 0, 40, 0),
  };
}

function sanitizeMatchday(m, existing) {
  const ids = (arr) => (Array.isArray(arr) ? arr.filter((x) => typeof x === 'string').map((x) => x.slice(0, 32)) : []);
  const overrides = {};
  if (m?.overrides && typeof m.overrides === 'object') {
    for (const [pid, o] of Object.entries(m.overrides)) {
      const entry = {};
      if (o?.prefs) {
        entry.prefs = {};
        for (const k of PREF_KEYS) if (o.prefs[k] !== undefined) entry.prefs[k] = int(o.prefs[k], 0, 100, 50);
      }
      if (o?.from !== undefined) entry.from = int(o.from, 1, 99, 1);
      if (o?.to !== undefined) entry.to = int(o.to, 1, 99, 99);
      overrides[pid.slice(0, 32)] = entry;
    }
  }
  const choices = {};
  if (m?.choices && typeof m.choices === 'object') {
    for (const [k, v] of Object.entries(m.choices)) {
      if (['auto', ...GAME_TYPES].includes(v)) choices[String(int(k, 1, 99, 1))] = v;
    }
  }
  const games = (Array.isArray(m?.games) ? m.games : []).slice(0, 80).map((g) => ({
    key: str(g?.key, 8),
    label: str(g?.label, 8),
    num: int(g?.num, 1, 99, 1),
    half: int(g?.half, 0, 1, 0),
    type: GAME_TYPES.includes(g?.type) ? g.type : 'doubles',
    choice: g?.choice === 'home' || g?.choice === 'away' ? g.choice : undefined,
    auto: g?.auto ? true : undefined,
    players: (Array.isArray(g?.players) ? g.players : []).slice(0, 2).map((p) => (typeof p === 'string' ? p.slice(0, 32) : null)),
    locked: !!g?.locked,
  }));
  return {
    id: existing?.id || str(m?.id, 32) || id(),
    date: /^\d{4}-\d{2}-\d{2}$/.test(m?.date) ? m.date : new Date().toISOString().slice(0, 10),
    opponent: str(m?.opponent, 60),
    venue: m?.venue === 'away' ? 'away' : 'home',
    playerIds: ids(m?.playerIds),
    overrides,
    choices,
    fun: int(m?.fun, 0, 100, 25),
    maxGames: int(m?.maxGames, 0, 40, 0),
    minOne: m?.minOne !== false,
    useHistory: m?.useHistory !== false,
    games,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

function sanitizeDb(input) {
  const base = emptyDb();
  return {
    version: 1,
    team: { name: str(input?.team?.name, 40) || base.team.name },
    players: (Array.isArray(input?.players) ? input.players : []).map(sanitizePlayer),
    format: input?.format ? sanitizeFormat(input.format) : base.format,
    matchdays: (Array.isArray(input?.matchdays) ? input.matchdays : []).map((m) => sanitizeMatchday(m, m)),
  };
}

// ---------- http helpers ----------

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'",
};

function send(res, status, body, headers = {}) {
  const isJson = body !== undefined && typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    ...(isJson ? { 'Content-Type': MIME['.json'], 'Cache-Control': 'no-store' } : {}),
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// ---------- password login ----------
// One shared team password. A successful login sets a signed cookie that stays
// valid for a year. The signing key includes the password, so changing the
// password logs every device out.

const SESSION_COOKIE = 'matchday_session';
const SESSION_DAYS = 365;
const PUBLIC_PATHS = new Set(['/login', '/css/app.css', '/js/login.js', '/icon.svg', '/manifest.webmanifest']);
let sessionKey = null;

async function initSessionKey() {
  if (!PASSWORD) return;
  const file = path.join(DATA_DIR, 'session.key');
  let secret = await readFile(file, 'utf8').catch(() => '');
  if (secret.length < 32) {
    secret = crypto.randomBytes(32).toString('hex');
    await writeFile(file, secret, { mode: 0o600 });
  }
  sessionKey = crypto.createHash('sha256').update(secret).update('\0').update(PASSWORD).digest();
}

const sign = (value) => crypto.createHmac('sha256', sessionKey).update(value).digest('base64url');

function readCookie(req, name) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

function hasSession(req) {
  const [exp, mac] = readCookie(req, SESSION_COOKIE).split('.');
  if (!exp || !mac || !/^\d+$/.test(exp) || Number(exp) < Date.now()) return false;
  const a = Buffer.from(mac);
  const b = Buffer.from(sign(exp));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function sessionCookie(req, value, maxAge) {
  const secure = (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

function passwordMatches(input) {
  const a = crypto.createHash('sha256').update(String(input ?? '')).digest();
  const b = crypto.createHash('sha256').update(PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

// Failed logins per client: at most 10 attempts per 15 minutes.
const failures = new Map();
const clientIp = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';

async function handleLogin(req, res) {
  const ip = clientIp(req);
  const now = Date.now();
  const f = failures.get(ip);
  if (f && f.until > now && f.count >= 10) {
    return send(res, 429, { error: 'Zu viele Versuche. Bitte in ein paar Minuten erneut probieren.' });
  }
  const body = await readBody(req);
  if (!passwordMatches(body.password)) {
    const entry = f && f.until > now ? f : { count: 0, until: now + 15 * 60 * 1000 };
    entry.count += 1;
    failures.set(ip, entry);
    await new Promise((r) => setTimeout(r, 400));
    return send(res, 401, { error: 'Falsches Passwort.' });
  }
  failures.delete(ip);
  const exp = String(now + SESSION_DAYS * 24 * 3600 * 1000);
  return send(res, 204, '', { 'Set-Cookie': sessionCookie(req, `${exp}.${sign(exp)}`, SESSION_DAYS * 24 * 3600) });
}

function redirect(res, location) {
  send(res, 302, '', { Location: location, 'Cache-Control': 'no-store' });
}

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep)) return send(res, 403, 'Forbidden');
  let target = file;
  let info = await stat(target).catch(() => null);
  if (!info || !info.isFile()) {
    if (path.extname(rel)) return send(res, 404, 'Not found');
    target = path.join(PUBLIC_DIR, 'index.html');
    info = await stat(target);
  }
  const etag = `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"`;
  if (req.headers['if-none-match'] === etag) return send(res, 304, '');
  const body = await readFile(target);
  send(res, 200, body, {
    'Content-Type': MIME[path.extname(target)] || 'application/octet-stream',
    'Cache-Control': 'no-cache',
    ETag: etag,
  });
}

// ---------- API ----------

function publicState() {
  return { ...db, auth: !!PASSWORD };
}

async function handleApi(req, res, pathname) {
  const m = (re) => pathname.match(re);
  const method = req.method;
  let match;

  if (method === 'GET' && pathname === '/api/state') return send(res, 200, publicState());

  if (method === 'GET' && pathname === '/api/export') {
    const stamp = new Date().toISOString().slice(0, 10);
    return send(res, 200, JSON.stringify(db, null, 2), {
      'Content-Type': MIME['.json'],
      'Content-Disposition': `attachment; filename="matchday-backup-${stamp}.json"`,
      'Cache-Control': 'no-store',
    });
  }

  if (method === 'POST' && pathname === '/api/import') {
    const body = await readBody(req);
    if (!Array.isArray(body?.players) || !Array.isArray(body?.matchdays)) {
      return send(res, 400, { error: 'Keine gültige Matchday-Sicherung.' });
    }
    db = sanitizeDb(body);
    await persist();
    return send(res, 200, publicState());
  }

  if (method === 'PUT' && pathname === '/api/settings') {
    const body = await readBody(req);
    if (body.teamName !== undefined) db.team.name = str(body.teamName, 40) || db.team.name;
    if (body.format !== undefined) db.format = sanitizeFormat(body.format);
    await persist();
    return send(res, 200, { team: db.team, format: db.format });
  }

  if (method === 'POST' && pathname === '/api/players') {
    const body = await readBody(req);
    const name = str(body.name, 40);
    if (!name) return send(res, 400, { error: 'Name fehlt.' });
    const player = sanitizePlayer({ name, prefs: body.prefs });
    player.id = id();
    db.players.push(player);
    await persist();
    return send(res, 201, player);
  }

  if ((match = m(/^\/api\/players\/([\w-]{1,32})$/))) {
    const idx = db.players.findIndex((p) => p.id === match[1]);
    if (idx < 0) return send(res, 404, { error: 'Spieler nicht gefunden.' });
    if (method === 'PUT') {
      const body = await readBody(req);
      const cur = db.players[idx];
      const next = { ...cur };
      if (body.name !== undefined) next.name = str(body.name, 40) || cur.name;
      if (body.prefs !== undefined) next.prefs = sanitizePrefs({ ...cur.prefs, ...body.prefs });
      if (body.chemistry !== undefined) {
        const chem = sanitizeChemistry(body.chemistry);
        delete chem[cur.id];
        next.chemistry = chem;
      }
      db.players[idx] = next;
      await persist();
      return send(res, 200, next);
    }
    if (method === 'DELETE') {
      const [removed] = db.players.splice(idx, 1);
      for (const p of db.players) delete p.chemistry[removed.id];
      await persist();
      return send(res, 204, '');
    }
  }

  if (method === 'POST' && pathname === '/api/matchdays') {
    const body = await readBody(req);
    const md = sanitizeMatchday(body);
    md.id = id();
    db.matchdays.push(md);
    await persist();
    return send(res, 201, md);
  }

  if ((match = m(/^\/api\/matchdays\/([\w-]{1,32})$/))) {
    const idx = db.matchdays.findIndex((x) => x.id === match[1]);
    if (idx < 0) return send(res, 404, { error: 'Spieltag nicht gefunden.' });
    if (method === 'PUT') {
      const body = await readBody(req);
      db.matchdays[idx] = sanitizeMatchday(body, db.matchdays[idx]);
      await persist();
      return send(res, 200, db.matchdays[idx]);
    }
    if (method === 'DELETE') {
      db.matchdays.splice(idx, 1);
      await persist();
      return send(res, 204, '');
    }
  }

  return send(res, 404, { error: 'Unbekannter Endpunkt.' });
}

// ---------- server ----------

await loadDb();
await initSessionKey();

const server = http.createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  try {
    if (pathname === '/healthz') return send(res, 200, 'ok');
    if (PASSWORD) {
      if (req.method === 'POST' && pathname === '/api/login') return await handleLogin(req, res);
      if (req.method === 'POST' && pathname === '/api/logout') {
        return send(res, 204, '', { 'Set-Cookie': sessionCookie(req, '', 0) });
      }
      const loggedIn = hasSession(req);
      if (pathname === '/login') return loggedIn ? redirect(res, '/') : await serveStatic(req, res, '/login.html');
      if (!loggedIn) {
        if (PUBLIC_PATHS.has(pathname)) return await serveStatic(req, res, pathname);
        if (pathname.startsWith('/api/')) return send(res, 401, { error: 'Bitte anmelden.' });
        return redirect(res, '/login');
      }
    } else if (pathname === '/login') {
      return redirect(res, '/');
    }
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
    return await serveStatic(req, res, pathname);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.status ? err.message : 'Serverfehler' });
  }
});

server.listen(PORT, () => console.log(`Matchday läuft auf Port ${PORT} · Daten: ${DB_FILE}`));

const shutdown = () => {
  server.close();
  writeChain.finally(() => process.exit(0));
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
