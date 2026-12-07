import {
  createGame,
  gameMinute,
  travel,
  transferItem,
  markMap,
  placeFurniture,
  interact,
  quickInteract,
  useItem,
  craftItem,
  applyTreatment,
  dropItem,
  swing,
  tick,
} from './simulation.mjs';
import { captureGame, captureSurvivor, restoreGame, savedBed } from './save-game.mjs';
import { distance } from './navigation.mjs';
import { roomFurniture, originalFurniture, furnitureAt } from './furniture.mjs';
import { size, supplies, openingsNear, treesNear } from './world.mjs';
import { indoorSpawn } from './spawn.mjs';
import { bindItem, items } from './items.mjs';

const fields = [
  'player',
  'inventory',
  'equipment',
  'log',
  'vehicle',
  'sleep',
  'crouching',
  'order',
  'searchTarget',
  'searchSerial',
  'movingFurniture',
  'phase',
  'deathCause',
  'flow',
];
const stateOf = (game) => Object.fromEntries(fields.map((key) => [key, game[key]]));
function asSurvivor(game, member, action) {
  const previous = stateOf(game);
  const previousName = game.actorName;
  game.actorName = member.login;
  game.hostBed = previous.sleep?.bed;
  Object.assign(game, member.state);
  try {
    return action();
  } finally {
    Object.assign(member.state, stateOf(game));
    Object.assign(game, previous);
    game.actorName = previousName;
    game.hostBed = null;
  }
}
export function targetRef(target) {
  if (!target) return null;
  return { kind: target.kind, x: target.x, y: target.y, key: target.key, index: target.index };
}
const validPoint = (point) =>
  Number.isFinite(point?.x) &&
  Number.isFinite(point?.y) &&
  point.x >= 0 &&
  point.y >= 0 &&
  point.x < size.width &&
  point.y < size.height;
function resolve(game, ref) {
  if (!validPoint(ref)) return null;
  if (ref.kind === 'ground' || ref.kind === 'river') return { kind: ref.kind, x: ref.x, y: ref.y };
  let candidates;
  switch (ref.kind) {
    case 'bed':
    case 'chair':
    case 'table':
      candidates = roomFurniture(game, ref);
      break;
    case 'window':
    case 'door':
      candidates = openingsNear(ref);
      break;
    case 'tree':
      candidates = treesNear(ref);
      break;
    case 'pickup':
      candidates = game.pickups;
      break;
    case 'bedroll':
      candidates = game.bedrolls;
      break;
    case 'corpse':
      return game.zombies.find(
        (z) => z.kind === 'corpse' && z.index === ref.index && z.x === ref.x && z.y === ref.y,
      );
    case 'cache':
      candidates = game.caches;
      break;
    case 'campfire':
      candidates = [...game.campfires, game.stove];
      break;
    case 'car':
      candidates = game.vehicles;
      break;
    case 'rabbit':
      return game.wildlife.find((r) => r.index === ref.index && !r.returnAt);
    default:
      candidates = supplies;
  }
  for (const item of candidates)
    if (item.kind === ref.kind && item.x === ref.x && item.y === ref.y && item.key === ref.key)
      return item;
  return null;
}
function execute(game, command) {
  const { name, point, ref, action, key } = command;
  if (game.phase !== 'playing') return;
  if (
    (key !== undefined && typeof key !== 'string') ||
    (action != null && typeof action !== 'string')
  )
    return;
  const target = resolve(game, ref);
  switch (name) {
    case 'mark':
      if (validPoint(point)) markMap(game, point, key);
      break;
    case 'walk':
      if (validPoint(point) && (!ref || target))
        travel(game, target ?? point, { target, action, sprint: command.sprint === true });
      break;
    case 'place':
      if (validPoint(point)) placeFurniture(game, point, target);
      break;
    case 'interact':
      if (target) interact(game, target, action);
      break;
    case 'quick':
      quickInteract(game, key === 'F' ? 'F' : 'E');
      break;
    case 'step':
      if ([-1, 0, 1].includes(command.x) && [-1, 0, 1].includes(command.y))
        tick(game, 0.07, { x: command.x, y: command.y }, true);
      break;
    case 'hit':
      swing(game, command.look);
      break;
    case 'use':
      if (Object.hasOwn(items, key)) useItem(game, key);
      break;
    case 'drink-untreated':
      if (key === 'untreatedWater') useItem(game, key, name);
      break;
    case 'transfer':
      transferItem(game, target, key, action);
      break;
    case 'bind':
      bindItem(game, key, command.slot);
      break;
    case 'drop':
      if (Object.hasOwn(items, key)) dropItem(game, key);
      break;
    case 'craft':
      if (Object.hasOwn(items, key)) craftItem(game, key);
      break;
    case 'treat': {
      const wound = Number.isSafeInteger(command.wound) && game.player.wounds[command.wound];
      if (
        wound &&
        wound.type === command.type &&
        wound.part === command.part &&
        ['antiseptic', 'med', 'medkit', 'sterileBandage', 'unbandage'].includes(key)
      )
        applyTreatment(game, wound, key);
      break;
    }
    case 'cancel':
      game.movingFurniture = null;
      break;
  }
}

