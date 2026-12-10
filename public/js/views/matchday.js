import { state, sortedPlayers, playerById, saveMatchday, matchdaysByDate } from '../store.js';
import {
  esc, icon, avatar, on, slider, segmented, toggle, stepper, topbar, emptyState, openSheet, closeSheet, renderSheet,
  rerender, go, menu, confirm, toast, actions,
} from '../ui.js';
import {
  CHOICE_LABEL, GAME_TYPES, TYPE_LABEL, choiceSlots, isOurs, expandGames, countTypes, totalSlots, halfRange,
  availability, effectivePrefs, formatDate, todayIso, matchTitle, shareText,
} from '../format.js';
import { generateLineup, analyzeLineup, pairHistory, factorWeights } from '../optimizer.js';
import { PREF_SECTIONS } from './player.js';
import { renderLineup, renderTally } from './lineup.js';

const STORAGE_KEY = 'matchday.draft.v1';
const STEPS = ['Spieler', 'Spiel', 'Modus', 'Aufstellung'];

let draft = readDraft();
const ui = { generating: false, swapFrom: null, fresh: false };

function readDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function persist() {
  try {
    if (draft) localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* storage unavailable – draft lives in memory only */ }
}

function newDraft() {
  return {
    id: null,
    step: 0,
    date: todayIso(),
    opponent: '',
    venue: 'home',
    playerIds: [],
    overrides: {},
    choices: {},
    fun: 25,
    maxGames: state.format?.maxGamesPerPlayer || 0,
    minOne: true,
    useHistory: true,
    lineup: null,
    dirty: false,
  };
}

/** Apply a change to the draft. */
function update(fn, { render = true, dirty = true } = {}) {
  fn(draft);
  if (dirty) draft.dirty = true;
  persist();
  if (render) rerender();
}

const selected = () => sortedPlayers().filter((p) => draft.playerIds.includes(p.id));
const nameOf = (id) => playerById(id)?.name || 'Ehemalig';

/** Load a saved matchday into the workflow for editing. */
export function editMatchday(md) {
  draft = {
    id: md.id,
    step: 3,
    date: md.date,
    opponent: md.opponent,
    venue: md.venue,
    playerIds: [...md.playerIds],
    overrides: structuredClone(md.overrides || {}),
    choices: { ...(md.choices || {}) },
    fun: md.fun,
    maxGames: md.maxGames,
    minOne: md.minOne,
    useHistory: md.useHistory,
    lineup: { games: structuredClone(md.games) },
    dirty: false,
  };
  ui.swapFrom = null;
  persist();
  go('#/matchday');
}

export const draftHasUnsaved = () => !!(draft && draft.dirty && (draft.lineup || draft.playerIds.length));

// ---------- render ----------

export function render() {
  if (!draft) return renderStart();
  draft.playerIds = draft.playerIds.filter((id) => playerById(id));
  const step = draft.step;
  return `<div class="sticky-head">${topbar({
    title: 'Spieltag',
    sub: draftSub(),
    actions: `<button type="button" class="icon-btn" data-action="mdMenu" aria-label="Spieltag-Optionen">${icon('more')}</button>`,
  })}
  ${renderStepper(step)}</div>
  <div class="content content--steps">
    ${[renderPlayers, renderConfig, renderMode, renderResult][step]()}
  </div>
  ${renderActionbar(step)}`;
}

const draftSub = () => [draft.opponent ? matchTitle(draft) : '', formatDate(draft.date, { weekday: true })].filter(Boolean).join(' · ');

function renderStart() {
  const recent = matchdaysByDate().slice(0, 3);
  const enough = state.players.length >= 2;
  return `${topbar({ title: 'Spieltag' })}
  <div class="content">
    <div class="start">
      <h2>Nächster Spieltag</h2>
      <p>Spieler auswählen, Wahlspiele festlegen und eine Aufstellung vorschlagen lassen.</p>
      ${enough
        ? `<button type="button" class="btn btn--primary btn--lg" data-action="mdNew">${icon('play', { size: 18 })}<span>Spieltag vorbereiten</span></button>`
        : `<a class="btn btn--secondary btn--lg" href="#/team">${icon('userPlus', { size: 18 })}<span>Erst Spieler anlegen</span></a>`}
    </div>
    ${recent.length ? `<section class="section">
      <h2 class="section-title">Zuletzt</h2>
      <div class="list">${recent.map(mdRow).join('')}</div>
    </section>` : ''}
  </div>`;
}

