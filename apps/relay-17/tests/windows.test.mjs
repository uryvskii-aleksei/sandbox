import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createGame,
  interact,
  nearby,
  quickInteract,
  tick,
  travel,
  useItem,
} from '../site/simulation.mjs';
import { distance } from '../site/navigation.mjs';
import { windows } from '../site/world.mjs';
import { windowCommands, windowSide, windowState } from '../site/windows.mjs';

const idle = { x: 0, y: 0 };
const workshopWindow = (x) =>
  windows.find((window) => window.x === x && Math.abs(window.y - 10.66) < 0.01);
const wind = workshopWindow(20.5);
const stuck = workshopWindow(22.5);

function play(location, random) {
  const game = createGame({ random });
  game.phase = 'playing';
  const [zombie] = game.zombies;
  game.zombies = [];
  if (location) Object.assign(game.player, location);
  return { game, zombie };
}

function advance(game, seconds, input = idle) {
  for (let i = 0; i < Math.ceil(seconds / 0.05); i++) tick(game, 0.05, input);
}

test('персонаж подходит к раме и перелезает только через открытое окно', () => {
  const { game } = play();
  interact(game, wind, 'open');
  assert.equal(windowState(game, wind).mode, 'closed');
  travel(game, wind, { target: wind, action: 'open' });
  assert.ok(game.order);
  advance(game, 9);
  assert.equal(game.order, null);
  assert.equal(windowState(game, wind).mode, 'open');
  assert.equal(nearby(game), wind);

  const before = windowSide(game.player, wind);
  interact(game, wind, 'climb');
  assert.ok(game.player.climb);
  assert.ok(game.player.stamina < 100);
  advance(game, 0.3, { x: 1, y: 0 });
  assert.ok(game.player.climb);
  advance(game, 0.7);
  const after = windowSide(game.player, wind);
  assert.equal(after, 1 - before);
  assert.ok(distance(game.player, wind.sides[after]) < 0.001);
  assert.equal(game.player.health, 100);
});

test('первое E открывает створку, второе запускает перелезание', () => {
  const { game } = play(wind.sides[1]);
  quickInteract(game);
  assert.equal(windowState(game, wind).mode, 'open');
  assert.equal(game.player.climb, null);
  quickInteract(game);
  assert.ok(game.player.climb);
  advance(game, 1);
  assert.equal(windowSide(game.player, wind), 0);
});

test('шторы закрывают обзор, открытая рама видна зомби и он запоминает точку', () => {
  const { game, zombie } = play(wind.sides[0]);
  interact(game, wind, 'curtain-close');
  assert.equal(game.curtains.has(wind), true);
  assert.equal(windowState(game, wind).mode, 'closed');
  assert.equal(game.blocked(wind.x, wind.y, 0), true);
  assert.equal(game.sightBlocked(wind.x, wind.y, 0), true);
  Object.assign(zombie, wind.sides[1], { patrol: 1 });
  game.zombies = [zombie];

  advance(game, 0.6);
  assert.equal(zombie.alerted, false);
  assert.equal(windowState(game, wind).hits, undefined);
  interact(game, wind, 'curtain-open');
  advance(game, 0.15);
  assert.equal(zombie.alerted, true);
  assert.ok(windowState(game, wind).hits > 0);
  const seen = zombie.lastSeen;

  interact(game, wind, 'curtain-close');
  Object.assign(game.player, { x: 9.7, y: 21.2 });
  advance(game, 0.5);
  assert.deepEqual(zombie.lastSeen, seen);
  advance(game, 9);
  assert.equal(zombie.alerted, false);
  assert.equal(zombie.lastSeen, null);
});

test('снаружи до штор не дотянуться, стекло ломается отдельно от ткани', () => {
  const { game } = play(wind.sides[1]);
  interact(game, wind, 'curtain-close');
  assert.equal(game.curtains.has(wind), false);

  Object.assign(game.player, wind.sides[0]);
  interact(game, wind, 'curtain-close');
  quickInteract(game, 'F');
  assert.equal(windowState(game, wind).mode, 'broken');
  assert.equal(game.curtains.has(wind), true);
  assert.equal(game.sightBlocked(wind.x, wind.y, 0), true);
});

