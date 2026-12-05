import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceExposure, fireCommands, groundCommands } from '../site/camp.mjs';
import { daylightAt } from '../site/daylight.mjs';
import { weatherAt, gridAt, gridSchedule, radioBulletin } from '../site/weather.mjs';
import { bagCapacity } from '../site/items.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import { hostWorld, guestWorld } from '../site/coop-world.mjs';
import { supplies, buildings, terrain } from '../site/world.mjs';
import { stoveSpot, winterPlaces } from '../site/region.mjs';
import { coldStorageOffset } from '../site/food.mjs';
import {
  createGame,
  gameMinute,
  interact,
  markMap,
  tick,
  useItem,
  dropItem,
  transferItem,
  fridgeStatus,
  containerContents,
} from '../site/simulation.mjs';

const idle = { x: 0, y: 0 };
const playing = () => {
  const g = createGame();
  g.phase = 'playing';
  g.zombies = [];
  return g;
};
const roundtrip = (g) => restoreGame(JSON.parse(JSON.stringify(captureGame(g))));
const wait = (g, n) => {
  for (let i = 0; i < n * 20; i++) tick(g, 0.05, idle);
};

test('сезоны, прогноз и длительность дня сохраняются при перезаходе', () => {
  const g = playing();
  g.weatherSeed = 125;
  g.sleepMinutes = 1440 * 11;
  const now = gameMinute(g);
  const w = weatherAt(now, g.weatherSeed);
  assert.equal(w.season, 'Зима');
  assert.equal(w.snowDepth, 4);
  assert.ok(daylightAt(1440 * 11 + 18 * 60).darkness > daylightAt(18 * 60).darkness);
  const weather = new Set();
  for (let m = now; m < now + 1440 * 8; m += 25) weather.add(weatherAt(m, g.weatherSeed).kind);
  assert.ok(weather.has('blizzard') && weather.has('snow') && weather.has('fog'));
  assert.ok(
    radioBulletin(now, g.weatherSeed, g.player).includes(
      weatherAt(w.next, g.weatherSeed).label.toLowerCase(),
    ),
  );
  assert.deepEqual(weatherAt(gameMinute(roundtrip(g)), roundtrip(g).weatherSeed), w);
  assert.notEqual(weatherAt(now, 8).next, w.next);
});

test('метель скрывает выжившего от заражённого на открытой дороге', () => {
  for (const kind of ['clear', 'blizzard']) {
    const g = createGame();
    g.phase = 'playing';
    let minute = gameMinute(g);
    while (minute < 1440 * 32 && weatherAt(minute, g.weatherSeed).kind !== kind) minute++;
    assert.equal(weatherAt(minute, g.weatherSeed).kind, kind);
    g.sleepMinutes = minute - gameMinute(g);
    Object.assign(g.player, { x: 14.5, y: 13.5 });
    const z = g.zombies[0];
    Object.assign(z, { x: 14.5, y: 17.5 });
    g.zombies = [z];
    tick(g, 0.05, idle);
    assert.equal(Boolean(z.lastSeen), kind === 'clear');
  }
});

test('у печи снег проходит две стадии и прерывание сохраняет котелок', () => {
  let g = playing();
  g.sleepMinutes = 11 * 1440;
  g.inventory.pot = 1;
  g.inventory.bottle = 1;
  g.inventory.boards = 2;
  g.inventory.lighter = 1;
  const outside = { kind: 'ground', x: 14.8, y: 14.5 };
  Object.assign(g.player, { x: 14.4, y: 14.5 });
  assert.equal(
    groundCommands(g, outside, gameMinute(g)).find((c) => c.id === 'collect-snow').disabled,
    false,
  );
  interact(g, outside, 'collect-snow');
  assert.equal(g.inventory.snowPot, 1);
  Object.assign(g.player, { x: stoveSpot.x + 0.55, y: stoveSpot.y });
  interact(g, g.stove, 'fire-light');
  interact(g, g.stove, 'snowPot');
  wait(g, 7);
  const take = (key) => {
    const p = [...g.pickups].find((p) => p.key === key);
    assert.ok(p, key);
    interact(g, p);
    assert.equal(g.inventory[key], 1);
  };
  take('meltPot');
  interact(g, g.stove, 'meltPot');
  interact(g, g.stove, 'fire-out');
  take('meltPot');
  interact(g, g.stove, 'fire-light');
  interact(g, g.stove, 'meltPot');
  g = roundtrip(g);
  wait(g, 7);
  take('boiledPot');
  const water = g.inventory.water;
  useItem(g, 'boiledPot');
  assert.equal(g.inventory.water, water + 1);
  assert.equal(g.inventory.pot, 1);
  assert.equal(g.inventory.bottle, 0);
});