export function mdRow(md) {
  return `<a class="row row--link" href="#/stats/${esc(md.id)}">
    <span class="date-chip"><b>${esc(formatDate(md.date, { year: false }).slice(0, 5))}</b><span>${esc(md.date.slice(0, 4))}</span></span>
    <span class="row-main">
      <span class="row-title">${esc(matchTitle(md))}</span>
      <span class="row-meta">${md.venue === 'home' ? 'Heim' : 'Auswärts'} · ${md.games.length} Spiele · ${md.playerIds.length} Spieler</span>
    </span>
    ${icon('chevronRight', { size: 18, cls: 'chev' })}
  </a>`;
}

function maxReachable() {
  if (draft.playerIds.length < 2) return 0;
  return draft.lineup ? 3 : 2;
}

function renderStepper(step) {
  const reach = maxReachable();
  return `<nav class="steps" aria-label="Fortschritt">
    <ol>${STEPS.map((label, i) => {
      const state_ = i === step ? 'is-current' : i < step ? 'is-done' : '';
      const disabled = i > reach ? 'disabled' : '';
      return `<li><button type="button" class="step ${state_}" data-action="mdStep" data-step="${i}" ${disabled} ${i === step ? 'aria-current="step"' : ''}>
        <span class="step-no">${i + 1}</span><span class="step-label">${label}</span></button></li>`;
    }).join('')}</ol>
  </nav>`;
}

// Step 1 — players

function overrideSummary(o) {
  if (!o) return '';
  const parts = [];
  const av = availability(o, state.format);
  if (!av.full) {
    const h0 = halfRange(state.format, 0);
    const h1 = halfRange(state.format, 1);
    if (av.from === h0.from && av.to === h0.to) parts.push('nur 1. Hälfte');
    else if (av.from === h1.from && av.to === h1.to) parts.push('nur 2. Hälfte');
    else parts.push(`Spiel ${av.from}–${av.to}`);
  }
  const n = Object.keys(o.prefs || {}).length;
  if (n) parts.push(`${n} ${n === 1 ? 'Wert' : 'Werte'} angepasst`);
  return parts.join(' · ');
}

function renderPlayers() {
  const players = sortedPlayers();
  if (!players.length) {
    return emptyState({ title: 'Kein Team', text: 'Lege zuerst Spieler im Team an.', action: '<a class="btn btn--secondary" href="#/team">Zum Team</a>' });
  }
  const allOn = draft.playerIds.length === players.length;
  return `<section class="section section--first">
    <div class="section-row">
      <h2 class="section-title">Wer spielt mit?</h2>
      <button type="button" class="link-btn" data-action="mdSelectAll">${allOn ? 'Keine' : 'Alle'}</button>
    </div>
    <div class="list">
      ${players
        .map((p) => {
          const on_ = draft.playerIds.includes(p.id);
          const o = draft.overrides[p.id];
          const summary = on_ ? overrideSummary(o) : '';
          return `<div class="row row--select ${on_ ? 'is-selected' : ''}">
            <button type="button" class="select-hit" role="checkbox" aria-checked="${on_}" data-action="mdToggle" data-id="${esc(p.id)}">
              <span class="check" aria-hidden="true">${icon('check', { size: 16 })}</span>
              <span class="row-main">
                <span class="row-title">${esc(p.name)}</span>
                ${summary ? `<span class="row-meta row-meta--accent">${esc(summary)}</span>` : ''}
              </span>
            </button>
            ${on_ ? `<button type="button" class="icon-btn ${summary ? 'has-dot' : ''}" data-action="mdAdjust" data-id="${esc(p.id)}" aria-label="${esc(p.name)} für diesen Spieltag anpassen">${icon('sliders')}</button>` : ''}
          </div>`;
        })
        .join('')}
    </div>
  </section>`;
}

// Step 2 — configuration

function plannedGames() {
  const resolved = {};
  const autoNums = new Set();
  for (const c of choiceSlots(state.format)) {
    const v = draft.choices[c.num];
    const ours = isOurs(c.chooser, draft.venue);
    if (ours && (!v || v === 'auto')) autoNums.add(c.num);
    resolved[c.num] = v && v !== 'auto' ? v : 'doubles';
  }
  return { games: expandGames(state.format, resolved, autoNums), autoNums };
}

