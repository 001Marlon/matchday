// Shared UI primitives: escaping, action registry, form controls, sheets and toasts.
import { icon } from './icons.js';

export { icon, rods } from './icons.js';

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const avatar = (name, size = '') => `<span class="avatar ${size}" aria-hidden="true">${esc(initials(name))}</span>`;

export const data = (obj = {}) =>
  Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `data-${k}="${esc(v)}"`)
    .join(' ');

// ---------- action registry & rendering hooks ----------

export const actions = {};
export const on = (map) => Object.assign(actions, map);

let rerenderFn = () => {};
export const setRerender = (fn) => { rerenderFn = fn; };
export const rerender = () => rerenderFn();
export const go = (hash) => { if (location.hash === hash) rerender(); else location.hash = hash; };

// ---------- value descriptions ----------

const band = (v, labels) => {
  if (v <= 10) return labels[0];
  if (v <= 35) return labels[1];
  if (v < 65) return labels[2];
  if (v < 90) return labels[3];
  return labels[4];
};

export const describe = {
  position: (v) => (v === 50 ? 'Flexibel' : v > 50 ? `${v} % vorne` : `${100 - v} % hinten`),
  amount: (v) => band(v, ['Keine', 'Eher wenige', 'Egal', 'Gern', 'Möglichst viele']),
  timing: (v) => band(v, ['Ungern', 'Eher ungern', 'Egal', 'Gern', 'Sehr gern']),
  rest: (v) => band(v, ['Braucht Pausen', 'Lieber mit Pause', 'Egal', 'Am Stück okay', 'Gern am Stück']),
  chem: (v) => (v <= 15 ? 'Passt nicht' : v <= 40 ? 'Eher nicht' : v < 60 ? 'Neutral' : v < 85 ? 'Gutes Duo' : 'Top-Duo'),
  fun: (v) => `${100 - v} / ${v}`,
};

export const positionShort = (v) => (v >= 60 ? `Vorne ${v} %` : v <= 40 ? `Hinten ${100 - v} %` : 'Flexibel');

// ---------- form controls ----------

/** Labeled slider with endpoints and a live value description. */
export function slider({ id, label, value, kind, left, right, change, attrs = {}, bipolar = false, marked = false, hint = '' }) {
  return `
  <div class="slider ${bipolar ? 'slider--bipolar' : ''}">
    <div class="slider-head">
      <label for="${id}">${esc(label)}${marked ? '<span class="mark" title="Für diesen Spieltag angepasst"></span>' : ''}</label>
      <output id="${id}-out" for="${id}">${esc(describe[kind](value))}</output>
    </div>
    <input id="${id}" class="range" type="range" min="0" max="100" step="5" value="${value}" style="--v:${value}"
      data-input="sliderLive" data-kind="${kind}" ${change ? `data-change="${change}"` : ''} ${data(attrs)}>
    <div class="slider-ends"><span>${esc(left)}</span><span>${esc(right)}</span></div>
    ${hint ? `<p class="slider-hint">${esc(hint)}</p>` : ''}
  </div>`;
}

on({
  sliderLive(el) {
    el.style.setProperty('--v', el.value);
    const out = document.getElementById(`${el.id}-out`);
    if (out) out.textContent = describe[el.dataset.kind](Number(el.value));
  },
});

export function segmented({ options, value, action, attrs = {}, label, small = false }) {
  return `<div class="seg ${small ? 'seg--sm' : ''}" role="radiogroup" ${label ? `aria-label="${esc(label)}"` : ''}>
    ${options
      .map(
        (o) => `<button type="button" role="radio" class="seg-btn" aria-checked="${o.value === value}"
          data-action="${action}" data-value="${esc(o.value)}" ${data(attrs)}>${esc(o.label)}</button>`,
      )
      .join('')}
  </div>`;
}

export function toggle({ label, desc = '', checked, action, attrs = {} }) {
  return `<button type="button" class="row row--toggle" role="switch" aria-checked="${!!checked}" data-action="${action}" ${data(attrs)}>
    <span class="row-main"><span class="row-title">${esc(label)}</span>${desc ? `<span class="row-meta">${esc(desc)}</span>` : ''}</span>
    <span class="switch" aria-hidden="true"></span>
  </button>`;
}

export function stepper({ label, desc = '', value, min, max, action, attrs = {}, display }) {
  return `<div class="row row--stepper">
    <span class="row-main"><span class="row-title">${esc(label)}</span>${desc ? `<span class="row-meta">${esc(desc)}</span>` : ''}</span>
    <span class="stepper">
      <button type="button" class="icon-btn" aria-label="Weniger" data-action="${action}" data-delta="-1" ${data(attrs)} ${value <= min ? 'disabled' : ''}>${icon('minus', { size: 18 })}</button>
      <output class="num">${esc(display ? display(value) : value)}</output>
      <button type="button" class="icon-btn" aria-label="Mehr" data-action="${action}" data-delta="1" ${data(attrs)} ${value >= max ? 'disabled' : ''}>${icon('plus', { size: 18 })}</button>
    </span>
  </div>`;
}

