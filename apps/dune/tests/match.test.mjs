import test from 'node:test';
import assert from 'node:assert/strict';
import {
  configureMatch,
  createSkirmish,
  tick,
  withPilot,
  restore,
  palacePower,
  order,
} from '../site/game.js';
import { applyCommand } from '../site/commands.js';
import { cellIndex, center, mapSizes } from '../site/map.js';
const setup = (difficulty = 'normal') =>
  configureMatch(createSkirmish('harkonnen', ['ecaz', 'ordos'], 752, mapSizes[4], 'islands'), [
    { side: 'harkonnen', team: 1, type: 'host' },
    { side: 'ecaz', team: 1, type: 'human' },
    { side: 'ordos', team: 0, type: 'ai', difficulty },
  ]);
test('У союзников свои кредиты и приказы, общий обзор, защита от огня и общая победа', () => {
  const s = setup(),
    ally = s.pilots.ecaz,
    own = s.objects.find((e) => e.house === 'harkonnen' && e.kind === 'tank');
  const y = s.objects.find((e) => e.kind === 'yard' && e.house === 'ecaz');
  assert.ok(s.seen[cellIndex(s, y.x, y.y)]);
  assert.ok(!order(s, own.id, 'attack', null, y.id));
  const cmd = { type: 'produce', id: y.id, kind: 'wind' };
  assert.ok(!applyCommand(s, cmd));
  assert.ok(withPilot(s, 'ecaz', () => applyCommand(s, cmd)));
  assert.equal(s.credits, 2000);
  assert.ok(ally.credits < 2000);
  const b = s.objects.find((e) => e.house === s.house && e.kind === 'yard');
  b.kind = 'palace';
  b.ready = 0;
  const hp = y.hp;
  assert.ok(palacePower(s, b.id, center(y)));
  assert.equal(y.hp, hp);
  for (const e of s.objects.filter((e) => e.house === s.house)) e.hp = 0;
  tick(s, 0.1);
  assert.equal(s.status, 'playing');
  for (const e of s.objects.filter((e) => e.house === 'ordos')) e.hp = 0;
  tick(s, 0.1);
  assert.equal(s.status, 'won');
});
test('Разведчик открывает местность и принимает отменяющий приказ, танку разведка недоступна', () => {
  const s = setup(),
    u = s.objects.find((e) => e.house === s.house && e.kind === 'quad'),
    tank = s.objects.find((e) => e.house === s.house && e.kind === 'tank');
  const n = s.seen.filter(Boolean).length;
  assert.ok(order(s, u.id, 'scout'));
  assert.ok(!order(s, tank.id, 'scout'));
  for (let i = 0; i < 100; i++) tick(s, 0.1);
  assert.ok(s.seen.filter(Boolean).length > n);
  assert.ok(s.pilots.ecaz.seen[cellIndex(s, u.x, u.y)]);
  assert.equal(restore(JSON.stringify(s)).objects.find((e) => e.id === u.id).order, 'scout');
  assert.ok(order(s, u.id, 'guard'));
  assert.equal(u.path.length, 0);
});
test('Трудный ИИ начинает производство и рейд раньше лёгкого', () => {
  const easy = setup('easy'),
    hard = setup('hard');
  const count = (s) => s.objects.filter((e) => e.house === 'ordos').length;
  assert.ok(easy.ai.ordos.raid > hard.ai.ordos.raid);
  for (let i = 0; i < 160; i++) {
    tick(easy, 0.1);
    tick(hard, 0.1);
  }
  assert.ok(count(hard) > count(easy));
});
test('Счётчик завода показывает только фактически зачисленную пряность', () => {
  const s = setup(),
    r = s.objects.find((e) => e.kind === 'refinery' && e.house === s.house),
    u = s.objects.find((e) => e.kind === 'harvester' && e.house === s.house);
  u.order = 'return';
  u.cargo = 89;
  u.path = [];
  u.x = r.x - 0.5;
  u.y = r.y + 0.5;
  u.refineryId = r.id;
  const credits = s.credits;
  tick(s, 0.1);
  assert.equal(s.credits, credits);
  for (let i = 0; i < 200 && u.docking?.phase !== 'unload'; i++) tick(s, 0.1);
  assert.equal(u.docking?.phase, 'unload');
  assert.ok(u.y > r.y && u.y < r.y + r.h);
  assert.equal(s.credits, credits);
  tick(s, 0.1);
  assert.ok(r.unloading.delivered > 0);
  assert.equal(r.unloading.total, 89);
  assert.equal(s.credits - credits, r.unloading.delivered);
  for (let i = 0; i < 10; i++) tick(s, 0.1);
  assert.equal(r.unloading.delivered, 89);
});