function renderConfig() {
  const slots = choiceSlots(state.format);
  const halves = state.format.halves.map((h) => h.name);
  const { games, autoNums } = plannedGames();
  const c = countTypes(games);
  const per = draft.playerIds.length ? (c.assignments / draft.playerIds.length).toFixed(1).replace('.', ',') : '–';
  const choiceRows = slots
    .map((s) => {
      const ours = isOurs(s.chooser, draft.venue);
      const value = draft.choices[s.num] || (ours ? 'auto' : 'doubles');
      const opts = (ours ? ['auto', ...GAME_TYPES] : GAME_TYPES).map((v) => ({ value: v, label: CHOICE_LABEL[v] }));
      return `<div class="choice">
        <div class="choice-head">
          <span class="game-no game-no--inline">${String(s.num).padStart(2, '0')}</span>
          <span class="row-main"><span class="row-title">${esc(halves[s.half])} · Wahl ${s.chooser === 'home' ? 'Heim' : 'Gast'}</span>
          <span class="row-meta">${ours ? 'Ihr entscheidet' : 'Der Gegner entscheidet'}</span></span>
        </div>
        ${segmented({ options: opts, value, action: 'mdChoice', attrs: { num: s.num }, label: `Wahlspiel ${s.num}`, small: true })}
      </div>`;
    })
    .join('');
  return `<section class="section section--first">
    <h2 class="section-title">Begegnung</h2>
    <div class="panel">
      <label class="field">
        <span class="field-label">Gegner</span>
        <input class="input" type="text" maxlength="60" value="${esc(draft.opponent)}" placeholder="Name der Gegner" data-input="mdField" data-field="opponent" autocomplete="off" enterkeyhint="done">
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field-label">Datum</span>
          <input class="input" type="date" value="${esc(draft.date)}" data-change="mdField" data-field="date">
        </label>
        <div class="field">
          <span class="field-label" id="venue-label">Wir spielen</span>
          ${segmented({ options: [{ value: 'home', label: 'Heim' }, { value: 'away', label: 'Auswärts' }], value: draft.venue, action: 'mdVenue', label: 'Heim oder Auswärts' })}
        </div>
      </div>
    </div>
  </section>
  <section class="section">
    <h2 class="section-title">Wahlspiele</h2>
    ${slots.length
      ? `<p class="section-hint">Ein Wahlspiel wird als ein Doppel, zwei Einzel oder zwei Goalie gespielt. Bei <b>Auto</b> wählt die Aufstellung die beste Variante.</p>
        <div class="panel panel--flush">${choiceRows}</div>`
      : '<p class="section-hint">Euer Spielformat enthält keine Wahlspiele.</p>'}
    <p class="plan-summary">
      <span>${games.length} Spiele</span><span>${c.doubles} Doppel</span><span>${c.singles} Einzel</span><span>${c.goalie} Goalie</span><span>⌀ ${per} pro Person</span>
    </p>
    ${autoNums.size ? '<p class="section-hint">Bei Auto-Wahlspielen ist als Annahme Doppel gezählt.</p>' : ''}
  </section>
  <section class="section">
    <h2 class="section-title">Regeln</h2>
    <div class="panel panel--flush">
      ${stepper({ label: 'Max. Spiele pro Person', desc: 'Harte Obergrenze für diesen Spieltag', value: draft.maxGames, min: 0, max: 20, action: 'mdMaxGames', display: (v) => (v ? v : 'Kein Limit') })}
      ${toggle({ label: 'Alle spielen mindestens einmal', desc: 'Niemand bleibt den ganzen Abend auf der Bank', checked: draft.minOne, action: 'mdMinOne' })}
    </div>
    <a class="link-btn link-btn--block" href="#/settings">${icon('settings', { size: 16 })}<span>Spielformat bearbeiten</span></a>
  </section>`;
}

// Step 3 — optimization mode

function funMode(v) {
  if (v <= 15) return { title: 'Bestmöglich', text: 'Strikt nach Position, Vorlieben und Chemie. Eingespielte Duos spielen so oft wie sinnvoll.' };
  if (v <= 40) return { title: 'Leistungsorientiert', text: 'Vorlieben haben Vorrang. Kleine Variationen sind erlaubt, wenn sie kaum etwas kosten.' };
  if (v <= 60) return { title: 'Ausgewogen', text: 'Gute Passung, aber Doppel und Spieltypen werden spürbar durchgemischt.' };
  if (v <= 85) return { title: 'Abwechslungsreich', text: 'Möglichst viele verschiedene Doppel und Spieltypen. Vorlieben zählen weniger.' };
  return { title: 'Maximale Rotation', text: 'Alle spielen mit möglichst vielen anderen und probieren alles aus. Spaß vor Ergebnis.' };
}

