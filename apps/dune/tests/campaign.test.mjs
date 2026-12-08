import test from 'node:test';
import assert from 'node:assert/strict';
import { houseOrder, stats, types } from '../site/data.js';
import {
  createGame,
  createSkirmish,
  tick,
  placement,
  produce,
  place,
  power,
  cancelJob,
  restore,
  order,
  available,
  byId,
  storage,
  deploy,
  palacePower,
} from '../site/game.js';
import { applyCommand } from '../site/commands.js';
import { W, H, index, blocked, pathTo } from '../site/map.js';
const advance = (s, seconds) => {
  for (let i = 0; i < Math.ceil(seconds * 10) && s.status === 'playing'; i++) tick(s, 0.1);
};
const yard = (s) => s.objects.find((e) => e.kind === 'yard' && e.house === s.house);
function location(s, kind) {
  const b = yard(s),
    positions = [];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) if (placement(s, kind, x, y).ok) positions.push({ x, y });
  return positions.sort(
    (a, c) => Math.hypot(a.x - b.x, a.y - b.y) - Math.hypot(c.x - b.x, c.y - b.y),
  )[0];
}
function build(s, kind, point = location(s, kind)) {
  const b = yard(s);
  assert.ok(point, kind);
  assert.ok(produce(s, b.id, kind), kind);
  advance(s, types[kind].time * 2 + 0.2);
  assert.ok(place(s, b.id, point.x, point.y), kind);
}
for (const h of houseOrder)
  test('Первый урожай, полный рейс и победа — ' + h, () => {
    const s = createGame(h),
      b = yard(s);
    assert.equal(s.credits, h === 'harkonnen' ? 1200 : 1000);
    advance(s, 3);
    assert.equal(s.status, 'playing');
    assert.equal(produce(s, b.id, 'refinery'), false);
    build(s, 'wind');
    assert.equal(power(s).supply, 50);
    assert.equal(power(s).demand, 0);
    build(s, 'refinery');
    const before = s.credits;
    advance(s, 3);
    assert.equal(s.credits, before);
    assert.equal(s.objects.filter((e) => e.kind === 'harvester').length, 0);
    advance(s, 4);
    assert.equal(s.objects.filter((e) => e.kind === 'harvester').length, 1);
    let loaded = false;
    for (let i = 0; i < 3600 && s.status === 'playing'; i++) {
      tick(s, 0.1);
      if (s.objects.some((e) => e.kind === 'harvester' && e.cargo > 0)) loaded = true;
    }
    assert.ok(loaded);
    assert.equal(s.status, 'won');
    assert.ok(s.earned > 0);
    assert.equal(Math.round(s.credits), 1000);
  });