test('Союзный компьютер развивает собственную базу, разведывает и не завершает мирную карту', () => {
  let s = configureMatch(createSkirmish('atreides', 'ordos', 17), [
    { side: 'atreides', team: 1, type: 'host' },
    { side: 'ordos', team: 1, type: 'ai', difficulty: 'normal' },
  ]);
  const initial = s.objects.filter((e) => e.house === 'ordos' && e.w).length;
  const cash = s.credits,
    seen = s.seen.filter(Boolean).length;
  const harvester = s.objects.find((e) => e.kind === 'harvester' && e.house === s.house);
  order(s, harvester.id, 'guard');
  for (let i = 0; i < 1900; i++) {
    tick(s, 0.1);
    if (i === 200) s = restore(JSON.stringify(s));
  }
  assert.equal(s.status, 'playing');
  assert.equal(s.credits, cash);
  const buildings = s.objects.filter((e) => e.house === 'ordos' && e.w);
  assert.ok(buildings.length >= initial + 4);
  assert.ok(buildings.some((b) => b.kind === 'heavy'));
  assert.ok(s.objects.some((e) => e.house === 'ordos' && e.id > 30 && !e.w));
  assert.ok(s.seen.filter(Boolean).length > seen);
  assert.ok(s.ai.ordos.survey > 0);
  assert.ok(s.rivalCredits.ordos >= 0);
  assert.equal(restore(JSON.stringify({ ...s, status: 'won' })).status, 'playing');
});
test('У всех двенадцати баз на маленькой карте есть компактный старт, свободная скала и пряность', () => {
  const rivals = [
    'ordos',
    'harkonnen',
    'corrino',
    'ecaz',
    'vernius',
    'atreides-2',
    'ordos-2',
    'harkonnen-2',
    'corrino-2',
    'ecaz-2',
    'vernius-2',
  ];
  for (const landscape of ['classic', 'ridges', 'basin', 'islands', 'belt', 'passes']) {
    const s = createSkirmish('atreides', rivals, 18, mapSizes[0], landscape);
    for (const p of s.starts) {
      const yard = s.objects.find((b) => b.kind === 'yard' && b.x === p.x - 2 && b.y === p.y - 2);
      const buildings = s.objects.filter((b) => b.house === yard.house && b.w);
      const tiles = new Set();
      for (const b of buildings)
        for (let y = b.y; y < b.y + b.h; y++)
          for (let x = b.x; x < b.x + b.w; x++) {
            assert.ok(x >= p.x - 2 && x <= p.x + 2 && y >= p.y - 2 && y <= p.y + 1);
            const cell = cellIndex(s, x, y);
            assert.ok(s.slabs[cell] && !tiles.has(cell));
            tiles.add(cell);
          }
      const area = s.cells.filter(
        (kind, i) =>
          kind === 'rock' &&
          !s.slabs[i] &&
          Math.hypot(((i % s.width) - p.x) / 9, (Math.floor(i / s.width) - p.y) / 8) <= 1,
      );
      assert.ok(area.length >= 60);
      assert.ok(
        s.spice.some(
          (n, i) => n > 0 && Math.hypot((i % s.width) - p.x, Math.floor(i / s.width) - p.y) <= 9,
        ),
      );
    }
  }
});