function factorBars(fun) {
  return factorWeights(fun / 100)
    .map((f) => `<li><span>${esc(f.label)}</span><span class="bar"><span data-factor="${f.key}" style="width:${Math.round(f.value * 100)}%"></span></span></li>`)
    .join('');
}

function renderMode() {
  const m = funMode(draft.fun);
  const hist = state.matchdays.filter((x) => x.id !== draft.id).length;
  return `<section class="section section--first">
    <h2 class="section-title">Worauf kommt es heute an?</h2>
    <div class="panel balance">
      <div class="balance-head">
        <div>
          <p class="balance-title" id="fun-title">${esc(m.title)}</p>
          <p class="balance-text" id="fun-text">${esc(m.text)}</p>
        </div>
      </div>
      <input id="fun" class="range range--lg" type="range" min="0" max="100" step="5" value="${draft.fun}" style="--v:${draft.fun}"
        data-input="mdFunLive" data-change="mdFun" aria-label="Ernst oder Spaß" aria-valuetext="${esc(m.title)}">
      <div class="slider-ends slider-ends--strong"><span>Ernst</span><span>Spaß</span></div>
      <ul class="factors" aria-label="Gewichtung">${factorBars(draft.fun)}</ul>
    </div>
  </section>
  <section class="section">
    <div class="panel panel--flush">
      ${toggle({
        label: 'Frühere Spieltage berücksichtigen',
        desc: hist ? `Doppel aus ${hist} gespeicherten Spieltagen werden seltener wiederholt` : 'Noch keine gespeicherten Spieltage',
        checked: draft.useHistory,
        action: 'mdHistory',
      })}
    </div>
  </section>`;
}

// Step 4 — result

function analysis() {
  return analyzeLineup({
    games: draft.lineup.games,
    players: selected(),
    overrides: draft.overrides,
    format: state.format,
    maxGames: draft.maxGames,
    minOne: draft.minOne,
  });
}

function renderResult() {
  if (!draft.lineup) return emptyState({ title: 'Noch keine Aufstellung', text: 'Gehe zu „Modus“ und erstelle eine Aufstellung.' });
  const a = analysis();
  const games = draft.lineup.games;
  const c = countTypes(games);
  const pct = Math.round(a.conflictFree * 100);
  const lockedCount = games.filter((g) => g.locked).length;
  return `<div class="lineup ${ui.fresh ? 'is-fresh' : ''}">
    <div class="lineup-head">
      <div class="row-main">
        <span class="row-title">${esc(matchTitle(draft))}</span>
        <span class="row-meta">${draft.venue === 'home' ? 'Heim' : 'Auswärts'} · ${games.length} Spiele · ${c.assignments} Einsätze${lockedCount ? ` · ${lockedCount} gesperrt` : ''}</span>
      </div>
      <div class="fit ${pct < 80 ? 'is-low' : ''}" title="Anteil der Einsätze ohne Konflikt mit den Vorlieben"><b>${pct} %</b><span>passend</span></div>
    </div>
    ${renderTally(selected(), a.counts)}
    ${a.global.length ? `<ul class="notice">${a.global.map((g) => `<li>${icon('alert', { size: 14 })}<span>${esc(g)}</span></li>`).join('')}</ul>` : ''}
    ${renderLineup(games, { nameOf, halves: state.format.halves.map((h) => h.name), editable: true, analysis: a, swapFrom: ui.swapFrom })}
  </div>`;
}

function swapSourcePlayer() {
  const g = findGame(ui.swapFrom?.key);
  return g?.players[ui.swapFrom.idx];
}

const findGame = (key) => draft?.lineup?.games.find((g) => g.key === key);

// ---------- action bar ----------

