// Shared rendering of a lineup (used in Matchday and in the Statistics detail view).
import { esc, icon, rods } from '../ui.js';
import { TYPE_LABEL } from '../format.js';

const ROLE = ['hinten', 'vorne'];

function slotMode(type, idx) {
  if (type === 'doubles') return idx === 0 ? 'back' : 'front';
  return type === 'goalie' ? 'goalie' : 'all';
}

export function renderLineup(games, { nameOf, halves, editable = false, analysis = null, swapFrom = null }) {
  const byHalf = [[], []];
  for (const g of games) (byHalf[g.half] || byHalf[0]).push(g);
  return byHalf
    .map((list, h) => {
      if (!list.length) return '';
      return `<section class="half">
        <h3 class="half-title"><span>${esc(halves?.[h] || `${h + 1}. Hälfte`)}</span><span class="half-count">${list.length} Spiele</span></h3>
        <ol class="games">${list.map((g) => renderGame(g, { nameOf, editable, analysis, swapFrom })).join('')}</ol>
      </section>`;
    })
    .join('');
}

function renderGame(g, { nameOf, editable, analysis, swapFrom }) {
  const warns = analysis?.byKey?.[g.key] || [];
  const tag = g.choice ? `<span class="game-tag">Wahl ${g.choice === 'home' ? 'Heim' : 'Gast'}${g.auto ? ' · auto' : ''}</span>` : '';
  const lock = editable
    ? `<button type="button" class="icon-btn icon-btn--sm lock ${g.locked ? 'is-on' : ''}" data-action="toggleLock" data-key="${esc(g.key)}"
        aria-pressed="${g.locked}" aria-label="${g.locked ? 'Spiel entsperren' : 'Spiel sperren'}" title="${g.locked ? 'Gesperrt: bleibt beim Neu-Generieren' : 'Sperren'}">${icon(g.locked ? 'lock' : 'unlock', { size: 16 })}</button>`
    : '';
  const slots = g.players
    .map((pid, i) => {
      const mode = slotMode(g.type, i);
      const name = pid ? nameOf(pid) : 'Unbesetzt';
      const role = g.type === 'doubles' ? `<span class="slot-role">${ROLE[i]}</span>` : '';
      const inner = `${rods(mode)}<span class="slot-name ${pid ? '' : 'is-empty'}">${esc(name)}</span>${role}`;
      if (!editable) return `<div class="slot">${inner}</div>`;
      const isSource = swapFrom && swapFrom.key === g.key && swapFrom.idx === i;
      return `<button type="button" class="slot slot--edit ${isSource ? 'is-source' : ''}" data-action="pickSlot" data-key="${esc(g.key)}" data-idx="${i}">${inner}</button>`;
    })
    .join('');
  return `<li class="game game--${g.type} ${g.locked ? 'is-locked' : ''}" data-game="${esc(g.key)}">
    <div class="game-no">${esc(g.label)}</div>
    <div class="game-main">
      <div class="game-head"><span class="game-type">${TYPE_LABEL[g.type]}</span>${tag}</div>
      <div class="slots">${slots}</div>
      ${warns.length ? `<ul class="game-warn">${warns.map((w) => `<li>${icon('alert', { size: 14 })}<span>${esc(w)}</span></li>`).join('')}</ul>` : ''}
    </div>
    ${lock ? `<div class="game-side">${lock}</div>` : ''}
  </li>`;
}

export function renderTally(players, counts) {
  return `<div class="tally">${players
    .map((p) => `<span class="tally-item ${counts[p.id] ? '' : 'is-zero'}"><span>${esc(p.name)}</span><b>${counts[p.id] || 0}</b></span>`)
    .join('')}</div>`;
}
