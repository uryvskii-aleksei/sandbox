import assert from 'node:assert/strict';
import test from 'node:test';
import { guestWorld, hostWorld, targetRef } from '../site/coop-world.mjs';
import { fireCommands } from '../site/camp.mjs';
import { nextExpiry, storePortion } from '../site/food.mjs';
import { captureGame, captureSurvivor, restoreGame } from '../site/save-game.mjs';
import {
  applyTreatment,
  containerPortions,
  createGame,
  gameMinute,
  interact,
  newShift,
  tick,
  transferItem,
} from '../site/simulation.mjs';
import { buildings, doors, shopAlarmAt, supplies, windows } from '../site/world.mjs';
import { addWound } from '../site/wounds.mjs';

const idle = { x: 0, y: 0 };
const enter = { x: 1, y: -1, look: 0 };
const door = doors.find((d) => d.alarmed);
const fridge = supplies.find((s) => s.fridge);
const roundtrip = (game) => restoreGame(JSON.parse(JSON.stringify(captureGame(game))));

function playing() {
  const game = createGame({ random: () => 0.4 });
  game.phase = 'playing';
  game.zombies = [];
  return game;
}

function step(game, frames, input = idle) {
  for (let i = 0; i < frames; i++) tick(game, 0.05, input);
}

test('сирена срабатывает на вход через дверь или окно и сохраняет своё состояние', () => {
  let game = playing();
  Object.assign(game.player, door.sides[1]);
  step(game, 2);
  assert.equal(game.shopAlarms.size, 0);
  step(game, 9, enter);
  assert.ok(shopAlarmAt(game.player.x, game.player.y) === door);
  assert.ok(game.sounds.some((s) => s.kind === 'siren' && s.x === door.x && s.y === door.y));
  const until = game.shopAlarms.get(door);
  game = roundtrip(game);
  assert.equal(game.shopAlarms.get(door), until);
  step(game, 250);
  Object.assign(game.player, door.sides[1]);
  step(game, 9, enter);
  assert.equal(game.shopAlarms.get(door), until);
  assert.ok(!game.sounds.some((s) => s.kind === 'siren'));

  const pane = windows.find((win) => win.sides.some((p) => shopAlarmAt(p.x, p.y) === door));
  const outside = pane.sides.find((p) => !shopAlarmAt(p.x, p.y));
  game = playing();
  Object.assign(game.player, outside);
  interact(game, pane, 'break');
  assert.equal(game.shopAlarms.size, 0);
  interact(game, pane, 'climb');
  step(game, 30);
  assert.ok(game.shopAlarms.get(door) > game.elapsed);

  const index = buildings.findIndex((b) => b.service === 'Супермаркет');
  const fresh = newShift({ random: () => (index + 0.1) / buildings.length });
  const home = shopAlarmAt(fresh.player.x, fresh.player.y);
  assert.ok(home?.alarmed);
  assert.equal(fresh.shopAlarms.get(home), 0);
});

test('скрытый игрок может уйти, пока заражённый идёт к звучащему магазину', () => {
  const game = playing();
  const zombie = createGame().zombies[0];
  Object.assign(game.player, door.sides[1]);
  step(game, 9, enter);
  Object.assign(game.player, { x: 12, y: 14 });
  Object.assign(zombie, { x: door.x, y: door.y + 3, lastSeen: null, alerted: false });
  game.zombies = [zombie];
  const before = Math.hypot(zombie.x - door.x, zombie.y - door.y);
  step(game, 10);
  assert.ok(Math.hypot(zombie.x - door.x, zombie.y - door.y) < before);
  assert.equal(zombie.lastSeen, null);
  assert.equal(zombie.alerted, false);
});

test('гость первым включает общую сирену и управляет тем же холодильником', () => {
  const host = playing();
  const visitor = playing();
  Object.assign(visitor.player, door.sides[1]);
  const room = hostWorld({
    world: captureGame(host),
    members: { 7: { login: 'Гость', token: 'visit', ack: 0, save: captureSurvivor(visitor) } },
  });
  const send = (motion, commands = []) =>
    room.exchange(
      [{ id: 7, login: 'Гость', input: { ...motion, token: 'visit', commands } }],
      true,
    );
  send(enter);
  for (let i = 0; i < 9; i++) room.advance(0.05, idle);
  assert.ok(room.game.shopAlarms.get(door) > room.game.elapsed);
  const frame = room.snapshot();
  assert.deepEqual([...guestWorld(frame, 7, 'Хозяин').shopAlarms], [...room.game.shopAlarms]);
  Object.assign(frame.members[7].save.player, { x: fridge.x - 0.65, y: fridge.y });
  const again = hostWorld(frame);
  const commands = [{ name: 'interact', seq: 1, ref: targetRef(fridge), action: 'fridge-off' }];
  again.exchange([{ id: 7, login: 'Гость', input: { token: 'visit', commands } }], true);
  assert.equal(again.game.fridgePower.get(fridge).powered, false);
  assert.equal(guestWorld(again.snapshot(), 7, 'Хозяин').fridgePower.get(fridge).powered, false);
});