function renderActionbar(step) {
  const n = draft.playerIds.length;
  let left = '';
  let right = '';
  if (step === 0) {
    left = `<span class="actionbar-info"><b>${n}</b> ausgewählt</span>`;
    right = `<button type="button" class="btn btn--primary" data-action="mdNext" ${n < 2 ? 'disabled' : ''}>Weiter${icon('arrowRight', { size: 18 })}</button>`;
  } else if (step === 1) {
    left = `<button type="button" class="btn btn--ghost" data-action="mdBack">${icon('chevronLeft', { size: 18 })}Zurück</button>`;
    right = `<button type="button" class="btn btn--primary" data-action="mdNext">Weiter${icon('arrowRight', { size: 18 })}</button>`;
  } else if (step === 2) {
    left = `<button type="button" class="btn btn--ghost" data-action="mdBack">${icon('chevronLeft', { size: 18 })}Zurück</button>`;
    right = `<button type="button" class="btn btn--primary btn--wide ${ui.generating ? 'is-busy' : ''}" data-action="mdGenerate" ${ui.generating ? 'disabled' : ''}>
      ${ui.generating ? '<span class="spinner" aria-hidden="true"></span>Erstelle …' : `${draft.lineup ? 'Neu erstellen' : 'Aufstellung erstellen'}`}</button>`;
  } else if (ui.swapFrom) {
    left = `<span class="swaphint" role="status">${icon('swap', { size: 18 })}<span>Tippe auf den Einsatz, der mit <b>${esc(nameOf(swapSourcePlayer()))}</b> tauschen soll.</span></span>`;
    right = `<button type="button" class="btn btn--secondary" data-action="cancelSwap">Abbrechen</button>`;
  } else {
    left = `<button type="button" class="btn btn--secondary btn--icon-text ${ui.generating ? 'is-busy' : ''}" data-action="mdGenerate" ${ui.generating ? 'disabled' : ''} aria-label="Neu generieren">
        ${ui.generating ? '<span class="spinner" aria-hidden="true"></span>' : icon('refresh', { size: 18 })}<span>Neu</span></button>
      <button type="button" class="btn btn--secondary btn--square" data-action="mdShare" aria-label="Teilen">${icon('share', { size: 18 })}</button>`;
    right = `<button type="button" class="btn btn--primary" data-action="mdSave" ${draft.dirty || !draft.id ? '' : 'disabled'}>
      ${draft.dirty || !draft.id ? `${icon('check', { size: 18 })}Speichern` : 'Gespeichert'}</button>`;
  }
  return `<div class="actionbar"><div class="actionbar-inner"><div class="actionbar-left">${left}</div>${right}</div></div>`;
}

// ---------- override sheet ----------

function adjustSheet(pid) {
  const p = playerById(pid);
  if (!p) return;
  openSheet({
    title: () => `${p.name} · heute`,
    render: () => {
      const o = draft.overrides[pid] || {};
      const eff = effectivePrefs(p, o);
      const av = availability(o, state.format);
      const total = totalSlots(state.format);
      const h0 = halfRange(state.format, 0);
      const h1 = halfRange(state.format, 1);
      let preset = 'custom';
      if (av.full) preset = 'full';
      else if (av.from === h0.from && av.to === h0.to) preset = 'h0';
      else if (av.from === h1.from && av.to === h1.to) preset = 'h1';
      const custom = preset === 'custom' || o.customRange;
      return `<p class="sheet-text">Änderungen gelten nur für diesen Spieltag. Das Profil bleibt unverändert.</p>
      <section class="section section--tight">
        <h3 class="section-title">Verfügbar</h3>
        ${segmented({
          options: [
            { value: 'full', label: 'Ganz' },
            { value: 'h0', label: '1. Hälfte' },
            { value: 'h1', label: '2. Hälfte' },
            { value: 'custom', label: 'Individuell' },
          ],
          value: custom ? 'custom' : preset,
          action: 'ovAvail',
          attrs: { id: pid },
          small: true,
        })}
        ${custom ? `<div class="panel panel--flush panel--mt">
          ${stepper({ label: 'Ab Spiel', value: av.from, min: 1, max: av.to, action: 'ovRange', attrs: { id: pid, edge: 'from' } })}
          ${stepper({ label: 'Bis Spiel', value: av.to, min: av.from, max: total, action: 'ovRange', attrs: { id: pid, edge: 'to' } })}
        </div>` : ''}
      </section>
      ${PREF_SECTIONS.map(
        (sec) => `<section class="section section--tight">
          <h3 class="section-title">${sec.title}</h3>
          ${sec.items.map((it) => slider({
            id: `ov-${it.key}`, label: it.label, value: eff[it.key], kind: it.kind, left: it.left, right: it.right,
            change: 'ovPref', attrs: { key: it.key, id: pid }, marked: o.prefs?.[it.key] !== undefined,
          })).join('')}
        </section>`,
      ).join('')}
      <div class="sheet-actions">
        <button type="button" class="btn btn--secondary" data-action="ovReset" data-id="${esc(pid)}" ${draft.overrides[pid] ? '' : 'disabled'}>${icon('reset', { size: 18 })}Zurücksetzen</button>
        <button type="button" class="btn btn--primary" data-action="closeSheet">Fertig</button>
      </div>`;
    },
    onClose: () => rerender(),
  });
}

