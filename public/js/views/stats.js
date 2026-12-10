import { state, sortedPlayers, playerById, matchdaysByDate, deleteMatchday } from '../store.js';
import { esc, icon, on, topbar, emptyState, menu, confirm, toast, go } from '../ui.js';
import { formatDate, matchTitle, shareText, countTypes } from '../format.js';
import { renderLineup } from './lineup.js';
import { mdRow, editMatchday, draftHasUnsaved } from './matchday.js';

function computeStats() {
  const per = new Map();
  const pairs = new Map();
  const ensure = (id) => {
    if (!per.has(id)) per.set(id, { id, total: 0, doubles: 0, singles: 0, goalie: 0, front: 0, back: 0, days: 0 });
    return per.get(id);
  };
  for (const md of state.matchdays) {
    const seen = new Set();
    for (const g of md.games) {
      g.players.forEach((pid, i) => {
        if (!pid) return;
        const s = ensure(pid);
        s.total += 1;
        s[g.type] += 1;
        if (g.type === 'doubles') s[i === 0 ? 'back' : 'front'] += 1;
        seen.add(pid);
      });
      if (g.type === 'doubles' && g.players[0] && g.players[1]) {
        const k = [...g.players].sort().join('|');
        const e = pairs.get(k) || { ids: k.split('|'), count: 0, last: '' };
        e.count += 1;
        if (md.date > e.last) e.last = md.date;
        pairs.set(k, e);
      }
    }
    for (const pid of seen) ensure(pid).days += 1;
  }
  return { per, pairs };
}

const nameOf = (id) => playerById(id)?.name || 'Ehemalig';

export function render() {
  const mds = matchdaysByDate();
  const head = topbar({ title: 'Statistik', sub: `${mds.length} ${mds.length === 1 ? 'Spieltag' : 'Spieltage'}` });
  if (!mds.length) {
    return `${head}<div class="content">${emptyState({
      title: 'Noch nichts gespeichert',
      text: 'Sobald du eine Aufstellung speicherst, siehst du hier Einsätze, Rotation und Doppel-Paarungen.',
      action: '<a class="btn btn--secondary" href="#/matchday">Zum Spieltag</a>',
    })}</div>`;
  }
  const { per, pairs } = computeStats();
  const roster = sortedPlayers();
  const rows = [...per.values()]
    .filter((s) => playerById(s.id))
    .sort((a, b) => b.total - a.total || nameOf(a.id).localeCompare(nameOf(b.id), 'de'));
  const benched = roster.filter((p) => !per.has(p.id));
  const max = Math.max(1, ...rows.map((r) => r.total));

  const topPairs = [...pairs.values()]
    .filter((p) => p.ids.every((id) => playerById(id)))
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last))
    .slice(0, 6);

  const possible = (roster.length * (roster.length - 1)) / 2;
  const playedPairs = [...pairs.values()].filter((p) => p.ids.every((id) => playerById(id))).length;
  const open = [];
  for (let i = 0; i < roster.length; i++) {
    for (let j = i + 1; j < roster.length; j++) {
      const k = [roster[i].id, roster[j].id].sort().join('|');
      if (!pairs.has(k)) open.push(`${roster[i].name} & ${roster[j].name}`);
    }
  }

  return `${head}
  <div class="content">
    <section class="section section--first">
      <h2 class="section-title">Spieltage</h2>
      <div class="list">${mds.slice(0, 8).map(mdRow).join('')}</div>
      ${mds.length > 8 ? `<details class="more"><summary>Alle ${mds.length} anzeigen</summary><div class="list">${mds.slice(8).map(mdRow).join('')}</div></details>` : ''}
    </section>

    <section class="section">
      <h2 class="section-title">Einsätze</h2>
      <div class="panel panel--flush">
        <div class="stat-table" role="table" aria-label="Einsätze pro Spieler">
          <div class="stat-row stat-row--head" role="row">
            <span role="columnheader">Spieler</span><span role="columnheader" title="Spiele gesamt">Ges.</span>
            <span role="columnheader" title="Doppel">D</span><span role="columnheader" title="Einzel">E</span><span role="columnheader" title="Goalie">G</span>
            <span role="columnheader" title="Spiele pro Spieltag">⌀</span>
          </div>
          ${rows
            .map((r) => `<div class="stat-row" role="row">
              <span class="stat-name" role="cell">
                <span>${esc(nameOf(r.id))}</span>
                <span class="stat-bar" aria-hidden="true"><span style="width:${(r.total / max) * 100}%"></span></span>
              </span>
              <span role="cell" class="num num--strong">${r.total}</span>
              <span role="cell" class="num">${r.doubles}</span>
              <span role="cell" class="num">${r.singles}</span>
              <span role="cell" class="num">${r.goalie}</span>
              <span role="cell" class="num">${(r.total / Math.max(1, r.days)).toFixed(1).replace('.', ',')}</span>
              ${r.doubles ? `<span class="stat-sub" role="cell">Im Doppel ${r.back}× hinten, ${r.front}× vorne</span>` : ''}
            </div>`)
            .join('')}
        </div>
      </div>
      ${benched.length ? `<p class="section-hint">Noch ohne Einsatz: ${esc(benched.map((p) => p.name).join(', '))}</p>` : ''}
    </section>

    <section class="section">
      <h2 class="section-title">Häufigste Doppel</h2>
      ${topPairs.length
        ? `<div class="list">${topPairs
            .map((p) => `<div class="row">
              <span class="row-main"><span class="row-title">${esc(nameOf(p.ids[0]))} &amp; ${esc(nameOf(p.ids[1]))}</span>
              <span class="row-meta">zuletzt ${esc(formatDate(p.last))}</span></span>
              <span class="count">${p.count}×</span>
            </div>`)
            .join('')}</div>`
        : '<p class="section-hint">Noch keine Doppel gespeichert.</p>'}
    </section>

    ${possible > 0 ? `<section class="section">
      <h2 class="section-title">Rotation</h2>
      <div class="panel">
        <div class="meter">
          <div class="meter-head"><span>Doppel-Paarungen ausprobiert</span><b class="num">${playedPairs} / ${possible}</b></div>
          <div class="stat-bar stat-bar--lg" aria-hidden="true"><span style="width:${(playedPairs / possible) * 100}%"></span></div>
        </div>
        ${open.length ? `<p class="section-hint section-hint--in">Noch nie zusammen im Doppel: ${esc(open.slice(0, 8).join(', '))}${open.length > 8 ? ` und ${open.length - 8} weitere` : ''}.</p>` : ''}
      </div>
    </section>` : ''}
  </div>`;
}