function restoreMember(world, data, game) {
  const copy = restoreGame({ ...world, ...data.save });
  if (copy.vehicle) copy.vehicle = game.vehicles[copy.vehicles.indexOf(copy.vehicle)];
  if (copy.sleep) copy.sleep.bed = savedBed(game, data.save.sleep[0]);
  return {
    login: data.login,
    ack: data.ack,
    token: data.token,
    state: stateOf(copy),
    online: false,
  };
}
export function hostWorld(frame) {
  const game = restoreGame(frame.world);
  game.cooperative = true;
  const members = new Map(
    Object.entries(frame.members).map(([id, data]) => [id, restoreMember(frame.world, data, game)]),
  );
  let hostPlayer = game.player;
  game.closestCompanion = (zombie) => {
    let reach = distance(game.player, zombie);
    let closest = null;
    for (const member of members.values()) {
      if (!member.online || member.state.phase !== 'playing') continue;
      const next = distance(member.state.player, zombie);
      if (next < reach && next < 24) {
        reach = next;
        closest = member;
      }
    }
    return closest;
  };
  game.withCompanion = (member, fn) => asSurvivor(game, member, fn);
  function exchange(peers, playing) {
    const visitors = new Map(peers.map((peer) => [String(peer.id), peer.input.token]));
    for (const [id, member] of members)
      member.online = visitors.has(id) && visitors.get(id) === member.token;
    for (const { id, login, input } of peers) {
      let member = members.get(String(id));
      if (!member) {
        const fresh = createGame();
        fresh.phase = 'playing';
        fresh.player.freshSince = gameMinute(game);
        member = { login, state: stateOf(fresh) };
        members.set(String(id), member);
      }
      if (member.token !== input.token) {
        const occupied = [...members.values()]
          .filter((m) => m !== member && m.online)
          .map((m) => m.state.player);
        const spawn = indoorSpawn(game, game.player, [game.player, ...occupied]);
        if (!spawn) continue;
        Object.assign(member.state.player, spawn, { moving: false, climb: null });
        Object.assign(member.state, {
          vehicle: null,
          sleep: null,
          order: null,
          movingFurniture: null,
          searchTarget: null,
          searchSerial: 0,
        });
        member.ack = 0;
        member.token = input.token;
      }
      member.online = true;
      member.motion = {
        x: [-1, 0, 1].includes(input.x) ? input.x : 0,
        y: [-1, 0, 1].includes(input.y) ? input.y : 0,
        sprint: input.sprint === true,
        crouch: input.crouch === true,
        look: input.look,
      };
      if (playing)
        asSurvivor(game, member, () => {
          for (const cmd of input.commands) {
            if (!cmd || !Number.isSafeInteger(cmd.seq) || cmd.seq <= member.ack) continue;
            execute(game, cmd);
            member.ack = cmd.seq;
          }
        });
    }
    for (const member of members.values()) if (!member.online) member.state.sleep = null;
    game.companions = [...members.values()]
      .filter((m) => m.online)
      .map((m) => ({
        player: m.state.player,
        equipment: m.state.equipment,
        login: m.login,
        vehicle: m.state.vehicle,
        sleep: m.state.sleep,
      }));
  }
  game.bedOccupied = (bed) =>
    game.hostBed === bed ||
    [...members.values()].some((m) => m.state.player !== game.player && m.state.sleep?.bed === bed);
  game.occupiedCar = (car) =>
    [...members.values()].some((m) => m.state.player !== game.player && m.state.vehicle === car) ||
    (game.player !== hostPlayer && hostVehicle === car);
  let hostVehicle = game.vehicle;
  function advance(delta, input) {
    const active = [...members.values()].filter(
      (member) => member.online && member.state.phase === 'playing',
    );
    game.fastSleep = Boolean(game.sleep && active.every((member) => member.state.sleep));
    hostPlayer = game.player;
    hostVehicle = game.vehicle;
    for (const member of members.values())
      if (member.online) asSurvivor(game, member, () => tick(game, delta, member.motion, true));
    tick(game, delta, input);
  }
  function snapshot() {
    const saved = {};
    for (const [id, member] of members)
      saved[id] = {
        login: member.login,
        ack: member.ack,
        token: member.token,
        online: member.online,
        search: targetRef(member.state.searchTarget),
        searchSerial: member.state.searchSerial,
        selected: targetRef(
          member.state.movingFurniture && furnitureAt(game, member.state.movingFurniture),
        ),
        save: asSurvivor(game, member, () => captureSurvivor(game)),
      };
    return { world: captureGame(game), members: saved };
  }
  return { game, advance, snapshot, exchange };
}

export function guestWorld(frame, id, hostLogin) {
  const own = frame.members[id];
  if (!own) return null;
  const game = restoreGame({ ...frame.world, ...own.save });
  game.cooperative = true;
  game.searchTarget = resolve(game, own.search);
  game.searchSerial = own.searchSerial ?? 0;
  const chosen = resolve(game, own.selected);
  game.movingFurniture = chosen ? originalFurniture(chosen) : null;
  const others = [
    { login: hostLogin, save: frame.world },
    ...Object.entries(frame.members)
      .filter(([key, m]) => Number(key) !== id && m.online)
      .map(([, m]) => m),
  ];
  game.companions = others.map(({ login, save }) => ({
    login,
    player: save.player,
    equipment: save.equipment,
    vehicle: save.vehicle,
    sleep: save.sleep ? { bed: savedBed(game, save.sleep[0]) } : null,
  }));
  game.fastSleep = Boolean(
    game.sleep && others.every(({ save }) => save.phase === 'lost' || save.sleep),
  );
  game.bedOccupied = (bed) => game.companions.some((peer) => peer.sleep?.bed === bed);
  return game;
}