function setOverride(pid, fn) {
  update((d) => {
    const o = structuredClone(d.overrides[pid] || {});
    fn(o);
    if (o.prefs && !Object.keys(o.prefs).length) delete o.prefs;
    const total = totalSlots(state.format);
    if (o.from === 1 && (o.to === undefined || o.to >= total) && !o.customRange) { delete o.from; delete o.to; }
    if (o.from === undefined && o.to === undefined) delete o.customRange;
    if (Object.keys(o).length) d.overrides[pid] = o;
    else delete d.overrides[pid];
  }, { render: false });
  renderSheet();
}

// ---------- generation ----------

function generate() {
  const players = selected();
  if (players.length < 2) { toast('Mindestens zwei Spieler auswählen'); return; }
  ui.generating = true;
  ui.swapFrom = null;
  rerender();
  setTimeout(() => {
    try {
      const locked = (draft.lineup?.games || []).filter((g) => g.locked);
      const res = generateLineup({
        format: state.format,
        venue: draft.venue,
        choices: draft.choices,
        players,
        overrides: draft.overrides,
        fun: draft.fun,
        maxGames: draft.maxGames,
        minOne: draft.minOne,
        history: draft.useHistory ? pairHistory(state.matchdays, draft.id) : null,
        lockedGames: locked,
      });
      update((d) => {
        d.lineup = { games: res.games, generatedAt: Date.now() };
        d.step = 3;
      }, { render: false });
      ui.fresh = true;
    } catch (e) {
      console.error(e);
      toast('Aufstellung konnte nicht erstellt werden', { tone: 'error' });
    }
    ui.generating = false;
    rerender();
    window.scrollTo({ top: 0 });
    setTimeout(() => { ui.fresh = false; }, 400);
  }, 260);
}

// ---------- slot editing ----------

function pickSheet(key, idx) {
  const g = findGame(key);
  if (!g) return;
  const role = g.type === 'doubles' ? (idx === 0 ? ' · hinten' : ' · vorne') : '';
  openSheet({
    title: `Spiel ${g.label} · ${TYPE_LABEL[g.type]}${role}`,
    render: () => {
      const a = analysis();
      const games = draft.lineup.games;
      const gi = games.indexOf(g);
      const current = g.players[idx];
      const rows = selected()
        .map((p) => {
          const meta = [];
          meta.push(`${a.counts[p.id] || 0} ${a.counts[p.id] === 1 ? 'Spiel' : 'Spiele'}`);
          const av = availability(draft.overrides[p.id], state.format);
          if (g.num < av.from || g.num > av.to) meta.push('nicht verfügbar');
          const pr = effectivePrefs(p, draft.overrides[p.id]);
          if (g.type === 'doubles') {
            if (idx === 0 && pr.position >= 75) meta.push('lieber vorne');
            if (idx === 1 && pr.position <= 25) meta.push('lieber hinten');
          }
          if (pr[g.type] <= 12) meta.push(`kein ${TYPE_LABEL[g.type]}`);
          const near = [games[gi - 1], games[gi + 1]].some((x) => x?.players.includes(p.id));
          if (near) meta.push('direkt davor/danach');
          const inGame = g.players.includes(p.id) && current !== p.id;
          if (inGame) meta.push('Partner in diesem Spiel');
          return `<button type="button" class="row ${current === p.id ? 'is-current' : ''}" data-action="pickPlayer" data-key="${esc(key)}" data-idx="${idx}" data-id="${esc(p.id)}">
            ${avatar(p.name)}
            <span class="row-main"><span class="row-title">${esc(p.name)}</span><span class="row-meta">${esc(meta.join(' · '))}</span></span>
            ${current === p.id ? icon('check', { size: 18, cls: 'accent' }) : ''}
          </button>`;
        })
        .join('');
      return `<div class="sheet-tools">
          <button type="button" class="btn btn--secondary btn--sm" data-action="startSwap" data-key="${esc(key)}" data-idx="${idx}" ${current ? '' : 'disabled'}>${icon('swap', { size: 16 })}Mit anderem Einsatz tauschen</button>
          ${g.type === 'doubles' ? `<button type="button" class="btn btn--secondary btn--sm" data-action="swapRoles" data-key="${esc(key)}">${icon('swapVertical', { size: 16 })}Hinten/Vorne tauschen</button>` : ''}
        </div>
        <div class="list list--plain">${rows}</div>`;
    },
  });
}

