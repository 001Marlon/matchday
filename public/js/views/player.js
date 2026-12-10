import { state, playerById, sortedPlayers, updatePlayer, deletePlayer } from '../store.js';
import {
  esc, icon, avatar, on, slider, describe, openSheet, closeSheet, go, topbar, emptyState, menu, confirm, toast, rerender,
} from '../ui.js';
import { playerSummary } from './team.js';

/** Definitions of all preference sliders, shared with the matchday override sheet. */
export const PREF_SECTIONS = [
  {
    title: 'Position',
    items: [{ key: 'position', label: 'Spielt im Doppel lieber', kind: 'position', left: 'Hinten', right: 'Vorne' }],
  },
  {
    title: 'Spieltypen',
    items: [
      { key: 'singles', label: 'Einzel', kind: 'amount', left: 'Keine', right: 'Viele' },
      { key: 'doubles', label: 'Doppel', kind: 'amount', left: 'Keine', right: 'Viele' },
      { key: 'goalie', label: 'Goalie', kind: 'amount', left: 'Keine', right: 'Viele' },
    ],
  },
  {
    title: 'Zeitpunkt',
    items: [
      { key: 'early', label: 'Spielt zu Beginn', kind: 'timing', left: 'Ungern', right: 'Gern' },
      { key: 'late', label: 'Spielt zum Ende', kind: 'timing', left: 'Ungern', right: 'Gern' },
    ],
  },
  {
    title: 'Belastung',
    items: [{ key: 'rest', label: 'Spiele direkt hintereinander', kind: 'rest', left: 'Braucht Pause', right: 'Am Stück okay' }],
  },
];

function playerStats(id) {
  let games = 0;
  let days = 0;
  for (const md of state.matchdays) {
    let played = false;
    for (const g of md.games) if (g.players.includes(id)) { games += 1; played = true; }
    if (played) days += 1;
  }
  return { games, days };
}

function chemistryRows(p) {
  const entries = Object.entries(p.chemistry || {})
    .map(([id, v]) => ({ other: playerById(id), v }))
    .filter((e) => e.other)
    .sort((a, b) => b.v - a.v || a.other.name.localeCompare(b.other.name, 'de'));
  const rows = entries
    .map(({ other, v }) => {
      const back = other.chemistry?.[p.id];
      return `<div class="chem">
        <div class="chem-head">
          ${avatar(other.name, 'avatar--sm')}
          <label class="chem-name" for="chem-${esc(other.id)}">${esc(other.name)}</label>
          <output id="chem-${esc(other.id)}-out">${esc(describe.chem(v))}</output>
          <button type="button" class="icon-btn icon-btn--sm" data-action="chemRemove" data-other="${esc(other.id)}" aria-label="${esc(other.name)} entfernen">${icon('x', { size: 16 })}</button>
        </div>
        <input id="chem-${esc(other.id)}" class="range" type="range" min="0" max="100" step="5" value="${v}" style="--v:${v}"
          data-input="sliderLive" data-kind="chem" data-change="chemSet" data-other="${esc(other.id)}" aria-label="Chemie mit ${esc(other.name)}">
        <div class="slider-ends"><span>Lieber nicht</span><span>Top-Duo</span></div>
        ${back !== undefined ? `<p class="chem-back">${esc(other.name)} sieht es so: ${esc(describe.chem(back))}</p>` : ''}
      </div>`;
    })
    .join('');
  const free = state.players.filter((o) => o.id !== p.id && p.chemistry?.[o.id] === undefined).length;
  return `${rows || '<p class="panel-empty">Noch keine Partner eingetragen. Neutral ist der Standard.</p>'}
    ${free ? `<button type="button" class="row row--add" data-action="chemAdd">${icon('plus', { size: 18 })}<span>Partner hinzufügen</span></button>` : ''}`;
}

