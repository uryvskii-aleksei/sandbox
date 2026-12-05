import assert from 'node:assert/strict';
import test from 'node:test';
import { hostWorld, guestWorld, targetRef } from '../site/coop-world.mjs';
import { makeBedroll } from '../site/camp.mjs';
import { bindItem, items } from '../site/items.mjs';
import { nextExpiry, shelfLife, storePortion } from '../site/food.mjs';
import { captureGame, restoreGame } from '../site/save-game.mjs';
import {
  containerContents,
  transferItem,
  createGame,
  quickInteract,
  interact,
  gameMinute,
  craftItem,
  tick,
  swing,
  useItem,
  dropItem,
} from '../site/simulation.mjs';
import { supplies } from '../site/world.mjs';

const idle = { x: 0, y: 0 };
function play() {
  const game = createGame({ random: () => 0 });
  game.phase = 'playing';
  game.zombies = [];
  Object.assign(game.player, { x: 14.5, y: 14.5 });
  return game;
}
const load = (game) => restoreGame(JSON.parse(JSON.stringify(captureGame(game))));
test('усталость ускоряет расход сил, взгляд независим от шага, сон в спальнике снимает усталость', () => {
  let game = play();
  const rested = play();
  game.player.fatigue = 95;
  for (const g of [game, rested]) tick(g, 0.15, { x: 1, y: 0, sprint: true, look: 6 });
  assert.equal(game.player.heading, 6);
  assert.ok(game.player.stamina < rested.player.stamina);
  game.inventory.bedroll = 1;
  useItem(game, 'bedroll');
  quickInteract(game);
  assert.equal(game.sleep.bed, game.bedrolls[0]);
  game = load(game);
  assert.equal(game.sleep.bed, game.bedrolls[0]);
  const minute = gameMinute(game);
  for (let i = 0; i < 120; i++) tick(game, 0.05, idle);
  assert.ok(gameMinute(game) - minute >= 360);
  assert.equal(game.sleep, null);
  assert.equal(game.player.fatigue, 0);
  interact(game, game.bedrolls[0], 'bedroll-pack');
  assert.equal(game.inventory.bedroll, 1);
  assert.equal(game.bedrolls.length, 0);
});
test('запасная одежда даёт тряпки и бинты, слоты переживают загрузку и перестановку', () => {
  const game = play();
  game.inventory.workcoat = 1;
  craftItem(game, 'workcoat');
  assert.equal(game.inventory.rags, 3);
  assert.equal(game.equipment.coat, 'scoutcoat');
  craftItem(game, 'rags');
  assert.equal(game.inventory.rags, 1);
  assert.equal(game.inventory.med, 2);
  craftItem(game, 'rags');
  assert.equal(game.inventory.med, 2);
  bindItem(game, 'rags', 9);
  bindItem(game, 'water', 9);
  const slots = load(game).player.hotbar;
  assert.equal(slots[0], 'rags');
  assert.equal(slots[8], 'water');
  const old = captureGame(game);
  delete old.player.hotbar;
  delete old.player.fatigue;
  delete old.player.freshSince;
  delete old.player.foodDates;
  const migrated = restoreGame(old);
  assert.deepEqual(migrated.player.hotbar.slice(0, 3), ['water', 'food', 'med']);
  assert.equal(migrated.player.fatigue, 0);
});
test('порции сохраняют свежесть в контейнере и на земле, отравление лечится таблетками', () => {
  let game = play();
  const crate = supplies[0];
  Object.assign(game.player, { x: crate.x - 0.82, y: crate.y, food: 5 });
  const stale = gameMinute(game) + 10,
    fresh = gameMinute(game) + shelfLife('oatBar');
  game.inventory.oatBar = 2;
  storePortion(game, 'oatBar', fresh);
  storePortion(game, 'oatBar', stale);
  interact(game, crate);
  assert.ok(transferItem(game, crate, 'oatBar', 'store'));
  assert.equal(nextExpiry(game, 'oatBar'), fresh);
  game = load(game);
  interact(game, crate);
  assert.equal(containerContents(game, crate).oatBar, 1);
  assert.ok(transferItem(game, crate, 'oatBar', 'take'));
  dropItem(game, 'oatBar');
  const dropped = [...game.pickups].find((p) => p.key === 'oatBar' && p.expires === stale);
  assert.ok(dropped);
  interact(game, dropped);
  assert.equal(nextExpiry(game, 'oatBar'), stale);
  game.random = () => 0;
  useItem(game, 'oatBar');
  assert.equal(game.player.foodPoisoned, true);
  tick(game, 0.1, idle);
  assert.ok(game.player.stamina <= 65);
  game = load(game);
  assert.ok(game.player.foodPoisoned);
  game.inventory.charcoal = 1;
  useItem(game, 'charcoal');
  assert.equal(game.player.foodPoisoned, false);
  assert.equal(nextExpiry(game, 'oatBar'), fresh);
  useItem(game, 'oatBar');
  assert.equal(game.player.foodPoisoned, false);
});
test('оружие наносит урон, расходует свой боезапас, очередь ограничена остатком', () => {
  for (const key of ['hammer', 'saw', 'axe', 'pistol', 'shotgun', 'rifle']) {
    const game = play();
    const enemy = createGame().zombies[0];
    Object.assign(enemy, { x: 15.4, y: 14.5, health: 10 });
    game.zombies = [enemy];
    game.inventory[key] = 1;
    useItem(game, key);
    assert.equal(load(game).equipment.weapon, key);
    const ranged = items[key].ranged;
    if (ranged) {
      swing(game);
      assert.equal(enemy.health, 10);
      game.inventory[ranged.ammo] = 2;
    }
    swing(game);
    assert.ok(enemy.health < 10, key);
    if (ranged) {
      assert.equal(game.inventory[ranged.ammo], key === 'rifle' ? 0 : 1);
      assert.equal(game.sounds.at(-1).kind, 'gunshot');
    }
  }
});
test('при беге вода и силы расходуются медленнее, отдых возвращает выносливость', () => {
  const walking = play();
  const running = play();
  for (const game of [walking, running]) {
    game.player.water = 50;
    tick(game, 1, { x: 0, y: -1, sprint: game === running });
  }
  assert.ok(Math.abs(walking.player.water - 49.675) < 0.001);
  assert.ok(Math.abs(running.player.water - 49.38) < 0.001);
  assert.ok(Math.abs(running.player.stamina - 88.5) < 0.02);
  const before = running.player.stamina;
  tick(running, 0.5, idle);
  assert.ok(running.player.stamina > before);
});