export function topbar({ title, sub = '', back = '', actions: right = '' }) {
  return `<header class="topbar">
    ${back ? `<a class="icon-btn topbar-back" href="${back}" aria-label="Zurück">${icon('chevronLeft', { size: 22 })}</a>` : ''}
    <div class="topbar-title">
      <h1>${esc(title)}</h1>
      ${sub ? `<p>${esc(sub)}</p>` : ''}
    </div>
    <div class="topbar-actions">${right}</div>
  </header>`;
}

export const emptyState = ({ title, text, action = '' }) =>
  `<div class="empty"><h2>${esc(title)}</h2><p>${esc(text)}</p>${action}</div>`;

// ---------- bottom sheet ----------

const sheet = { open: false, title: '', render: null, onClose: null, items: null };

function sheetRoot() {
  return document.getElementById('sheet-root');
}

export function openSheet({ title, render, onClose = null }) {
  const wasOpen = sheet.open;
  Object.assign(sheet, { open: true, title, render, onClose });
  const root = sheetRoot();
  root.innerHTML = `
    <div class="sheet-backdrop" data-action="closeSheet"></div>
    <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-grip" aria-hidden="true"></div>
      <header class="sheet-head">
        <h2 id="sheet-title"></h2>
        <button type="button" class="icon-btn" data-action="closeSheet" aria-label="Schließen">${icon('x')}</button>
      </header>
      <div class="sheet-body"></div>
    </div>`;
  renderSheet();
  document.body.classList.add('has-sheet');
  if (!wasOpen) {
    root.classList.remove('is-open');
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('is-open')));
  }
  const focusTarget = root.querySelector('[autofocus]');
  if (focusTarget) setTimeout(() => focusTarget.focus(), 60);
}

export function renderSheet() {
  if (!sheet.open) return;
  const root = sheetRoot();
  const body = root.querySelector('.sheet-body');
  const scroll = body.scrollTop;
  root.querySelector('#sheet-title').textContent = typeof sheet.title === 'function' ? sheet.title() : sheet.title;
  body.innerHTML = sheet.render();
  body.scrollTop = scroll;
}

export function closeSheet() {
  if (!sheet.open) return;
  const cb = sheet.onClose;
  Object.assign(sheet, { open: false, render: null, onClose: null, items: null });
  const root = sheetRoot();
  root.classList.remove('is-open');
  document.body.classList.remove('has-sheet');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  setTimeout(() => { if (!sheet.open) root.innerHTML = ''; }, reduce ? 0 : 220);
  cb?.();
}

export const sheetOpen = () => sheet.open;

/** Simple action list in a sheet. items: [{ label, icon, danger, run }] */
export function menu({ title, items }) {
  sheet.items = items;
  openSheet({
    title,
    render: () => `<div class="list list--plain">${items
      .map(
        (it, i) => `<button type="button" class="row row--menu ${it.danger ? 'is-danger' : ''}" data-action="menuItem" data-index="${i}">
          ${it.icon ? icon(it.icon) : ''}<span class="row-main"><span class="row-title">${esc(it.label)}</span>${it.desc ? `<span class="row-meta">${esc(it.desc)}</span>` : ''}</span>
        </button>`,
      )
      .join('')}</div>`,
  });
  sheet.items = items;
}

export function confirm({ title, text, confirmLabel = 'Bestätigen', danger = false, run }) {
  sheet.items = [{ run }];
  openSheet({
    title,
    render: () => `<p class="sheet-text">${esc(text)}</p>
      <div class="sheet-actions">
        <button type="button" class="btn btn--secondary" data-action="closeSheet">Abbrechen</button>
        <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-action="menuItem" data-index="0">${esc(confirmLabel)}</button>
      </div>`,
  });
  sheet.items = [{ run }];
}

on({
  closeSheet: () => closeSheet(),
  menuItem(el) {
    const item = sheet.items?.[Number(el.dataset.index)];
    closeSheet();
    item?.run?.();
  },
});

// ---------- toast ----------

let toastTimer;
export function toast(message, { tone = 'neutral' } = {}) {
  const root = document.getElementById('toast-root');
  root.innerHTML = `<div class="toast toast--${tone}" role="status">${esc(message)}</div>`;
  clearTimeout(toastTimer);
  requestAnimationFrame(() => root.firstElementChild?.classList.add('is-in'));
  toastTimer = setTimeout(() => {
    root.firstElementChild?.classList.remove('is-in');
    setTimeout(() => { root.innerHTML = ''; }, 200);
  }, 2600);
}