function swapSlots(a, b) {
  const ga = findGame(a.key);
  const gb = findGame(b.key);
  if (!ga || !gb) return;
  const pa = ga.players[a.idx];
  const pb = gb.players[b.idx];
  if (ga !== gb) {
    if (pb && ga.players.some((x, i) => i !== a.idx && x === pb)) { toast(`${nameOf(pb)} spielt bereits in Spiel ${ga.label}`); return; }
    if (pa && gb.players.some((x, i) => i !== b.idx && x === pa)) { toast(`${nameOf(pa)} spielt bereits in Spiel ${gb.label}`); return; }
  }
  update(() => {
    ga.players[a.idx] = pb;
    gb.players[b.idx] = pa;
    ga.locked = true;
    gb.locked = true;
  });
}

// ---------- actions ----------

function startNew() {
  draft = newDraft();
  ui.swapFrom = null;
  persist();
  rerender();
}

function setStep(step) {
  update((d) => { d.step = Math.max(0, Math.min(maxReachable(), step)); }, { dirty: false });
  window.scrollTo({ top: 0 });
}

on({
  mdNew() {
    if (draftHasUnsaved()) {
      confirm({ title: 'Neuen Spieltag beginnen?', text: 'Die aktuelle Aufstellung ist nicht gespeichert und wird verworfen.', confirmLabel: 'Verwerfen & neu', danger: true, run: startNew });
    } else startNew();
  },
  mdStep: (el) => setStep(Number(el.dataset.step)),
  mdNext: () => setStep(draft.step + 1),
  mdBack: () => setStep(draft.step - 1),
  mdToggle(el) {
    const id = el.dataset.id;
    update((d) => {
      d.playerIds = d.playerIds.includes(id) ? d.playerIds.filter((x) => x !== id) : [...d.playerIds, id];
    });
  },
  mdSelectAll() {
    const all = sortedPlayers().map((p) => p.id);
    update((d) => { d.playerIds = d.playerIds.length === all.length ? [] : all; });
  },
  mdAdjust: (el) => adjustSheet(el.dataset.id),
  ovAvail(el) {
    const pid = el.dataset.id;
    const v = el.dataset.value;
    setOverride(pid, (o) => {
      delete o.customRange;
      if (v === 'full') { delete o.from; delete o.to; }
      else if (v === 'h0' || v === 'h1') Object.assign(o, halfRange(state.format, v === 'h0' ? 0 : 1));
      else {
        const av = availability(o, state.format);
        Object.assign(o, { from: av.from, to: av.to, customRange: true });
      }
    });
  },
  ovRange(el) {
    const pid = el.dataset.id;
    const edge = el.dataset.edge;
    setOverride(pid, (o) => {
      const av = availability(o, state.format);
      const next = { from: av.from, to: av.to };
      next[edge] += Number(el.dataset.delta);
      Object.assign(o, availability(next, state.format), { customRange: true });
      delete o.full;
    });
  },
  ovPref(el) {
    const pid = el.dataset.id;
    const key = el.dataset.key;
    const value = Number(el.value);
    const base = playerById(pid)?.prefs?.[key];
    setOverride(pid, (o) => {
      o.prefs = { ...(o.prefs || {}) };
      if (value === base) delete o.prefs[key];
      else o.prefs[key] = value;
    });
  },
  ovReset(el) {
    update((d) => { delete d.overrides[el.dataset.id]; }, { render: false });
    renderSheet();
  },
  mdField(el) {
    const field = el.dataset.field;
    const value = el.value;
    if (field === 'date' && !value) return;
    update((d) => { d[field] = value; }, { render: false });
    if (field === 'date') rerender();
    else {
      const sub = document.querySelector('.topbar-title p');
      if (sub) sub.textContent = draftSub();
    }
  },
  mdVenue(el) {
    if (draft.venue === el.dataset.value) return;
    update((d) => {
      d.venue = el.dataset.value;
      d.choices = {};
      if (d.lineup) for (const g of d.lineup.games) if (g.choice) g.locked = false;
    });
  },
  mdChoice(el) {
    const num = Number(el.dataset.num);
    update((d) => {
      d.choices[num] = el.dataset.value;
      if (d.lineup) for (const g of d.lineup.games) if (g.num === num) g.locked = false;
    });
  },
  mdMaxGames(el) {
    update((d) => { d.maxGames = Math.max(0, Math.min(20, d.maxGames + Number(el.dataset.delta))); });
  },
  mdMinOne: () => update((d) => { d.minOne = !d.minOne; }),
  mdHistory: () => update((d) => { d.useHistory = !d.useHistory; }),
  mdFunLive(el) {
    const v = Number(el.value);
    el.style.setProperty('--v', v);
    const m = funMode(v);
    document.getElementById('fun-title').textContent = m.title;
    document.getElementById('fun-text').textContent = m.text;
    el.setAttribute('aria-valuetext', m.title);
    for (const f of factorWeights(v / 100)) {
      const bar = document.querySelector(`[data-factor="${f.key}"]`);
      if (bar) bar.style.width = `${Math.round(f.value * 100)}%`;
    }
  },
  mdFun(el) {
    update((d) => { d.fun = Number(el.value); }, { render: false });
  },
  mdGenerate: () => generate(),
  toggleLock(el) {
    const g = findGame(el.dataset.key);
    if (g) update(() => { g.locked = !g.locked; });
  },
  pickSlot(el) {
    const key = el.dataset.key;
    const idx = Number(el.dataset.idx);
    if (ui.swapFrom) {
      const from = ui.swapFrom;
      ui.swapFrom = null;
      if (from.key === key && from.idx === idx) { rerender(); return; }
      swapSlots(from, { key, idx });
      rerender();
      return;
    }
    pickSheet(key, idx);
  },
  pickPlayer(el) {
    const g = findGame(el.dataset.key);
    const idx = Number(el.dataset.idx);
    const pid = el.dataset.id;
    if (!g) return;
    closeSheet();
    if (g.players[idx] === pid) return;
    update(() => {
      const other = g.players.findIndex((x, i) => i !== idx && x === pid);
      if (other >= 0) g.players[other] = g.players[idx];
      g.players[idx] = pid;
      g.locked = true;
    });
  },
  swapRoles(el) {
    const g = findGame(el.dataset.key);
    closeSheet();
    if (g) update(() => { g.players.reverse(); g.locked = true; });
  },
  startSwap(el) {
    ui.swapFrom = { key: el.dataset.key, idx: Number(el.dataset.idx) };
    closeSheet();
    rerender();
  },
  cancelSwap() {
    ui.swapFrom = null;
    rerender();
  },
  async mdSave(el) {
    el.disabled = true;
    try {
      const saved = await saveMatchday({
        id: draft.id,
        date: draft.date,
        opponent: draft.opponent,
        venue: draft.venue,
        playerIds: draft.playerIds,
        overrides: draft.overrides,
        choices: draft.choices,
        fun: draft.fun,
        maxGames: draft.maxGames,
        minOne: draft.minOne,
        useHistory: draft.useHistory,
        games: draft.lineup.games,
      });
      update((d) => { d.id = saved.id; d.dirty = false; }, { dirty: false });
      toast('Spieltag gespeichert', { tone: 'success' });
    } catch (e) {
      el.disabled = false;
      toast(`Speichern fehlgeschlagen: ${e.message}`, { tone: 'error' });
    }
  },
  mdShare: () => shareLineup(),
  mdMenu() {
    const items = [];
    if (draft.lineup) {
      if (draft.lineup.games.some((g) => g.locked)) items.push({ label: 'Alle Spiele entsperren', icon: 'unlock', run: () => update((d) => d.lineup.games.forEach((g) => { g.locked = false; })) });
      items.push({ label: 'Als Text kopieren', icon: 'copy', run: () => copyLineup() });
    }
    items.push({ label: 'Neuen Spieltag beginnen', icon: 'plus', run: () => actions.mdNew() });
    items.push({
      label: 'Entwurf verwerfen',
      icon: 'trash',
      danger: true,
      run: () => confirm({
        title: 'Entwurf verwerfen?',
        text: draft.id ? 'Der gespeicherte Spieltag bleibt in der Statistik erhalten. Nur die ungespeicherten Änderungen gehen verloren.' : 'Auswahl und Aufstellung werden verworfen.',
        confirmLabel: 'Verwerfen',
        danger: true,
        run: () => { draft = null; ui.swapFrom = null; persist(); rerender(); },
      }),
    });
    menu({ title: 'Spieltag', items });
  },
});

function lineupText() {
  return shareText({ ...draft, games: draft.lineup.games }, nameOf, state.format);
}

async function copyLineup() {
  try {
    await navigator.clipboard.writeText(lineupText());
    toast('Aufstellung kopiert');
  } catch {
    toast('Kopieren nicht möglich', { tone: 'error' });
  }
}

async function shareLineup() {
  if (!draft.lineup) return;
  const text = lineupText();
  if (navigator.share) {
    try {
      await navigator.share({ title: `Aufstellung ${matchTitle(draft)}`, text });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  await copyLineup();
}