test('заклинившее окно можно разбить, звук ведёт заражённого к раме', () => {
  const { game, zombie } = play(stuck.sides[1]);
  Object.assign(zombie, { x: 22.5, y: 18.3 });
  game.zombies = [zombie];
  const before = distance(zombie, stuck);
  interact(game, stuck, 'open');
  assert.equal(windowState(game, stuck).mode, 'closed');
  assert.equal(game.sounds.length, 0);
  interact(game, stuck, 'break');
  assert.equal(windowState(game, stuck).mode, 'broken');
  advance(game, 0.3);
  assert.equal(zombie.alerted, false);
  assert.ok(distance(zombie, stuck) < before);
});

test('осколки ранят, края экрана получают сигнал урона, бинт останавливает кровь', () => {
  const { game } = play(stuck.sides[1], () => 0.1);
  quickInteract(game, 'F');
  assert.equal(windowState(game, stuck).mode, 'broken');
  quickInteract(game);
  advance(game, 0.95);
  assert.ok(game.player.health < 100);
  assert.ok(game.player.bleeding > 0);
  assert.ok(game.player.hit > 0);
  const cutHealth = game.player.health;
  advance(game, 0.7);
  assert.ok(game.player.health < cutHealth);
  assert.ok(game.player.hit > 0);

  useItem(game, 'med');
  const bandaged = game.player.health;
  advance(game, 1);
  assert.equal(game.inventory.med, 0);
  assert.equal(game.player.bleeding, 0);
  assert.equal(game.player.health, bandaged);
  assert.equal(game.player.hit, 0);
});

test('после уборки осколков рама остаётся проходимой и не ранит', () => {
  const { game } = play(stuck.sides[0]);
  interact(game, stuck, 'break');
  interact(game, stuck, 'clear');
  assert.equal(windowState(game, stuck).mode, 'clear');
  assert.equal(windowCommands(game, stuck)[0].id, 'climb');
  interact(game, stuck);
  advance(game, 1);
  assert.equal(windowSide(game.player, stuck), 1);
  assert.equal(game.player.health, 100);
});

test('ветер шумит через открытую створку, фиксация останавливает шум', () => {
  const { game } = play(wind.sides[1]);
  interact(game, wind, 'open');
  advance(game, 6.1);
  assert.ok(game.sounds.some((sound) => sound.radius > 8));
  interact(game, wind, 'latch');
  advance(game, 9);
  assert.equal(windowState(game, wind).mode, 'open');
  assert.equal(windowState(game, wind).rattleAt, 0);
  assert.equal(game.sounds.length, 0);
});

test('заражённый перелезает в открытое окно, створкой нельзя его протолкнуть', () => {
  const { game, zombie } = play(wind.sides[0]);
  Object.assign(zombie, wind.sides[1]);
  game.zombies = [zombie];
  interact(game, wind, 'open');
  advance(game, 0.1);
  assert.ok(zombie.climb);
  interact(game, wind, 'close');
  assert.equal(windowState(game, wind).mode, 'open');
  advance(game, 1.45);
  assert.equal(zombie.climb, null);
  assert.equal(windowSide(zombie, wind), 0);
});

for (const [need, item] of [
  ['food', 'food'],
  ['water', 'water'],
]) {
  test(`истощение ${need} включает подсветку, после пополнения она гаснет`, () => {
    const { game } = play();
    game.player[need] = 0;
    advance(game, 1);
    assert.ok(game.player.health < 100);
    assert.ok(game.player.hit > 0);
    const health = game.player.health;
    useItem(game, item);
    advance(game, 1);
    assert.equal(game.player.health, health);
    assert.equal(game.player.hit, 0);
  });
}