export function render({ id }) {
  const p = playerById(id);
  if (!p) {
    return `${topbar({ title: 'Spieler', back: '#/team' })}<div class="content">${emptyState({
      title: 'Nicht gefunden',
      text: 'Diesen Spieler gibt es nicht mehr.',
      action: '<a class="btn btn--secondary" href="#/team">Zum Team</a>',
    })}</div>`;
  }
  const st = playerStats(p.id);
  return `${topbar({
    title: p.name,
    back: '#/team',
    actions: `<button type="button" class="icon-btn" data-action="playerMenu" data-id="${esc(p.id)}" aria-label="Weitere Aktionen">${icon('more')}</button>`,
  })}
  <div class="content">
    <div class="profile">
      ${avatar(p.name, 'avatar--lg')}
      <div class="profile-main">
        <p class="profile-summary">${esc(playerSummary(p))}</p>
        <p class="profile-stats">${st.games ? `${st.games} Spiele in ${st.days} ${st.days === 1 ? 'Spieltag' : 'Spieltagen'}` : 'Noch keine gespeicherten Einsätze'}</p>
      </div>
    </div>
    ${PREF_SECTIONS.map(
      (sec) => `<section class="section">
        <h2 class="section-title">${sec.title}</h2>
        <div class="panel">
          ${sec.items
            .map((it) => slider({ id: `pref-${it.key}`, label: it.label, value: p.prefs[it.key], kind: it.kind, left: it.left, right: it.right, change: 'prefSet', attrs: { key: it.key, id: p.id } }))
            .join('')}
        </div>
      </section>`,
    ).join('')}
    <section class="section">
      <h2 class="section-title">Chemie</h2>
      <p class="section-hint">Mit wem harmoniert ${esc(p.name)} im Doppel? Beide Einschätzungen werden gemittelt.</p>
      <div class="panel panel--flush" data-chem="${esc(p.id)}">${chemistryRows(p)}</div>
    </section>
  </div>`;
}

function currentId() {
  return location.hash.split('/')[2];
}

on({
  prefSet(el) {
    updatePlayer(el.dataset.id, { prefs: { [el.dataset.key]: Number(el.value) } });
    const summary = document.querySelector('.profile-summary');
    const p = playerById(el.dataset.id);
    if (summary && p) summary.textContent = playerSummary(p);
  },
  chemSet(el) {
    const p = playerById(currentId());
    if (!p) return;
    updatePlayer(p.id, { chemistry: { ...p.chemistry, [el.dataset.other]: Number(el.value) } });
  },
  chemRemove(el) {
    const p = playerById(currentId());
    if (!p) return;
    const chem = { ...p.chemistry };
    delete chem[el.dataset.other];
    updatePlayer(p.id, { chemistry: chem });
    rerender();
  },
  chemAdd() {
    const p = playerById(currentId());
    if (!p) return;
    openSheet({
      title: 'Partner hinzufügen',
      render: () => {
        const others = sortedPlayers().filter((o) => o.id !== p.id && p.chemistry?.[o.id] === undefined);
        return `<div class="list list--plain">${others
          .map((o) => `<button type="button" class="row" data-action="chemPick" data-other="${esc(o.id)}">${avatar(o.name)}<span class="row-main"><span class="row-title">${esc(o.name)}</span></span>${icon('plus', { size: 18, cls: 'chev' })}</button>`)
          .join('')}</div>`;
      },
    });
  },
  chemPick(el) {
    const p = playerById(currentId());
    if (!p) return;
    updatePlayer(p.id, { chemistry: { ...p.chemistry, [el.dataset.other]: 75 } });
    closeSheet();
    rerender();
  },
  playerMenu(el) {
    const p = playerById(el.dataset.id);
    if (!p) return;
    menu({
      title: p.name,
      items: [
        { label: 'Umbenennen', icon: 'pencil', run: () => renameSheet(p) },
        {
          label: 'Spieler löschen',
          icon: 'trash',
          danger: true,
          run: () =>
            confirm({
              title: `${p.name} löschen?`,
              text: 'Profil und Chemie-Einträge werden entfernt. Gespeicherte Spieltage bleiben erhalten.',
              confirmLabel: 'Löschen',
              danger: true,
              run: async () => {
                try {
                  await deletePlayer(p.id);
                  go('#/team');
                  toast(`${p.name} gelöscht`);
                } catch (e) {
                  toast(e.message, { tone: 'error' });
                }
              },
            }),
        },
      ],
    });
  },
  renamePlayer(form) {
    const name = form.name.value.trim();
    if (!name) return;
    updatePlayer(form.dataset.id, { name });
    closeSheet();
    rerender();
  },
});

function renameSheet(p) {
  openSheet({
    title: 'Umbenennen',
    render: () => `<form class="form" data-submit="renamePlayer" data-id="${esc(p.id)}" autocomplete="off">
      <label class="field"><span class="field-label">Name</span>
        <input class="input" name="name" maxlength="40" required autofocus enterkeyhint="done" value="${esc(p.name)}"></label>
      <div class="sheet-actions">
        <button type="button" class="btn btn--secondary" data-action="closeSheet">Abbrechen</button>
        <button type="submit" class="btn btn--primary">Speichern</button>
      </div>
    </form>`,
  });
}