test('Бетон меняет прочность. Песок и занятое место отклоняются без потери заказа.', () => {
  const s = createGame(),
    b = yard(s),
    p = location(s, 'wind');
  for (let j = 0; j < 2; j++)
    for (let i = 0; i < 2; i++) {
      // Начинаем с примыкающих клеток, остальные становятся доступны после соседней плиты.
      const cells = [
        { x: p.x, y: p.y },
        { x: p.x + 1, y: p.y },
        { x: p.x, y: p.y + 1 },
        { x: p.x + 1, y: p.y + 1 },
      ];
      const spot = cells.find((v) => placement(s, 'slab', v.x, v.y).ok);
      build(s, 'slab', spot);
    }
  assert.ok(produce(s, b.id, 'wind'));
  advance(s, 8);
  assert.equal(place(s, b.id, b.x, b.y), false);
  assert.equal(place(s, b.id, 0, 0), false);
  assert.equal(b.job.progress, 1);
  assert.ok(place(s, b.id, p.x, p.y));
  assert.equal(power(s).supply, 100);
});
test('Отмена, сохранение незавершённого заказа и восстановление средств', () => {
  const s = createGame(),
    b = yard(s);
  assert.ok(produce(s, b.id, 'wind'));
  assert.ok(produce(s, b.id, 'slab'));
  assert.deepEqual(
    b.queue.map((j) => j.kind),
    ['slab'],
  );
  advance(s, 2);
  const resumed = restore(JSON.stringify(s));
  assert.ok(resumed);
  assert.equal(yard(resumed).job.progress, b.job.progress);
  cancelJob(resumed, b.id);
  cancelJob(resumed, b.id);
  assert.equal(resumed.credits, 1000);
  assert.equal(restore('{}'), null);
});
test('Харвестер возвращается с неполным грузом и заменяется после потери', () => {
  const s = createGame();
  build(s, 'wind');
  build(s, 'refinery');
  advance(s, 6.5);
  const u = s.objects.find((e) => e.kind === 'harvester');
  for (let i = 0; i < 600 && u.cargo < 20; i++) tick(s, 0.1);
  assert.ok(u.cargo >= 20 && u.cargo < 180);
  assert.equal(s.earned, 0);
  assert.ok(order(s, u.id, 'return'));
  advance(s, 15);
  assert.ok(s.earned > 0);
  u.hp = 0;
  advance(s, 8);
  assert.ok(s.objects.some((v) => v.kind === 'harvester' && v.id !== u.id && v.house === s.house));
});
test('Атака идёт по маршруту и уничтожает цель', () => {
  const s = createGame(),
    u = s.objects.find((e) => e.house === s.house && e.kind === 'trike'),
    v = s.objects.find((e) => e.house !== s.house && e.kind === 'infantry');
  const point = { x: u.x + 4, y: u.y };
  v.x = point.x;
  v.y = point.y;
  assert.ok(order(s, u.id, 'attack', null, v.id));
  advance(s, 20);
  assert.equal(byId(s, v.id), undefined);
});
test('Уничтожение баз завершает боевую миссию, потеря своего гарнизона завершает её поражением', () => {
  const s = createGame('ordos', 4);
  s.objects.filter((e) => e.house !== s.house && e.w).forEach((e) => (e.hp = 0));
  tick(s, 0.1);
  assert.equal(s.status, 'won');
  const t = createGame('harkonnen', 9);
  t.objects.filter((e) => e.house === t.house).forEach((e) => (e.hp = 0));
  tick(t, 0.1);
  assert.equal(t.status, 'lost');
});
test('Маршрут бронетехники огибает скалы и здания', () => {
  const s = createGame();
  const u = s.objects.find((e) => e.kind === 'trike');
  const path = pathTo(s, u, { x: 25.5, y: 18.5 });
  assert.ok(path.length > 4);
  for (const p of path) assert.equal(blocked(s, Math.floor(p.x), Math.floor(p.y)), false);
});
test('Технологии и стартовые состояния всех домов, секторов и развилок', () => {
  for (const h of houseOrder)
    for (let level = 1; level <= 9; level++)
      for (let route = 0; route <= 1; route++) {
        const s = createGame(h, level, route);
        assert.equal(s.cells.length, W * H);
        assert.equal(s.cells[index(s.home.x, s.home.y)], 'rock');
        assert.ok(location(s, 'wind'));
        assert.equal(available(s, yard(s), 'research'), false);
        if (level === 9)
          assert.ok(s.objects.some((e) => e.house === 'corrino' && e.kind === 'palace'));
        assert.ok(restore(JSON.stringify(s)));
        advance(s, 0.5);
        assert.equal(s.status, 'playing');
      }
  assert.ok(stats('special', 'harkonnen').hp > stats('special', 'atreides').hp);
  assert.ok(stats('trike', 'ordos').speed > stats('trike', 'atreides').speed);
});
for (const h of houseOrder)
  test('Вторая квота и расширение хранилища — ' + h, () => {
    const s = createGame(h, 2);
    build(s, 'wind');
    build(s, 'refinery');
    build(s, 'silo');
    build(s, 'silo');
    assert.equal(storage(s), 3000);
    for (let i = 0; i < 6500 && s.status === 'playing'; i++) tick(s, 0.1);
    assert.equal(s.status, 'won');
    assert.ok(s.credits >= 2700);
  });

