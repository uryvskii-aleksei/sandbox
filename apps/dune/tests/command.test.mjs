import test from 'node:test';
import assert from 'node:assert/strict';
import { createSkirmish, tick, restore, order, storage, byId } from '../site/game.js';
import { controllable, unitsInBox, saveGroup, commandUnits } from '../site/groups.js';
import { applyCommand } from '../site/commands.js';
import { index, W, H } from '../site/map.js';
const game = () => createSkirmish('atreides', 'ordos', 210);
const unit = (s, kind) => s.objects.find((e) => e.kind === kind && e.house === s.house);
function until(s, check, seconds = 80) {
  for (let i = 0; i < seconds * 10 && !check(); i++) tick(s, 0.1);
  assert.ok(check(), 'не выполнено за ' + seconds + ' игровых секунд');
}
test('Два полных рейса со стартовым бюджетом одиночной игры и без ручного вмешательства', () => {
  const s = game(),
    h = unit(s, 'harvester');
  const initial = s.credits;
  for (let n = 1; n <= 2; n++) {
    until(s, () => h.order === 'return' && h.cargo > 179);
    until(s, () => h.order === 'harvest' && h.cargo === 0);
    assert.equal(Math.round(s.credits), initial + n * 180);
  }
});
test('Ручной приказ на поле, частичная разгрузка на выбранном заводе и возврат к добыче', () => {
  const s = game(),
    h = unit(s, 'harvester'),
    ref = unit(s, 'refinery');
  const k = s.spice.findIndex((n, i) => n > 30 && s.seen[i]);
  const patch = { x: (k % W) + 0.5, y: Math.floor(k / W) + 0.5 };
  assert.equal(commandUnits(s, [h], 'move', patch), 1);
  until(s, () => h.cargo >= 25);
  const amount = h.cargo;
  assert.equal(index(h.x, h.y), k);
  assert.equal(commandUnits(s, [h], '', ref, ref), 1);
  assert.equal(h.order, 'return');
  until(s, () => s.earned >= amount - 0.001 && h.cargo === 0);
  until(s, () => h.cargo > 15);
  assert.equal(index(h.x, h.y), k);
});
test('Полный склад удерживает груз и продолжает разгрузку при освобождении места', () => {
  const s = game(),
    h = unit(s, 'harvester'),
    ref = unit(s, 'refinery');
  s.credits = s.reserve + storage(s);
  h.x = ref.x - 0.5;
  h.y = ref.y + 0.5;
  h.cargo = 80;
  order(s, h.id, 'return');
  until(s, () => h.docking?.phase === 'unload');
  tick(s, 0.1);
  assert.equal(h.cargo, 80);
  assert.equal(s.earned, 0);
  s.credits -= 100;
  until(s, () => h.cargo === 0, 5);
  assert.equal(s.earned, 80);
  until(s, () => h.cargo > 0);
});
test('Недоступная залежь уступает доступной, рейс переживает сохранение', () => {
  let s = game(),
    h = unit(s, 'harvester');
  s.cells.fill('sand');
  s.spice.fill(0);
  s.seen.fill(1);
  const x = Math.floor(h.x),
    y = Math.floor(h.y);
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) s.cells[index(x + 3 + i, y + j)] = 'ridge';
  const sealed = index(x + 3, y),
    open = index(x - 2, y + 3);
  s.spice[sealed] = s.spice[open] = 80;
  s.cells[sealed] = s.cells[open] = 'spice';
  order(s, h.id, 'harvest', { x: x + 3.5, y: y + 0.5 });
  until(s, () => h.cargo > 10);
  assert.equal(index(h.x, h.y), open);
  s = restore(JSON.stringify(s));
  h = unit(s, 'harvester');
  until(s, () => s.earned >= 80);
  assert.equal(s.spice[sealed], 80);
});
test('Рамка в обе стороны, разные места сбора, групповые приказы и сохранение номеров', () => {
  const s = game(),
    picked = unitsInBox(s, { x: W, y: H }, { x: 0, y: 0 });
  assert.deepEqual(picked, unitsInBox(s, { x: 0, y: 0 }, { x: W, y: H }));
  const group = controllable(s, picked);
  assert.ok(group.length >= 4);
  assert.ok(group.every((e) => e.house === s.house && !e.w));
  saveGroup(s, '1', picked);
  const other = group.slice(0, 2);
  saveGroup(
    s,
    '0',
    other.map((e) => e.id),
  );
  const dest = { x: s.home.x + 4.5, y: s.home.y + 3.5 };
  assert.equal(commandUnits(s, group, 'move', dest), group.length);
  assert.equal(new Set(group.map((u) => index(u.dest.x, u.dest.y))).size, group.length);
  const rival = s.objects.find((e) => e.house !== s.house);
  assert.ok(commandUnits(s, group, 'attack', rival, rival) > 0);
  assert.equal(unit(s, 'tank').target, rival.id);
  assert.notEqual(unit(s, 'harvester').order, 'attack');
  const copy = restore(JSON.stringify(s));
  assert.deepEqual(copy.groups, s.groups);
  byId(copy, picked[0]).hp = 0;
  byId(copy, picked[1]).house = 'ordos';
  assert.equal(controllable(copy, copy.groups['1']).length, group.length - 2);
});
test('Группа охраняет харвестер на поле и у завода, стреляет и принимает новый приказ', () => {
  let s = game();
  const h = unit(s, 'harvester'),
    tank = unit(s, 'tank'),
    trike = unit(s, 'trike');
  const ids = [tank.id, trike.id, h.id];
  const cmd = { type: 'units', ids, mode: '', target: h.id, point: { x: h.x, y: h.y } };
  assert.ok(applyCommand(s, cmd));
  assert.equal(h.order, 'harvest');
  s = restore(JSON.stringify(s));
  const leader = byId(s, h.id),
    guard = byId(s, tank.id),
    scout = byId(s, trike.id);
  const nearby = () =>
    [guard, scout].every((u) => Math.hypot(u.x - leader.x, u.y - leader.y) < 3.5);
  until(s, () => leader.cargo > 0 && nearby());
  assert.notDeepEqual(guard.dest, scout.dest);
  const enemy = s.objects.find((e) => e.kind === 'infantry' && e.house !== s.house);
  enemy.x = guard.x + 0.9;
  enemy.y = guard.y;
  until(s, () => enemy.hp < enemy.max, 4);
  enemy.hp = 0;
  until(s, () => s.earned > 0 && nearby());
  assert.equal(guard.escortId, leader.id);
  assert.equal(scout.order, 'escort');
  assert.ok(order(s, scout.id, 'move', { x: scout.x, y: scout.y }));
  assert.equal(scout.escortId, undefined);
  leader.hp = 0;
  tick(s, 0.1);
  assert.equal(guard.order, 'guard');
  assert.equal(guard.escortId, undefined);
});
test('Харвестеры разгружаются по одному, сохранение в боксе и новый приказ сохраняют груз', () => {
  let s = game();
  let h = unit(s, 'harvester'),
    ref = unit(s, 'refinery');
  h.x = ref.x + 1.5;
  h.y = ref.y + ref.h + 0.5;
  h.cargo = 80;
  order(s, h.id, 'return', null, ref.id);
  const other = { ...h, id: s.nextId++, path: [], cargo: 70 };
  s.objects.push(other);
  until(s, () => h.docking?.phase === 'in');
  assert.ok(!other.docking);
  s = restore(JSON.stringify(s));
  assert.ok(s);
  h = byId(s, h.id);
  ref = byId(s, ref.id);
  until(s, () => h.docking?.phase === 'unload');
  assert.ok(!byId(s, other.id).docking);
  tick(s, 0.1);
  const cargo = h.cargo;
  assert.equal(cargo, 70);
  assert.ok(order(s, h.id, 'guard'));
  assert.equal(h.docking.phase, 'out');
  s = restore(JSON.stringify(s));
  assert.ok(s);
  h = byId(s, h.id);
  until(s, () => h.order === 'guard' && !h.docking);
  assert.equal(h.cargo, cargo);
  until(s, () => byId(s, other.id).cargo === 0);
  assert.equal(s.earned, 80);
});
test('Потеря завода при въезде освобождает машину с грузом', () => {
  const s = game(),
    h = unit(s, 'harvester'),
    ref = unit(s, 'refinery');
  h.cargo = 72;
  order(s, h.id, 'return', null, ref.id);
  until(s, () => h.docking?.phase === 'in' && h.docking.progress > 0.4);
  ref.hp = 0;
  tick(s, 0.1);
  assert.ok(!h.docking);
  assert.equal(h.cargo, 72);
});

test('Продажа возвращает стоимость с учётом прочности и оплаченные заказы, сохраняет бетон', () => {
  const s = game(),
    b = unit(s, 'barracks');
  const cash = s.credits,
    slabs = [...s.slabs];
  b.hp = b.max / 2;
  assert.ok(applyCommand(s, { type: 'produce', id: b.id, kind: 'infantry' }));
  assert.ok(applyCommand(s, { type: 'produce', id: b.id, kind: 'infantry' }));
  assert.ok(applyCommand(s, { type: 'sell', id: b.id }));
  assert.equal(s.credits, cash + 75);
  assert.deepEqual(s.slabs, slabs);
  assert.equal(byId(s, b.id), undefined);
  assert.equal(applyCommand(s, { type: 'sell', id: b.id }), false);
  assert.equal(applyCommand(s, { type: 'sell', id: unit(s, 'trike').id }), false);
  assert.equal(
    applyCommand(s, { type: 'sell', id: s.objects.find((e) => e.house !== s.house && e.w).id }),
    false,
  );
  assert.equal(restore(JSON.stringify(s)).credits, cash + 75);
});
