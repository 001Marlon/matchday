import test from 'node:test';
import assert from 'node:assert/strict';
import { generateLineup, analyzeLineup, pairHistory } from '../public/js/optimizer.js';
import { expandGames, choiceSlots } from '../public/js/format.js';

const format = {
  halves: [
    { name: '1. Hälfte', slots: [{ type: 'doubles' }, { type: 'singles' }, { type: 'doubles' }, { type: 'singles' }, { type: 'choice', chooser: 'home' }, { type: 'choice', chooser: 'home' }, { type: 'doubles' }] },
    { name: '2. Hälfte', slots: [{ type: 'doubles' }, { type: 'singles' }, { type: 'doubles' }, { type: 'singles' }, { type: 'choice', chooser: 'away' }, { type: 'choice', chooser: 'away' }, { type: 'doubles' }] },
  ],
  maxGamesPerPlayer: 0,
};

const mk = (id, prefs = {}, chemistry = {}) => ({ id, name: id, prefs: { position: 50, early: 50, late: 50, singles: 50, doubles: 50, goalie: 50, rest: 50, ...prefs }, chemistry });

const players = [
  mk('front1', { position: 95 }),
  mk('front2', { position: 85 }),
  mk('back1', { position: 5 }),
  mk('back2', { position: 15 }),
  mk('flex', { position: 50, singles: 90 }),
  mk('nosingles', { singles: 0 }),
  mk('early', { early: 100, late: 0 }),
];

test('expands choice slots into one or two games', () => {
  const games = expandGames(format, { 5: 'singles', 6: 'doubles' });
  assert.equal(games.filter((g) => g.num === 5).length, 2);
  assert.equal(games.filter((g) => g.num === 6).length, 1);
  assert.equal(choiceSlots(format).length, 4);
});

test('serious lineup respects hard rules and strong preferences', () => {
  const t0 = performance.now();
  const res = generateLineup({ format, venue: 'home', choices: { 5: 'auto', 6: 'auto' }, players, fun: 0, seed: 42, overrides: { early: { to: 7 } } });
  const ms = performance.now() - t0;
  console.log(`generated in ${ms.toFixed(0)} ms, resolved`, res.resolved);
  assert.ok(ms < 3000);
  for (const g of res.games) {
    assert.ok(g.players.every(Boolean), `game ${g.key} fully staffed`);
    assert.equal(new Set(g.players).size, g.players.length, `no duplicate in ${g.key}`);
    if (g.type === 'doubles') {
      assert.notEqual(g.players[0], 'front1', 'front1 never plays back');
      assert.notEqual(g.players[1], 'back1', 'back1 never plays front');
    }
    if (g.type === 'singles') assert.notEqual(g.players[0], 'nosingles');
    if (g.num > 7) assert.ok(!g.players.includes('early'), 'early player only in first half');
  }
  const a = analyzeLineup({ games: res.games, players, format, overrides: { early: { to: 7 } } });
  console.log('conflict free', a.conflictFree.toFixed(2), a.counts);
  assert.ok(Object.values(a.counts).every((n) => n > 0), 'everyone plays');
});

test('locked games are kept', () => {
  const first = generateLineup({ format, venue: 'away', players, fun: 50, seed: 1 });
  const locked = first.games.slice(0, 3).map((g) => ({ ...g, locked: true }));
  const second = generateLineup({ format, venue: 'away', players, fun: 50, seed: 2, lockedGames: locked });
  for (const g of locked) assert.deepEqual(second.games.find((x) => x.key === g.key).players, g.players);
});

test('fun mode produces more distinct doubles pairs', () => {
  const pairs = (games) => new Set(games.filter((g) => g.type === 'doubles').map((g) => [...g.players].sort().join('|'))).size;
  const chemPlayers = players.map((p) => (p.id === 'front1' ? { ...p, chemistry: { back1: 100 } } : p.id === 'back1' ? { ...p, chemistry: { front1: 100 } } : p));
  let serious = 0;
  let fun = 0;
  for (let s = 0; s < 5; s++) {
    serious += pairs(generateLineup({ format, venue: 'home', players: chemPlayers, fun: 0, seed: s }).games);
    fun += pairs(generateLineup({ format, venue: 'home', players: chemPlayers, fun: 100, seed: s }).games);
  }
  console.log('distinct pairs serious/fun', serious / 5, fun / 5);
  assert.ok(fun >= serious);
});

test('pair history counts doubles', () => {
  const h = pairHistory([{ id: 'x', games: [{ type: 'doubles', players: ['b', 'a'] }, { type: 'singles', players: ['a'] }] }]);
  assert.equal(h.pairs.get('a|b'), 1);
});
