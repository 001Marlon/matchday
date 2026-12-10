import { state, updateSettings, importData, logout } from '../store.js';
import { esc, icon, on, topbar, segmented, stepper, rerender, confirm, toast, menu } from '../ui.js';
import { TYPE_LABEL, numberedSlots, totalSlots } from '../format.js';

const TYPE_OPTIONS = ['doubles', 'singles', 'goalie', 'choice'].map((v) => ({ value: v, label: v === 'choice' ? 'Wahl' : TYPE_LABEL[v] }));

function formatCopy() {
  return structuredClone(state.format);
}

function renderHalf(half, h, startNum) {
  return `<section class="section">
    <div class="section-row">
      <h2 class="section-title">${esc(half.name)}</h2>
      <span class="section-meta">${half.slots.length} Spiele</span>
    </div>
    <div class="panel panel--flush">
      ${half.slots
        .map((s, i) => `<div class="fmt-row">
          <span class="game-no game-no--inline">${String(startNum + i).padStart(2, '0')}</span>
          <div class="fmt-main">
            ${segmented({ options: TYPE_OPTIONS, value: s.type, action: 'fmtType', attrs: { h, i }, small: true, label: `Spiel ${startNum + i}` })}
            ${s.type === 'choice' ? `<div class="fmt-sub"><span>Wählt:</span>${segmented({ options: [{ value: 'home', label: 'Heim' }, { value: 'away', label: 'Gast' }], value: s.chooser, action: 'fmtChooser', attrs: { h, i }, small: true, label: 'Wer wählt' })}</div>` : ''}
          </div>
          <button type="button" class="icon-btn icon-btn--sm" data-action="fmtRowMenu" data-h="${h}" data-i="${i}" aria-label="Spiel ${startNum + i}: verschieben oder entfernen">${icon('more', { size: 18 })}</button>
        </div>`)
        .join('')}
      <button type="button" class="row row--add" data-action="fmtAdd" data-h="${h}">${icon('plus', { size: 18 })}<span>Spiel hinzufügen</span></button>
    </div>
  </section>`;
}

export function render() {
  const f = state.format;
  const first = f.halves[0].slots.length;
  const choices = numberedSlots(f).filter((s) => s.type === 'choice').length;
  return `${topbar({ title: 'Einstellungen', back: '#/team' })}
  <div class="content">
    <section class="section section--first">
      <h2 class="section-title">Team</h2>
      <div class="panel">
        <label class="field">
          <span class="field-label">Teamname</span>
          <input class="input" type="text" maxlength="40" value="${esc(state.team.name)}" data-input="setTeamName" autocomplete="off" enterkeyhint="done">
        </label>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Spielformat</h2>
      <p class="section-hint">Reihenfolge der Spiele pro Punktspiel, wie auf dem Spielberichtsbogen. ${totalSlots(f)} Positionen, davon ${choices} Wahlspiele. Ein Wahlspiel wird am Spieltag als Doppel, 2× Einzel oder 2× Goalie festgelegt.</p>
    </section>
    ${renderHalf(f.halves[0], 0, 1)}
    ${renderHalf(f.halves[1], 1, first + 1)}

    <section class="section">
      <h2 class="section-title">Standardregeln</h2>
      <div class="panel panel--flush">
        ${stepper({ label: 'Max. Spiele pro Person', desc: 'Voreinstellung für neue Spieltage', value: f.maxGamesPerPlayer, min: 0, max: 20, action: 'fmtMax', display: (v) => (v ? v : 'Kein Limit') })}
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">Daten</h2>
      <div class="list">
        <a class="row row--link" href="/api/export" download>${icon('download')}<span class="row-main"><span class="row-title">Sicherung herunterladen</span><span class="row-meta">Alle Spieler, Format und Spieltage als JSON</span></span></a>
        <label class="row row--link">
          ${icon('upload')}<span class="row-main"><span class="row-title">Sicherung einspielen</span><span class="row-meta">Ersetzt alle aktuellen Daten</span></span>
          <input type="file" accept="application/json,.json" class="visually-hidden" data-change="importFile">
        </label>
      </div>
    </section>
    ${state.auth ? `<section class="section">
      <h2 class="section-title">Zugang</h2>
      <div class="list">
        <button type="button" class="row row--menu" data-action="logout">${icon('x')}<span class="row-main"><span class="row-title">Auf diesem Gerät abmelden</span><span class="row-meta">Danach ist wieder das Team-Passwort nötig</span></span></button>
      </div>
    </section>` : ''}
  </div>`;
}

function editFormat(fn) {
  const f = formatCopy();
  fn(f);
  updateSettings({ format: f });
  rerender();
}

on({
  setTeamName(el) {
    const v = el.value.trim();
    if (v) updateSettings({ teamName: v });
  },
  fmtType(el) {
    editFormat((f) => {
      const s = f.halves[el.dataset.h].slots[el.dataset.i];
      s.type = el.dataset.value;
      if (s.type === 'choice') s.chooser = s.chooser || (Number(el.dataset.h) === 0 ? 'home' : 'away');
      else delete s.chooser;
    });
  },
  fmtChooser(el) {
    editFormat((f) => { f.halves[el.dataset.h].slots[el.dataset.i].chooser = el.dataset.value; });
  },
  fmtRowMenu(el) {
    const h = Number(el.dataset.h);
    const i = Number(el.dataset.i);
    const len = state.format.halves[h].slots.length;
    const move = (dir) => editFormat((f) => {
      const slots = f.halves[h].slots;
      [slots[i], slots[i + dir]] = [slots[i + dir], slots[i]];
    });
    const items = [];
    if (i > 0) items.push({ label: 'Nach oben', icon: 'chevronUp', run: () => move(-1) });
    if (i < len - 1) items.push({ label: 'Nach unten', icon: 'chevronDown', run: () => move(1) });
    items.push({ label: 'Spiel entfernen', icon: 'trash', danger: true, run: () => editFormat((f) => { f.halves[h].slots.splice(i, 1); }) });
    menu({ title: `${state.format.halves[h].name} · Position ${i + 1}`, items });
  },
  fmtAdd(el) {
    editFormat((f) => { f.halves[el.dataset.h].slots.push({ type: 'doubles' }); });
  },
  fmtMax(el) {
    editFormat((f) => { f.maxGamesPerPlayer = Math.max(0, Math.min(20, f.maxGamesPerPlayer + Number(el.dataset.delta))); });
  },
  async logout() {
    try { await logout(); } catch (e) { toast(e.message, { tone: 'error' }); }
  },
  importFile(el) {
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    confirm({
      title: 'Sicherung einspielen?',
      text: `„${file.name}“ ersetzt alle Spieler, das Spielformat und alle Spieltage. Lade vorher eine Sicherung herunter, wenn du unsicher bist.`,
      confirmLabel: 'Ersetzen',
      danger: true,
      run: async () => {
        try {
          const json = JSON.parse(await file.text());
          await importData(json);
          toast('Sicherung eingespielt', { tone: 'success' });
          rerender();
        } catch (e) {
          toast(e instanceof SyntaxError ? 'Datei ist kein gültiges JSON' : e.message, { tone: 'error' });
        }
      },
    });
  },
});