test('костёр принимает бинт с водой, возвращает материал при отмене и выдаёт одну стерильную повязку', () => {
  let game = playing();
  Object.assign(game.player, { x: 14.2, y: 14.5 });
  Object.assign(game.inventory, { lighter: 1, boards: 2, water: 0, med: 2 });
  interact(game, { kind: 'ground', x: 14.85, y: 14.5 }, 'fire-build');
  let fire = game.campfires[0];
  assert.ok(fireCommands(game, fire).find((c) => c.id === 'med').disabled);
  interact(game, fire, 'med');
  assert.equal(game.inventory.med, 2);
  game.inventory.water = 2;
  interact(game, fire, 'med');
  interact(game, fire, 'med');
  interact(game, fire, 'fire-out');
  assert.equal([...game.pickups].filter((p) => p.key === 'med').length, 1);
  interact(game, fire, 'fire-light');
  interact(game, fire, 'med');
  step(game, 30);
  game = roundtrip(game);
  fire = game.campfires[0];
  step(game, 100);
  assert.equal(fire.job, null);
  assert.equal(game.inventory.water, 0);
  assert.equal(game.inventory.bottle, 2);
  const prepared = [...game.pickups].filter((p) => p.key === 'sterileBandage');
  assert.equal(prepared.length, 1);
  interact(game, prepared[0]);
  const wound = addWound(game, 'bite');
  wound.exposureAt = game.elapsed + 1;
  wound.inflammationAt = game.elapsed + 0.2;
  applyTreatment(game, wound, 'sterileBandage');
  assert.equal(game.inventory.sterileBandage, 0);
  step(game, 22);
  assert.ok(wound.sterile && !wound.inflamed && !game.player.bleeding);
  assert.ok(game.player.infection);
  applyTreatment(game, wound, 'unbandage');
  step(game, 1);
  assert.equal(wound.inflamed, true);
});

test('холод замедляет порчу порции, перенос и загрузка не восстанавливают её свежесть', () => {
  let game = playing();
  Object.assign(game.player, { x: fridge.x - 0.65, y: fridge.y });
  const expiry = gameMinute(game) + 600;
  game.inventory.cookedMeat = 2;
  storePortion(game, 'cookedMeat', expiry);
  storePortion(game, 'cookedMeat', expiry);
  interact(game, fridge);
  assert.ok(transferItem(game, fridge, 'cookedMeat', 'store'));
  game.sleepMinutes += 360;
  assert.equal(nextExpiry(game, 'cookedMeat') - gameMinute(game), 240);
  assert.equal(containerPortions(game, fridge, 'cookedMeat')[0] - gameMinute(game), 510);
  interact(game, fridge, 'fridge-off');
  game.sleepMinutes += 60;
  const warm = containerPortions(game, fridge, 'cookedMeat')[0];
  game.sleepMinutes += 60;
  assert.equal(containerPortions(game, fridge, 'cookedMeat')[0], warm);
  game = roundtrip(game);
  assert.equal(containerPortions(game, fridge, 'cookedMeat')[0], warm);
  interact(game, fridge, 'fridge-on');
  interact(game, fridge);
  assert.ok(transferItem(game, fridge, 'cookedMeat', 'take'));
  assert.deepEqual(game.player.foodDates.cookedMeat, [expiry, warm]);
  for (let i = 0; i < 2; i++) assert.ok(transferItem(game, fridge, 'cookedMeat', 'store'));
  assert.deepEqual(containerPortions(game, fridge, 'cookedMeat'), [expiry, warm]);
  const legacy = captureGame(playing());
  delete legacy.shopAlarms;
  delete legacy.fridgePower;
  delete legacy.inventory.sterileBandage;
  const oldGame = restoreGame(legacy);
  assert.equal(oldGame.inventory.sterileBandage, 0);
  assert.equal(oldGame.fridgePower.size + oldGame.shopAlarms.size, 0);
});