test('Пехота захватывает повреждённую ветроловушку при штурме', () => {
  const s = createGame('atreides', 3),
    u = s.objects.find((e) => e.kind === 'infantry' && e.house === s.house),
    target = s.objects.find((e) => e.kind === 'wind' && e.house !== s.house);
  u.x = target.x - 0.5;
  u.y = target.y + 0.5;
  target.hp = target.max * 0.2;
  s.seen.fill(1);
  assert.ok(order(s, u.id, 'attack', null, target.id));
  advance(s, 0.2);
  assert.equal(target.house, s.house);
  assert.equal(byId(s, u.id), undefined);
  assert.ok(power(s).supply > 0);
});
test('МСЦ разворачивается на свободной скале только один раз', () => {
  const s = createGame('atreides', 6),
    u = s.objects.find((e) => e.kind === 'trike' && e.house === s.house);
  u.kind = 'mcv';
  u.x = s.home.x - 3.5;
  u.y = s.home.y + 0.5;
  assert.ok(deploy(s, u.id));
  assert.equal(deploy(s, u.id), false);
  assert.equal(s.objects.filter((e) => e.kind === 'yard' && e.house === s.house).length, 2);
});
test('Фримены прибывают по приказу дворца, повторный вызов ждёт перезарядки', () => {
  const s = createGame('atreides', 8),
    palace = s.objects.find((e) => e.kind === 'palace');
  palace.house = s.house;
  palace.ready = 0;
  const before = s.objects.length;
  assert.ok(palacePower(s, palace.id, s.home));
  assert.equal(s.objects.length, before + 5);
  assert.equal(palacePower(s, palace.id, s.home), false);
});
test('Девиатор временно меняет сторону бронетехники', () => {
  const s = createGame('ordos', 7),
    u = s.objects.find((e) => e.kind === 'tank' && e.house === s.house),
    v = s.objects.find((e) => e.kind === 'tank' && e.house !== s.house);
  const owner = v.house;
  u.kind = 'special';
  v.x = u.x + 2;
  v.y = u.y;
  assert.ok(order(s, u.id, 'attack', null, v.id));
  advance(s, 0.2);
  assert.equal(v.house, s.house);
  u.hp = 0;
  advance(s, 19);
  assert.equal(v.house, owner);
});
test('Червь поглощает машину на песке, уход на скалу спасает её', () => {
  for (const escape of [false, true]) {
    const s = createGame('atreides', 3),
      u = s.objects.find((e) => e.house === s.house && e.kind === 'tank');
    const k = s.cells.findIndex((t) => t === 'sand');
    u.x = (k % W) + 0.5;
    u.y = Math.floor(k / W) + 0.5;
    s.wormAt = 0;
    advance(s, 4.2);
    assert.equal(s.worm?.id, u.id);
    if (escape) {
      u.x = s.home.x + 2.5;
      u.y = s.home.y + 0.5;
    }
    advance(s, 6);
    assert.equal(Boolean(byId(s, u.id)), escape);
  }
});
test('Двор ждёт размещения, казармы выпускают очередь независимо, устаревшая отмена безопасна', () => {
  const s = createSkirmish('atreides', 'ordos', 11),
    b = yard(s);
  const barracks = s.objects.find((e) => e.kind === 'barracks' && e.house === s.house);
  for (const kind of ['slab', 'wind']) assert.ok(produce(s, b.id, kind));
  const cancelled = b.queue[0].serial;
  for (const kind of ['infantry', 'infantry']) assert.ok(produce(s, barracks.id, kind));
  const count = () => s.objects.filter((e) => e.kind === 'infantry' && e.house === s.house).length;
  const before = count();
  advance(s, 2 * Math.max(types.slab.time, types.infantry.time) * 2 + 1);
  assert.equal(count(), before + 2);
  assert.equal(barracks.job, null);
  assert.equal(b.job.progress, 1);
  assert.equal(b.queue[0].progress, 0);
  const p = location(s, 'slab');
  assert.ok(place(s, b.id, p.x, p.y));
  assert.equal(b.job.serial, cancelled);
  assert.ok(applyCommand(s, { type: 'cancel', id: b.id, serial: cancelled }));
  assert.equal(applyCommand(s, { type: 'cancel', id: b.id, serial: cancelled }), false);
});
test('Отмена ветроловушки возвращает оплату за зависимый завод', () => {
  const s = createGame(),
    b = yard(s),
    initial = s.credits;
  for (const kind of ['wind', 'refinery', 'slab']) assert.ok(produce(s, b.id, kind));
  assert.ok(cancelJob(s, b.id));
  assert.equal(b.job.kind, 'slab');
  assert.equal(s.credits, initial - types.slab.cost);
  assert.deepEqual(b.queue, []);
});