test('свитер утепляет под курткой, мокрую куртку можно переодеть, положить и просушить', () => {
  let g = playing();
  const cold = playing();
  g.inventory.sweater = 1;
  useItem(g, 'sweater');
  for (const game of [cold, g]) advanceExposure(game, 5, 1440 * 12);
  assert.ok(g.player.warmth > cold.player.warmth);
  assert.equal(g.equipment.coat, 'scoutcoat');
  g.player.wetness = 67;
  g.inventory.workcoat = 1;
  useItem(g, 'workcoat');
  assert.equal(g.player.wetness, 0);
  dropItem(g, 'scoutcoat');
  g = roundtrip(g);
  interact(
    g,
    [...g.pickups].find((p) => p.key === 'scoutcoat'),
  );
  useItem(g, 'scoutcoat');
  assert.equal(g.player.wetness, 67);
  Object.assign(g.player, { x: stoveSpot.x + 0.6, y: stoveSpot.y });
  g.stove.until = 20;
  interact(g, g.stove, 'coat-hang');
  assert.equal(g.equipment.coat, 'noCoat');
  assert.equal(g.equipment.under, 'sweater');
  wait(g, 3);
  g = roundtrip(g);
  interact(g, g.stove, 'fire-out');
  const wet = g.stove.garment.wetness;
  assert.ok(wet < 60);
  wait(g, 2);
  assert.equal(g.stove.garment.wetness, wet);
  interact(g, g.stove, 'coat-take');
  assert.equal(g.player.wetness, wet);
});

test('перебои по районам совпадают со сводкой и замедляют охлаждение при перемотке времени', () => {
  const g = playing(),
    f = supplies.find((s) => s.fridge),
    grid = gridSchedule(f, g.weatherSeed);
  const another = gridSchedule({ x: 360, y: 160 }, g.weatherSeed);
  assert.notEqual(grid.first, another.first);
  const start = gameMinute(g);
  g.sleepMinutes = grid.first - start;
  assert.equal(fridgeStatus(g, f), 'отключение в районе');
  assert.ok(radioBulletin(gameMinute(g), 0, f).includes('питание вернётся'));
  const offset = (m) => coldStorageOffset(null, m, start, grid);
  assert.equal(offset(grid.first + 120) - offset(grid.first), 22.5);
  g.sleepMinutes += grid.duration;
  assert.equal(fridgeStatus(roundtrip(g), f), 'охлаждает');
  assert.equal(offset(grid.first + grid.duration + 60) - offset(grid.first + grid.duration), 45);
  assert.ok(!gridAt(another, another.first - 1).down);
});

test('гость ставит общую метку и пополняет тайник, содержимое переживает восстановление карты', () => {
  const g = playing();
  Object.assign(g.player, { x: 14.4, y: 14.5 });
  g.inventory.boards = 2;
  const spot = { kind: 'ground', x: 14.9, y: 14.5 };
  g.actorName = 'Анна';
  interact(g, spot, 'cache-build');
  const c = g.caches[0];
  assert.ok(c);
  assert.equal(c.author, 'Анна');
  assert.ok(transferItem(g, c, 'food', 'store'));
  const host = hostWorld({ world: captureGame(g), members: {} });
  const input = { token: 'peer', commands: [] };
  const peer = { id: 2, login: 'Ира', input };
  host.exchange([peer], true);
  const frame = host.snapshot();
  Object.assign(frame.members[2].save.player, { x: 14.4, y: 14.5 });
  const resumed = hostWorld(frame);
  input.commands = [
    { seq: 1, name: 'mark', point: spot, key: 'Ночлег на двоих' },
    { seq: 2, name: 'interact', ref: c },
    { seq: 3, name: 'transfer', ref: c, key: 'water', action: 'store' },
  ];
  resumed.exchange([peer], true);
  resumed.exchange([peer], true);
  const guest = guestWorld(resumed.snapshot(), 2, 'Анна');
  assert.equal(guest.pins.length, 1);
  assert.equal(guest.pins[0].author, 'Ира');
  assert.equal(guest.caches[0].author, 'Анна');
  assert.deepEqual(containerContents(guest, guest.caches[0]), { food: 1, water: 1 });
  markMap(guest, spot, '');
  assert.equal(guest.pins.length, 0);
});

test('старые сохранения и три увеличенные вместимости, доступ к зимним ориентирам', () => {
  const g = playing(),
    old = captureGame(g);
  for (const k of ['pins', 'caches', 'weatherSeed', 'gridSince']) delete old[k];
  delete old.equipment.under;
  delete old.player.wetCoats;
  old.treeCuts = [['tree:83.43530043292412:50.4366593464224', 1]];
  const loaded = restoreGame(old);
  assert.equal(loaded.equipment.under, 'shirt');
  assert.equal(bagCapacity(loaded), 28);
  for (const [key, n] of [
    ['daypack', 18],
    ['hikingpack', 46],
  ]) {
    loaded.inventory[key] = 1;
    useItem(loaded, key);
    assert.equal(bagCapacity(loaded), n);
  }
  assert.equal(terrain(Math.floor(stoveSpot.x), Math.floor(stoveSpot.y)), 'house');
  for (const point of winterPlaces)
    assert.ok(terrain(Math.floor(point.x), Math.floor(point.y)) !== 'water');
  for (const b of buildings.filter(
    (b) => (b.x === 80 && b.y === 50) || (b.x === 100 && b.y === 49),
  )) {
    assert.ok(
      !buildings.some(
        (a) => a !== b && a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y,
      ),
    );
  }
  assert.ok(fireCommands(loaded, loaded.stove).some((c) => c.id === 'fire-light'));
});