test('хозяин карты выполняет удар гостя в переданном направлении', () => {
  const game = play();
  Object.assign(game.player, { x: 18.5, y: 8.5 });
  const room = hostWorld({ world: captureGame(game), members: {} });
  const send = (commands) =>
    room.exchange([{ id: 7, login: 'Гость', input: { token: 'visit', look: 1, commands } }], true);
  send([]);
  const player = room.snapshot().members[7].save.player;
  const enemies = createGame().zombies.slice(0, 2);
  enemies.forEach((enemy, index) =>
    Object.assign(enemy, { x: player.x + (index ? 0.5 : -0.5), y: player.y }),
  );
  room.game.zombies = enemies;
  send([{ seq: 1, name: 'hit', look: 5 }]);
  assert.ok(enemies[0].health < 2);
  assert.equal(enemies[1].health, 2);
  assert.equal(room.snapshot().members[7].save.player.heading, 5);
});

test('общие часы ускоряются один раз, когда все спят, и возвращаются к обычному ходу после пробуждения', () => {
  const game = play();
  Object.assign(game.player, { x: 18.5, y: 8.5 });
  const room = hostWorld({ world: captureGame(game), members: {} });
  const send = (commands = []) =>
    room.exchange([{ id: 7, login: 'Гость', input: { token: 'visit', commands } }], true);
  send();
  const guest = room.snapshot().members[7].save.player;
  room.game.bedrolls = [makeBedroll(18.5, 8.5), makeBedroll(guest.x, guest.y)];
  interact(room.game, room.game.bedrolls[0], 'bed-sleep');
  room.advance(0.05, idle);
  assert.equal(room.game.sleepMinutes, 0);
  const cmd = (seq, i, action) => ({
    seq,
    name: 'interact',
    ref: targetRef(room.game.bedrolls[i]),
    action,
  });
  send([cmd(1, 0, 'bed-sleep')]);
  assert.equal(room.snapshot().members[7].save.sleep, null);
  send([cmd(2, 1, 'bed-sleep')]);
  room.advance(0.05, idle);
  assert.equal(room.game.sleepMinutes, 3);
  assert.ok(guestWorld(room.snapshot(), 7, 'Хозяин').sleep);
  send([cmd(3, 1, 'bed-wake')]);
  room.advance(0.05, idle);
  assert.equal(room.game.sleepMinutes, 3);
  send();
  room.exchange([], true);
  room.advance(0.05, idle);
  assert.equal(room.game.sleepMinutes, 6);
});
test('совместный обыск: нельзя дважды забрать один предмет или переложить его издалека', () => {
  const game = play();
  const c = supplies.find((prop) => prop.name === 'Кухонный шкаф');
  game.containerItems.set(c, { food: 1, boards: 2 });
  Object.assign(game.player, { x: c.x - 0.82, y: c.y });
  const room = hostWorld({ world: captureGame(game), members: {} });
  const cmd = (seq, name, action) => ({ seq, name, ref: targetRef(c), action, key: 'food' });
  const send = (commands) =>
    room.exchange([{ id: 3, login: 'Гость', input: { token: 'visit', commands } }], true);
  send([cmd(1, 'interact')]);
  let guest = guestWorld(room.snapshot(), 3, 'Хозяин');
  assert.equal(guest.searchTarget, c);
  send([cmd(2, 'transfer', 'take'), cmd(3, 'transfer', 'take')]);
  guest = guestWorld(room.snapshot(), 3, 'Хозяин');
  assert.equal(guest.inventory.food, 2);
  assert.equal(containerContents(room.game, c).food, undefined);
  send([cmd(3, 'transfer', 'take')]);
  assert.equal(room.snapshot().members[3].save.inventory.food, 2);
  interact(room.game, c);
  room.game.player.x += 10;
  assert.equal(transferItem(room.game, c, 'boards', 'take'), false);
});