export function renderDetail({ id }) {
  const md = state.matchdays.find((m) => m.id === id);
  if (!md) {
    return `${topbar({ title: 'Spieltag', back: '#/stats' })}<div class="content">${emptyState({ title: 'Nicht gefunden', text: 'Dieser Spieltag wurde gelöscht.' })}</div>`;
  }
  const c = countTypes(md.games);
  return `${topbar({
    title: matchTitle(md),
    sub: `${formatDate(md.date, { weekday: true })} · ${md.venue === 'home' ? 'Heim' : 'Auswärts'}`,
    back: '#/stats',
    actions: `<button type="button" class="icon-btn" data-action="statShare" data-id="${esc(md.id)}" aria-label="Teilen">${icon('share')}</button>
      <button type="button" class="icon-btn" data-action="statMenu" data-id="${esc(md.id)}" aria-label="Weitere Aktionen">${icon('more')}</button>`,
  })}
  <div class="content">
    <p class="plan-summary plan-summary--top">
      <span>${md.games.length} Spiele</span><span>${c.doubles} Doppel</span><span>${c.singles} Einzel</span><span>${c.goalie} Goalie</span><span>${md.playerIds.length} Spieler</span>
    </p>
    <div class="lineup">${renderLineup(md.games, { nameOf, halves: state.format.halves.map((h) => h.name) })}</div>
  </div>`;
}

async function share(md) {
  const text = shareText(md, nameOf, state.format);
  if (navigator.share) {
    try { await navigator.share({ title: matchTitle(md), text }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast('Aufstellung kopiert'); } catch { toast('Kopieren nicht möglich', { tone: 'error' }); }
}

on({
  statShare(el) {
    const md = state.matchdays.find((m) => m.id === el.dataset.id);
    if (md) share(md);
  },
  statMenu(el) {
    const md = state.matchdays.find((m) => m.id === el.dataset.id);
    if (!md) return;
    const edit = () => editMatchday(md);
    menu({
      title: matchTitle(md),
      items: [
        {
          label: 'Im Spieltag bearbeiten',
          icon: 'edit',
          run: () => (draftHasUnsaved()
            ? confirm({ title: 'Entwurf ersetzen?', text: 'Im Spieltag liegt ein ungespeicherter Entwurf. Er wird durch diesen Spieltag ersetzt.', confirmLabel: 'Ersetzen', danger: true, run: edit })
            : edit()),
        },
        {
          label: 'Spieltag löschen',
          icon: 'trash',
          danger: true,
          run: () => confirm({
            title: 'Spieltag löschen?',
            text: 'Die Aufstellung verschwindet aus der Statistik. Das lässt sich nicht rückgängig machen.',
            confirmLabel: 'Löschen',
            danger: true,
            run: async () => {
              try { await deleteMatchday(md.id); go('#/stats'); toast('Spieltag gelöscht'); } catch (e) { toast(e.message, { tone: 'error' }); }
            },
          }),
        },
      ],
    });
  },
});
