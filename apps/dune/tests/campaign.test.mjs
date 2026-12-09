import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignHouses, houseOrder, assignSides, stats, types } from '../site/data.js';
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
import { productionHelp } from '../site/production-help.js';
import { applyCommand } from '../site/commands.js';
import { W, H, index, blocked, pathTo, mapSizes, landscapes, groundRoute } from '../site/map.js';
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
for (const h of campaignHouses)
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
  assert.equal(b.completed[0].progress, 1);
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
  for (const h of campaignHouses)
    for (let level = 1; level <= 9; level++)
      for (let route = 0; route <= 1; route++) {
        const s = createGame(h, level, route);
        assert.equal(s.cells.length, W * H);
        assert.equal(s.cells[index(s.home.x, s.home.y)], 'rock');
        assert.ok(location(s, 'wind'));
        assert.equal(available(s, yard(s), 'research'), false);
        if (level === 9)
          assert.ok(
            s.objects.some(
              (e) => e.house === (h === 'corrino' ? 'harkonnen' : 'corrino') && e.kind === 'palace',
            ),
          );
        assert.ok(restore(JSON.stringify(s)));
        advance(s, 0.5);
        assert.equal(s.status, 'playing');
      }
  assert.ok(stats('special', 'harkonnen').hp > stats('special', 'atreides').hp);
  assert.ok(stats('trike', 'ordos').speed > stats('trike', 'atreides').speed);
});
for (const h of campaignHouses)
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
test('Готовые заказы двора ждут независимо от казарм, устаревшая отмена безопасна', () => {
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
  assert.deepEqual(
    b.completed.map((j) => j.kind),
    ['slab', 'wind'],
  );
  assert.equal(b.job, null);
  const p = location(s, 'slab');
  assert.ok(place(s, b.id, p.x, p.y));
  assert.equal(b.completed[0].serial, cancelled);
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
test('Стартовые сооружения всех домов занимают бетон по всему основанию', () => {
  for (const s of [
    createGame('ordos', 1),
    createGame('atreides', 9),
    createSkirmish('harkonnen', ['ordos', 'atreides'], 17),
  ]) {
    const paved = new Set();
    for (const e of s.objects.filter((e) => e.w))
      for (let y = e.y; y < e.y + e.h; y++)
        for (let x = e.x; x < e.x + e.w; x++) {
          const i = index(x, y);
          paved.add(i);
          assert.equal(s.slabs[i], true);
          assert.equal(s.cells[i], 'rock');
        }
    assert.equal(s.slabs.filter(Boolean).length, paved.size);
  }
});
test('Две независимые базы ведут производство, сражаются между собой и обе нужны для победы', () => {
  const s = createSkirmish('atreides', ['ordos', 'harkonnen'], 17);
  assert.equal(s.width, 52);
  assert.equal(s.height, 40);
  const yards = s.objects.filter((e) => e.kind === 'yard');
  assert.equal(new Set(yards.map((e) => e.house)).size, 3);
  assert.equal(new Set(yards.map((e) => index(e.x, e.y))).size, 3);
  const count = (h) => s.objects.filter((e) => !e.w && e.house === h).length;
  const before = count('harkonnen');
  s.rivalCredits.ordos = 0;
  s.enemyBuild = 0;
  s.think = 0;
  s.raid = 0;
  tick(s, 0.1);
  const factory = s.objects.find((e) => e.house === 'harkonnen' && e.kind === 'barracks');
  assert.equal(factory.job?.kind, 'infantry');
  assert.equal(count('harkonnen'), before);
  assert.equal(s.rivalCredits.ordos, 0);
  assert.ok(s.objects.some((e) => e.house === 'ordos' && byId(s, e.target)?.house === 'harkonnen'));
  advance(s, types.infantry.time + 0.2);
  assert.equal(count('harkonnen'), before + 1);
  assert.deepEqual(restore(JSON.stringify(s)).opponents, ['ordos', 'harkonnen']);
  for (const h of s.opponents) {
    s.objects.filter((e) => e.w && e.house === h).forEach((e) => (e.hp = 0));
    tick(s, 0.1);
    assert.equal(s.status, h === 'ordos' ? 'playing' : 'won');
  }
  assert.throws(() => createSkirmish('ordos', ['ordos', 'atreides']));
  assert.throws(() => createSkirmish('ordos', ['atreides', 'atreides']));
});
test('Партия со старой сеткой сохраняет индексы и одиночного соперника', () => {
  const s = createSkirmish('atreides', 'harkonnen', 21);
  delete s.width;
  delete s.height;
  delete s.opponents;
  delete s.rivalCredits;
  for (const key of ['seen', 'cells', 'spice', 'slabs']) s[key] = s[key].slice(0, 34 * 28);
  s.objects = s.objects.filter((e) => e.x < 30 && e.y < 26);
  s.enemySites = [];
  s.camera = { x: 33, y: 27 };
  s.cells[27 * 34 + 33] = 'ridge';
  const old = restore(JSON.stringify(s));
  assert.ok(old);
  assert.equal(old.width, 34);
  assert.equal(blocked(old, 33, 27), true);
  assert.equal(blocked(old, 34, 1), true);
  assert.deepEqual(old.opponents, ['harkonnen']);
});
test('Очередь казарм использует текущий флаг при выпуске и сохраняет его отдельно от заказов', () => {
  const s = createSkirmish('atreides', 'ordos', 191);
  const b = s.objects.find((e) => e.kind === 'barracks' && e.house === s.house);
  const cmd = (point) => ({ type: 'rally', id: b.id, point });
  assert.ok(produce(s, b.id, 'infantry'));
  assert.ok(produce(s, b.id, 'infantry'));
  const goal = { x: s.home.x - 4 + 0.5, y: s.home.y + 0.5 };
  assert.ok(applyCommand(s, cmd(goal)));
  assert.deepEqual(restore(JSON.stringify(s)).objects.find((e) => e.id === b.id).rally, goal);
  assert.equal(applyCommand(s, { ...cmd(goal), id: yard(s).id }), false);
  assert.equal(applyCommand(s, cmd({ x: -1, y: 0 })), false);
  const first = s.nextId;
  advance(s, 35);
  const troops = s.objects.filter(
    (e) => e.kind === 'infantry' && e.house === s.house && e.id >= first,
  );
  assert.equal(troops.length, 2);
  assert.ok(troops.some((e) => e.x === goal.x && e.y === goal.y));
  assert.equal(new Set(troops.map((e) => index(e.x, e.y))).size, 2);
  assert.ok(applyCommand(s, cmd(null)));
  assert.equal(b.rally, undefined);
});
test('У всех заказов каждого дома есть описание назначения', () => {
  for (const h of houseOrder)
    for (const [k, t] of Object.entries(types))
      if (t.producer) assert.ok(productionHelp(k, h)?.trim(), h + ' ' + k);
  assert.equal(new Set(houseOrder.map((h) => productionHelp('palace', h))).size, 6);
});
test('Космопорт доставляет весь оплаченный груз одним рейсом и разводит технику к флагу', () => {
  let s = createSkirmish('atreides', 'ordos', 240);
  build(s, 'starport');
  const id = s.objects.find((e) => e.kind === 'starport').id,
    getPort = () => byId(s, id);
  const buy = (kind) => applyCommand(s, { type: 'produce', id, kind });
  const cancel = (serial) => applyCommand(s, { type: 'cancel', id, serial });
  const before = s.credits;
  assert.ok(buy('trike'));
  const arrival = getPort().freightAt,
    initial = getPort().job;
  advance(s, 2);
  assert.ok(buy('quad'));
  assert.ok(buy('tank'));
  const paid = getPort().queue.reduce((sum, j) => sum + j.paid, 0);
  assert.ok(cancel(initial.serial));
  assert.equal(cancel(initial.serial), false);
  assert.equal(s.credits, before - paid);
  assert.equal(getPort().freightAt, arrival);
  assert.ok(applyCommand(s, { type: 'rally', id, point: { x: s.home.x - 4, y: s.home.y } }));
  s = restore(JSON.stringify(s));
  const start = s.nextId,
    units = () =>
      s.objects.filter(
        (e) => e.id >= start && e.house === s.house && ['tank', 'quad'].includes(e.kind),
      );
  advance(s, arrival - s.clock - 0.3);
  assert.equal(units().length, 0);
  advance(s, 0.4);
  assert.deepEqual(
    units().map((e) => e.kind),
    ['quad', 'tank'],
  );
  assert.equal(new Set(units().map((e) => index(e.dest.x, e.dest.y))).size, 2);
  assert.equal(getPort().job, null);
  assert.equal(getPort().freightAt, undefined);
  assert.ok(buy('trike'));
  assert.ok(getPort().freightAt > arrival);
  assert.ok(cancel(getPort().job.serial));
  assert.equal(getPort().freightAt, undefined);
});
test('Старый заказ и частично разгруженный фрегат переживают загрузку при перекрытом выезде', () => {
  let s = createSkirmish('atreides', 'ordos', 240);
  build(s, 'starport');
  const id = s.objects.find((e) => e.kind === 'starport').id,
    port = () => byId(s, id);
  for (const k of ['tank', 'quad']) assert.ok(produce(s, id, k));
  delete port().freightAt;
  port().job.progress = 0.5;
  s = restore(JSON.stringify(s));
  const eta = port().freightAt;
  assert.ok(eta > s.clock && eta < s.clock + 18);
  for (let y = port().y - 1; y <= port().y + port().h; y++)
    for (let x = port().x - 1; x <= port().x + port().w; x++) s.cells[index(x, y)] = 'ridge';
  const first = s.nextId,
    count = () =>
      s.objects.filter(
        (e) => e.id >= first && e.house === s.house && ['tank', 'quad'].includes(e.kind),
      ).length;
  advance(s, eta - s.clock + 0.2);
  assert.equal(count(), 0);
  assert.equal(cancelJob(s, id), false);
  assert.equal(produce(s, id, 'quad'), false);
  const open = { x: port().x - 1, y: port().y - 1 };
  s.cells[index(open.x, open.y)] = 'rock';
  tick(s, 0.1);
  assert.equal(count(), 1);
  assert.equal(port().job.kind, 'quad');
  s = restore(JSON.stringify(s));
  advance(s, 1);
  assert.equal(count(), 1);
  const tank = s.objects.find((e) => e.id >= first && e.house === s.house && e.kind === 'tank');
  tank.x = port().x + port().w + 2.5;
  tick(s, 0.1);
  assert.equal(count(), 2);
  advance(s, 1);
  assert.equal(count(), 2);
  assert.equal(port().job, null);
});
test('Ветроловушка заказывается первой и размещается на большой плите из второго заказа', () => {
  let s = createSkirmish('atreides', 'ordos', 240);
  const id = yard(s).id;
  assert.ok(produce(s, id, 'wind'));
  const wind = yard(s).job.serial;
  assert.ok(produce(s, id, 'slab4'));
  const slab = yard(s).queue[0].serial;
  advance(s, 20);
  s = restore(JSON.stringify(s));
  assert.deepEqual(
    yard(s).completed.map((j) => j.serial),
    [wind, slab],
  );
  const p = location(s, 'slab4');
  const placeOne = (serial) => applyCommand(s, { type: 'place', id, serial, point: p });
  assert.ok(placeOne(slab));
  assert.equal(placeOne(slab), false);
  assert.equal(applyCommand(s, { type: 'cancel', id, serial: slab }), false);
  assert.ok(placeOne(wind));
  const built = s.objects.find((e) => e.kind === 'wind' && e.x === p.x && e.y === p.y);
  assert.equal(built.hp, built.max);
  assert.equal(yard(s).completed.length, 0);
});
test('Сохранение со старым готовым заказом продолжает очередь и сохраняет предпосылки', () => {
  let s = createGame('atreides', 2);
  const id = yard(s).id,
    initialCredits = s.credits;
  assert.ok(produce(s, id, 'wind'));
  assert.ok(produce(s, id, 'refinery'));
  yard(s).job.progress = 1;
  delete yard(s).job.serial;
  s = restore(JSON.stringify(s));
  assert.equal(yard(s).completed[0].kind, 'wind');
  assert.equal(yard(s).job.kind, 'refinery');
  const cancel = { type: 'cancel', id, serial: yard(s).completed[0].serial };
  assert.ok(applyCommand(s, cancel));
  assert.equal(yard(s).job, null);
  assert.equal(applyCommand(s, cancel), false);
  assert.equal(s.credits, initialCredits);
});

test('Размер, ландшафт и 2–12 независимых баз сохраняются вместе с составом схватки', () => {
  for (const size of mapSizes)
    for (const land of Object.keys(landscapes))
      for (const n of [2, 6, 8, 12]) {
        const player = 'vernius',
          sides = assignSides(
            player,
            Array.from({ length: n - 1 }, (_, i) => houseOrder[(i + 3) % 6]),
          );
        const s = createSkirmish(player, sides, 81, size, land);
        assert.equal(s.width, size.width);
        assert.equal(s.height, size.height);
        assert.equal(s.cells.length, size.width * size.height);
        const yards = s.objects.filter((e) => e.kind === 'yard');
        assert.equal(yards.length, n);
        assert.equal(new Set(yards.map((e) => e.house)).size, n);
        const covered = new Set();
        for (const b of s.objects.filter((e) => e.w))
          for (let j = b.y; j < b.y + b.h; j++)
            for (let i = b.x; i < b.x + b.w; i++) {
              const k = j * s.width + i;
              assert.ok(s.slabs[k] && !covered.has(k));
              covered.add(k);
            }
        const copy = restore(JSON.stringify(s));
        assert.deepEqual(copy.opponents, sides);
        assert.equal(copy.landscape, land);
        const crew = s.objects.find((e) => e.kind === 'harvester' && e.house === player);
        for (const b of yards)
          assert.ok(
            groundRoute(s, crew, (x, y) => Math.hypot(x - b.x, y - b.y) < 3.5),
            'путь к ' + b.house,
          );
      }
});
test('Несколько экспедиций одного дома противостоят друг другу до падения последней базы', () => {
  const sides = assignSides('corrino', Array(11).fill('corrino'));
  const s = createSkirmish('corrino', sides, 10, mapSizes[2], 'basin');
  assert.equal(sides.at(-1), 'corrino-12');
  assert.ok(restore(JSON.stringify(s)));
  s.rivalCredits[sides[0]] = 0;
  s.enemyBuild = s.raid = s.think = 0;
  tick(s, 0.1);
  assert.equal(s.rivalCredits[sides[0]], 0);
  assert.ok(s.rivalCredits[sides[1]] > 0);
  for (const h of sides) {
    for (const b of s.objects.filter((e) => e.house === h && e.w)) b.hp = 0;
    tick(s, 0.1);
    assert.equal(s.status, h === sides.at(-1) ? 'won' : 'playing');
  }
});
test('Тип карты изменяет рельеф и запас пряности при одинаковых стартах', () => {
  const sides = assignSides('ecaz', ['corrino', 'vernius', 'ordos', 'atreides', 'harkonnen']);
  const make = (land) => createSkirmish('ecaz', sides, 21, mapSizes[1], land);
  const plain = make('classic'),
    ridge = make('ridges'),
    basin = make('basin');
  assert.deepEqual(plain.starts, ridge.starts);
  assert.deepEqual(ridge.starts, basin.starts);
  assert.ok(
    ridge.cells.filter((t) => t === 'ridge').length >
      plain.cells.filter((t) => t === 'ridge').length,
  );
  assert.ok(basin.spice.reduce((a, b) => a + b) > plain.spice.reduce((a, b) => a + b));
});
test('Способности новых домов действуют на карте и указываются в справке', () => {
  for (const h of ['corrino', 'ecaz', 'vernius']) {
    const s = createSkirmish(h, 'ordos', 81),
      b = yard(s);
    b.kind = 'palace';
    b.ready = 0;
    const u = s.objects.find((e) => e.house === h && e.kind === 'tank');
    u.hp = 1;
    const before = s.objects.length;
    const p = h === 'vernius' ? { x: 30, y: 20 } : u;
    assert.ok(palacePower(s, b.id, p));
    if (h === 'corrino') assert.equal(s.objects.length, before + 4);
    if (h === 'ecaz') assert.ok(u.hp > 1);
    if (h === 'vernius') assert.ok(s.seen[20 * s.width + 30]);
    assert.ok(productionHelp('special', h));
  }
});
