import { state, sortedPlayers, createPlayer, playerById } from '../store.js';
import { esc, icon, rods, avatar, on, openSheet, closeSheet, go, topbar, emptyState, positionShort, toast } from '../ui.js';

const TYPES = [['doubles', 'Doppel'], ['singles', 'Einzel'], ['goalie', 'Goalie']];

export function playerSummary(p) {
  const pr = p.prefs;
  const parts = [positionShort(pr.position)];
  const liked = TYPES.filter(([k]) => pr[k] >= 65).map(([, l]) => l);
  if (liked.length && liked.length < 3) parts.push(`mag ${liked.join(' & ')}`);
  const none = TYPES.filter(([k]) => pr[k] <= 10).map(([, l]) => l);
  if (none.length) parts.push(`kein ${none.join(' / ')}`);
  return parts.join(' · ');
}

export const positionMode = (v) => (v >= 60 ? 'front' : v <= 40 ? 'back' : 'flex');

function bestPartner(p) {
  let best = null;
  for (const [id, v] of Object.entries(p.chemistry || {})) {
    if (v >= 75 && (!best || v > best.v)) {
      const other = playerById(id);
      if (other) best = { v, name: other.name };
    }
  }
  return best;
}

export function render() {
  const players = sortedPlayers();
  const count = players.length;
  const head = topbar({
    title: state.team.name || 'Team',
    sub: `${count} Spieler`,
    actions: `<a class="icon-btn" href="#/settings" aria-label="Einstellungen">${icon('settings')}</a>
      <button type="button" class="btn btn--primary btn--sm" data-action="addPlayer">${icon('plus', { size: 18 })}<span>Spieler</span></button>`,
  });

  if (!count) {
    return `${head}<div class="content">${emptyState({
      title: 'Noch keine Spieler',
      text: 'Lege alle aus deiner Mannschaft einmal an. Vorlieben stellst du danach im Profil ein.',
      action: `<button type="button" class="btn btn--primary" data-action="addPlayer">${icon('userPlus', { size: 18 })}<span>Ersten Spieler anlegen</span></button>`,
    })}</div>`;
  }

  return `${head}
  <div class="content">
    <div class="list">
      ${players
        .map((p) => {
          const partner = bestPartner(p);
          return `<a class="row row--link" href="#/team/${esc(p.id)}">
            ${avatar(p.name)}
            <span class="row-main">
              <span class="row-title">${esc(p.name)}</span>
              <span class="row-meta">${esc(playerSummary(p))}</span>
            </span>
            ${partner ? `<span class="row-aside" title="Bester Partner">${icon('link', { size: 14 })}${esc(partner.name)}</span>` : ''}
            ${rods(positionMode(p.prefs.position), { label: positionShort(p.prefs.position) })}
            ${icon('chevronRight', { size: 18, cls: 'chev' })}
          </a>`;
        })
        .join('')}
    </div>
  </div>`;
}

on({
  addPlayer() {
    openSheet({
      title: 'Spieler anlegen',
      render: () => `<form class="form" data-submit="createPlayer" autocomplete="off">
        <label class="field">
          <span class="field-label">Name</span>
          <input class="input" name="name" maxlength="40" required autofocus enterkeyhint="done" autocapitalize="words" placeholder="z. B. Ben">
        </label>
        <p class="form-hint">Position, Spieltypen und Chemie stellst du danach im Profil ein.</p>
        <div class="sheet-actions">
          <button type="button" class="btn btn--secondary" data-action="closeSheet">Abbrechen</button>
          <button type="submit" class="btn btn--primary">Anlegen</button>
        </div>
      </form>`,
    });
  },
  async createPlayer(form) {
    const name = form.name.value.trim();
    if (!name) return;
    form.querySelector('button[type=submit]').disabled = true;
    try {
      const p = await createPlayer(name);
      closeSheet();
      go(`#/team/${p.id}`);
    } catch (e) {
      toast(e.message, { tone: 'error' });
      form.querySelector('button[type=submit]').disabled = false;
    }
  },
});
