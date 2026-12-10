import { state, load, onError, hasPending } from './store.js';
import { actions, setRerender, icon, toast, sheetOpen, closeSheet, renderSheet, esc } from './ui.js';
import * as team from './views/team.js';
import * as player from './views/player.js';
import * as matchday from './views/matchday.js';
import * as stats from './views/stats.js';
import * as settings from './views/settings.js';

const view = document.getElementById('view');
const nav = document.getElementById('nav');

const NAV = [
  { key: 'team', label: 'Team', icon: 'users' },
  { key: 'matchday', label: 'Spieltag', icon: 'matchday' },
  { key: 'stats', label: 'Statistik', icon: 'stats' },
];

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const [section = 'matchday', id] = parts;
  if (section === 'team' && id) return { section: 'team', page: player, params: { id } };
  if (section === 'team') return { section: 'team', page: team, params: {} };
  if (section === 'settings') return { section: 'team', page: settings, params: {} };
  if (section === 'stats' && id) return { section: 'stats', page: { render: stats.renderDetail }, params: { id } };
  if (section === 'stats') return { section: 'stats', page: stats, params: {} };
  return { section: 'matchday', page: matchday, params: {} };
}

function renderNav(active) {
  nav.innerHTML = `<ul>${NAV.map(
    (n) => `<li><a href="#/${n.key}" class="nav-item ${n.key === active ? 'is-active' : ''}" ${n.key === active ? 'aria-current="page"' : ''}>
      ${icon(n.icon, { size: 22 })}<span>${n.label}</span></a></li>`,
  ).join('')}</ul>`;
}

let lastHash = null;

function render() {
  if (!state.loaded) return;
  const route = parseRoute();
  const sameRoute = lastHash === location.hash;
  const scroll = window.scrollY;
  view.innerHTML = route.page.render(route.params);
  document.body.dataset.section = route.section;
  document.body.classList.toggle('has-actionbar', !!view.querySelector('.actionbar'));
  renderNav(route.section);
  if (sameRoute) window.scrollTo(0, scroll);
  else window.scrollTo(0, 0);
  lastHash = location.hash;
  renderSheet();
}

setRerender(render);

// ---------- event delegation ----------

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el || el.disabled) return;
  const fn = actions[el.dataset.action];
  if (fn) fn(el, e);
});
document.addEventListener('input', (e) => {
  const el = e.target.closest('[data-input]');
  if (el) actions[el.dataset.input]?.(el, e);
});
document.addEventListener('change', (e) => {
  const el = e.target.closest('[data-change]');
  if (el) actions[el.dataset.change]?.(el, e);
});
document.addEventListener('submit', (e) => {
  const form = e.target.closest('form[data-submit]');
  if (!form) return;
  e.preventDefault();
  actions[form.dataset.submit]?.(form, e);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && sheetOpen()) closeSheet();
});

window.addEventListener('hashchange', () => {
  if (sheetOpen()) closeSheet();
  render();
});

onError((e) => toast(`Nicht gespeichert: ${e.message}`, { tone: 'error' }));

// Pick up changes made by teammates when the app comes back to the foreground.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !state.loaded || hasPending() || sheetOpen()) return;
  if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  try {
    await load();
    render();
  } catch { /* offline – keep current state */ }
});

async function start() {
  try {
    await load();
    render();
  } catch (e) {
    view.innerHTML = `<div class="content"><div class="empty"><h2>Keine Verbindung</h2><p>${esc(e.message)}</p>
      <button type="button" class="btn btn--primary" onclick="location.reload()">Erneut versuchen</button></div></div>`;
  }
}

start();
