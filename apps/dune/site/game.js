import { constructionSite, survey } from './computer.js';
import { refineryGates, positionInBay } from './refinery.js';
import {
  houses,
  houseOrder,
  campaignHouses,
  classicHouses,
  allied,
  canScout,
  baseHouse,
  validSide,
  missions,
  types,
  stats,
  nameOf,
  pavement,
  flying,
  foot,
  emperor,
} from './data.js';
import {
  mapSizes,
  landscapes,
  cellIndex,
  inBounds,
  near,
  center,
  makeMap,
  occupies,
  blocked,
  pathTo,
  groundRoute,
  reveal,
  freeNear,
} from './map.js';

export function createSkirmish(
  house,
  opponent,
  seed = Math.floor(Math.random() * 1000000),
  size = mapSizes[0],
  landscape = 'classic',
) {
  const opponents = Array.isArray(opponent) ? [...opponent] : [opponent];
  if (
    !houseOrder.includes(house) ||
    !validRivals(house, opponents) ||
    !Object.hasOwn(landscapes, landscape) ||
    !mapSizes.some((m) => m.width === size?.width && m.height === size.height)
  )
    throw new Error('Проверьте размер карты и состав соперников.');
  return createGame(house, 8, seed % 2, { seed, opponents, size, landscape });
}
function validRivals(house, opponents) {
  return (
    Array.isArray(opponents) &&
    opponents.length >= 1 &&
    opponents.length <= 11 &&
    new Set(opponents).size === opponents.length &&
    opponents.every((h) => validSide(h) && h !== house)
  );
}
function startingCredits(house, level, skirmish) {
  if (skirmish) return 2000;
  return level === 1 && house === 'harkonnen' ? 1200 : missions[level - 1][2];
}
export function createGame(house = 'atreides', level = 1, route = 0, skirmish = null) {
  const seed = skirmish?.seed ?? 137 + level * 73 + houseOrder.indexOf(house) * 337 + route * 197;
  const customGrid =
    skirmish &&
    (skirmish.opponents.length > 2 ||
      skirmish.size.width !== mapSizes[0].width ||
      skirmish.landscape !== 'classic');
  const map = makeMap(
    seed,
    level,
    route,
    skirmish?.size,
    customGrid ? skirmish.opponents.length + 1 : 0,
    skirmish?.landscape ??
      (level < 3
        ? 'classic'
        : ({ ecaz: 'islands', vernius: 'belt', corrino: 'passes' }[house] ?? 'classic')),
  );
  const s = {
    version: 1,
    mode: skirmish ? 'skirmish' : 'campaign',
    ...(skirmish
      ? {
          landscape: skirmish.landscape,
          opponent: skirmish.opponents[0],
          opponents: skirmish.opponents,
          rivalCredits: Object.fromEntries(skirmish.opponents.map((h) => [h, 500 + level * 170])),
        }
      : {}),
    house,
    level,
    route,
    seed,
    ...map,
    seen: Array(map.width * map.height).fill(0),
    slabs: Array(map.width * map.height).fill(false),
    credits: startingCredits(house, level, skirmish),
    enemyCredits: 500 + level * 170,
    earned: 0,
    reserve: startingCredits(house, level, skirmish),
    groups: {},
    objects: [],
    nextId: 1,
    clock: 0,
    think: 4,
    raid: level === 1 ? 105 : level === 2 ? 220 : 155,
    enemyBuild: 20,
    wormAt: 105,
    worm: null,
    status: 'playing',
    deliveries: [],
    effects: [],
    log: [],
    camera: { ...map.home },
    speed: 1,
  };
  const { home, enemy, ally } = s;
  if (skirmish) enemyBase(s, house, home, 3);
  else add(s, 'yard', house, home.x - 1, home.y - 1);
  spawn(s, 'infantry', house, { x: home.x + 2, y: home.y + 1 });
  spawn(s, house === 'harkonnen' ? 'quad' : 'trike', house, { x: home.x + 2, y: home.y - 2 });
  if (level > 2) spawn(s, 'tank', house, { x: home.x, y: home.y + 3 });
  const rivals = classicHouses.includes(house)
    ? classicHouses
    : {
        corrino: ['atreides', 'ordos', 'vernius'],
        ecaz: ['ordos', 'harkonnen', 'vernius'],
        vernius: ['harkonnen', 'ecaz', 'ordos'],
      }[house];
  const rival =
    skirmish?.opponents[0] ??
    rivals[(Math.max(0, rivals.indexOf(house)) + (level % 2 ? 1 : 2)) % rivals.length];
  if (level >= 2) enemyBase(s, rival, enemy, skirmish ? 3 : level);
  const otherBases = (skirmish?.opponents.slice(1) ?? []).map((side, i) => [
    side,
    map.starts?.[i + 2] ?? ally,
  ]);
  for (const [side, p] of otherBases) enemyBase(s, side, p, 3);
  if (!skirmish && level >= 8)
    enemyBase(
      s,
      rivals.find((h) => h !== rival && h !== house),
      ally,
      level - 3,
    );
  if (!skirmish && level === 9)
    enemyBase(s, house === emperor ? 'harkonnen' : emperor, s.throne, 9);
  for (const [house, base] of [[rival, enemy], ...otherBases]) {
    for (let n = 0; n < Math.min(2 + level, 8); n++)
      spawn(s, n === 0 && level > 2 ? 'tank' : n % 3 ? 'infantry' : 'trike', house, {
        x: base.x - 2 + (n % 3),
        y: base.y + 3 + Math.floor(n / 3),
      });
  }
  for (const e of s.objects) if (e.w) layConcrete(s, e.x, e.y, e.w, e.h);
  s.enemySites = s.objects
    .filter((e) => e.w && e.house !== house && e.kind !== 'yard')
    .map(({ kind, house, x, y }) => ({ kind, house, x, y }));
  reveal(s, home.x + 0.5, home.y + 0.5, 8.7);
  note(s, 'Строительный двор на связи.');
  return s;
}
function layConcrete(s, x, y, width, height) {
  for (let row = y; row < y + height; row++)
    for (let col = x; col < x + width; col++) {
      const k = cellIndex(s, col, row);
      s.cells[k] = 'rock';
      s.spice[k] = 0;
      s.slabs[k] = true;
    }
}
function enemyBase(s, house, p, level) {
  add(s, 'yard', house, p.x - 2, p.y - 2);
  add(s, 'wind', house, p.x, p.y - 2);
  add(s, 'refinery', house, p.x - 2, p.y);
  spawn(s, 'harvester', house, { x: p.x - 3, y: p.y + 2 });
  if (level >= 3) add(s, 'barracks', house, p.x + 1, p.y);
  if (level >= 4) add(s, 'turret', house, p.x - 3, p.y);
  if (level >= 6) add(s, 'heavy', house, p.x + 1, p.y + 2);
  if (level >= 8) add(s, 'palace', house, p.x - 3, p.y + 3);
}
function add(s, kind, house, x, y) {
  const t = stats(kind, house);
  const e = {
    id: s.nextId++,
    kind,
    house,
    x,
    y,
    w: t.building ? t.w : 0,
    h: t.building ? t.h : 0,
    hp: t.hp,
    max: t.hp,
    angle: 0,
    cool: 0,
    order: kind === 'harvester' ? 'harvest' : 'guard',
    path: [],
    cargo: 0,
    target: 0,
    dest: null,
    job: null,
    repair: false,
    ready: 60,
  };
  s.objects.push(e);
  return e;
}
function spawn(s, kind, house, p) {
  const pos = freeNear(s, p);
  return pos ? add(s, kind, house, pos.x, pos.y) : null;
}
export function note(s, msg) {
  s.log.unshift({ time: s.clock, msg });
  s.log.length = Math.min(s.log.length, 6);
}
export const byId = (s, id) => s.objects.find((e) => e.id === id && e.hp > 0);
const has = (s, kind, h = s.house) =>
  s.objects.some((e) => e.kind === kind && e.house === h && e.hp > 0);
export function power(s, side = s.house) {
  let supply = 0,
    demand = 0;
  for (const e of s.objects)
    if (e.house === side && e.w && e.hp > 0) {
      const p = types[e.kind].power;
      if (p < 0) supply -= (p * e.hp) / e.max;
      else demand += p;
    }
  return { supply: Math.floor(supply), demand, online: supply >= demand };
}
export function storage(s) {
  return s.objects.reduce(
    (v, e) =>
      v +
      (e.house === s.house && e.hp > 0
        ? e.kind === 'refinery'
          ? 1000
          : e.kind === 'silo'
            ? 1000
            : 0
        : 0),
    0,
  );
}
function prerequisite(kind) {
  return types[kind]?.needs || (kind === 'special' ? 'research' : null);
}
export function available(s, e, kind, side = s.house) {
  const need = prerequisite(kind);
  const t = types[kind];
  return !!(
    e &&
    e.hp > 0 &&
    e.house === side &&
    t &&
    kind !== 'yard' &&
    (t.producer === e.kind || (e.kind === 'starport' && tradeGoods.includes(kind))) &&
    !(e.kind === 'starport' && e.freightAt <= s.clock) &&
    t.level <= s.level &&
    (!need ||
      has(s, need, side) ||
      e.completed?.some((j) => j.kind === need) ||
      e.job?.kind === need ||
      e.queue?.some((j) => j.kind === need))
  );
}
const unitProducers = new Set([
  ...Object.values(types)
    .filter((t) => !t.building && t.producer)
    .map((t) => t.producer),
  'starport',
]);
export const canRally = (building) => unitProducers.has(building?.kind);

export function setRallyPoint(s, id, point) {
  const building = byId(s, id);
  if (s.status !== 'playing' || building?.house !== s.house || !canRally(building)) return false;
  if (point === null) {
    delete building.rally;
    return true;
  }
  if (!Number.isFinite(point?.x) || !Number.isFinite(point.y) || !inBounds(s, point.x, point.y))
    return false;
  building.rally = { x: Math.floor(point.x) + 0.5, y: Math.floor(point.y) + 0.5 };
  return true;
}

function sendToRally(s, unit, goal) {
  // Следующие юниты занимают соседние клетки, если союзник уже стоит или идёт к флагу.
  const occupied = new Set();
  for (const other of s.objects) {
    if (other === unit || other.w || other.hp <= 0 || other.house !== unit.house) continue;
    occupied.add(cellIndex(s, other.x, other.y));
    if (other.order === 'move' && other.dest)
      occupied.add(cellIndex(s, other.dest.x, other.dest.y));
  }
  const distance = (x, y) =>
    occupied.has(cellIndex(s, x, y)) ? Infinity : Math.hypot(x - goal.x, y - goal.y);
  const route = groundRoute(s, unit, (x, y) => distance(x, y) === 0, distance);
  if (route) order(s, unit.id, 'move', route.point);
}

// Игровые секунды от первой покупки до посадки фрегата.
export const freightTime = 18;
export const tradeGoods = [
  'trike',
  'quad',
  'tank',
  'siege',
  'launcher',
  'harvester',
  'mcv',
  'carryall',
  'ornithopter',
];
export function price(s, e, k) {
  return e.kind === 'starport'
    ? Math.round(types[k].cost * (0.8 + 0.1 * ((s.seed + k.length + Math.floor(s.clock / 60)) % 7)))
    : types[k].cost;
}
export function produce(s, id, kind) {
  const e = byId(s, id);
  if (e?.house !== s.house) return false;
  return buyProduction(s, e, kind);
}
function buyProduction(s, e, kind) {
  if (s.status !== 'playing' || !available(s, e, kind, e.house)) return false;
  const credits = e.house === s.house ? s.credits : s.rivalCredits[e.house];
  if (credits < price(s, e, kind)) return false;
  const paid = price(s, e, kind);
  if (e.house === s.house) s.credits -= paid;
  else changeEnemyCredits(s, e.house, -paid);
  e.orderSerial = (e.orderSerial ?? 0) + 1;
  const job = { kind, progress: 0, paid, serial: e.orderSerial };
  if (e.job) (e.queue ??= []).push(job);
  else {
    e.job = job;
    if (e.kind === 'starport') e.freightAt = s.clock + freightTime;
  }
  return true;
}
// При отмене раннего заказа возвращаем стоимость построек, потерявших предпосылку.
function advanceQueue(s, e) {
  if (!e.queue?.length) return;
  const planned = new Set([e.job?.kind, ...(e.completed ?? []).map((j) => j.kind)]);
  e.queue = e.queue.filter((job) => {
    const need = prerequisite(job.kind);
    if (need && !planned.has(need) && !has(s, need, e.house)) {
      s.credits += job.paid;
      note(
        s,
        nameOf(job.kind, e.house) +
          ' — заказ снят, возвращено ' +
          job.paid +
          ' кр. Требуется ' +
          types[need].name +
          '.',
      );
      return false;
    }
    planned.add(job.kind);
    return true;
  });
  if (!e.job) e.job = e.queue.shift() ?? null;
}
export function cancelJob(s, id, position = 0) {
  const e = byId(s, id);
  if (
    s.status !== 'playing' ||
    e?.house !== s.house ||
    !e.job ||
    (e.kind === 'starport' && e.freightAt <= s.clock) ||
    !Number.isInteger(position) ||
    position < 0 ||
    position > (e.queue?.length ?? 0)
  )
    return false;
  const job = position === 0 ? e.job : e.queue.splice(position - 1, 1)[0];
  if (position === 0) e.job = null;
  s.credits += job.paid ?? types[job.kind].cost;
  advanceQueue(s, e);
  if (e.kind === 'starport' && !e.job) delete e.freightAt;
  return true;
}
export function cancelOrder(s, e, serial) {
  if (s.status !== 'playing' || e?.house !== s.house || e.hp <= 0 || !Number.isInteger(serial))
    return false;
  const completedIndex = e.completed?.findIndex((j) => j.serial === serial) ?? -1;
  if (completedIndex < 0) {
    if (!e.job) return false;
    const position = [e.job, ...(e.queue ?? [])].findIndex((j) => (j.serial ?? 0) === serial);
    return cancelJob(s, e.id, position);
  }
  const [job] = e.completed.splice(completedIndex, 1);
  s.credits += job.paid ?? types[job.kind].cost;
  if (e.job) {
    (e.queue ??= []).unshift(e.job);
    e.job = null;
    advanceQueue(s, e);
  }
  return true;
}

export function placement(s, kind, x, y, side = s.house) {
  const t = types[kind];
  let adjacent = false,
    foundation = 0;
  for (let j = y; j < y + t.h; j++)
    for (let i = x; i < x + t.w; i++) {
      if (
        !inBounds(s, i, j) ||
        s.cells[cellIndex(s, i, j)] !== 'rock' ||
        (side === s.house && !s.seen[cellIndex(s, i, j)])
      )
        return { ok: false, reason: 'Нужна разведанная скала' };
      if (
        s.objects.some(
          (e) =>
            e.hp > 0 &&
            (occupies(e, i, j) || (!e.w && Math.floor(e.x) === i && Math.floor(e.y) === j)),
        )
      )
        return { ok: false, reason: 'Площадка занята' };
      if (s.slabs[cellIndex(s, i, j)]) {
        if (pavement(kind)) return { ok: false, reason: 'Здесь уже есть плита' };
        foundation++;
        adjacent = true;
      }
    }
  for (let j = y - 1; j <= y + t.h && !adjacent; j++)
    for (let i = x - 1; i <= x + t.w && !adjacent; i++) {
      if (
        inBounds(s, i, j) &&
        ((s.slabs[cellIndex(s, i, j)] &&
          !s.objects.some((e) => e.hp > 0 && e.house !== side && occupies(e, i, j))) ||
          s.objects.some((e) => e.house === side && e.hp > 0 && occupies(e, i, j)))
      )
        adjacent = true;
    }
  return {
    ok: adjacent,
    reason: adjacent ? 'Разместить' : 'Нужно примыкание к базе',
    fraction: foundation / (t.w * t.h),
  };
}
export function place(s, id, x, y, serial = undefined) {
  const e = byId(s, id);
  if (s.status !== 'playing' || e?.house !== s.house || e.kind !== 'yard' || !e.completed?.length)
    return false;
  const index = serial === undefined ? 0 : e.completed.findIndex((j) => j.serial === serial);
  if (index < 0) return false;
  return placeCompleted(s, e, index, x, y);
}
function placeCompleted(s, e, index, x, y) {
  const { kind } = e.completed[index],
    t = types[kind];
  const check = placement(s, kind, x, y, e.house);
  if (!check.ok) return false;
  if (pavement(kind)) {
    layConcrete(s, x, y, t.w, t.h);
  } else {
    const b = add(s, kind, e.house, x, y);
    b.hp = t.hp * (0.5 + 0.5 * check.fraction);
    if (kind === 'refinery') scheduleHarvester(s, b);
  }
  e.completed.splice(index, 1);
  if (e.house === s.house) {
    reveal(s, x + 0.5, y + 0.5, 4);
    note(s, t.name + ' — готово.');
  } else revealForTeams(s, { house: e.house, x, y }, 4);
  return true;
}
export function saleRefund(e) {
  // Двор разворачивается из МСЦ, у него нет собственной цены в каталоге.
  const cost = types[e.kind === 'yard' ? 'mcv' : e.kind].cost;
  let refund = Math.floor((cost * 0.5 * Math.min(e.hp, e.max)) / e.max);
  for (const job of [e.job, ...(e.queue ?? []), ...(e.completed ?? [])]) {
    if (job) refund += job.paid ?? types[job.kind].cost;
  }
  return refund;
}
export function sellBuilding(s, id) {
  const e = byId(s, id);
  if (s.status !== 'playing' || !e?.w || e.house !== s.house) return false;
  const refund = saleRefund(e);
  s.objects.splice(s.objects.indexOf(e), 1);
  s.credits += refund;
  note(s, nameOf(e.kind, e.house) + ' — продажа, +' + refund + ' кр.');
  return true;
}
export function repair(s, id) {
  const e = byId(s, id);
  if (e?.w && e.kind !== 'wall' && e.house === s.house && e.hp < e.max) {
    e.repair = !e.repair;
    return true;
  }
  return false;
}
function scheduleHarvester(s, refinery) {
  if (!s.deliveries) s.deliveries = [];
  s.deliveries.push({ ref: refinery.id, house: refinery.house, start: s.clock, at: s.clock + 6 });
}
function airSupply(s) {
  for (const run of s.deliveries || []) {
    if (s.clock < run.at) continue;
    const r = byId(s, run.ref);
    if (
      r &&
      r.house === run.house &&
      spawn(s, 'harvester', r.house, { x: r.x + r.w, y: r.y + r.h })
    ) {
      run.done = true;
      if (r.house === s.house) note(s, 'Транспортник доставил харвестер.');
    } else if (!r || r.house !== run.house) run.done = true;
  }
  s.deliveries = (s.deliveries || []).filter((v) => !v.done);
  for (const h of new Set([s.house, ...(s.opponents ?? [...campaignHouses, emperor])])) {
    const r = s.objects.find((e) => e.hp > 0 && e.kind === 'refinery' && e.house === h);
    if (r && !has(s, 'harvester', h) && !s.deliveries.some((d) => d.house === h))
      scheduleHarvester(s, r);
  }
}
export function deploy(s, id) {
  const u = byId(s, id);
  if (s.status !== 'playing' || u?.kind !== 'mcv' || u.house !== s.house) return false;
  const x = Math.floor(u.x),
    y = Math.floor(u.y);
  for (let j = y; j < y + 2; j++)
    for (let i = x; i < x + 2; i++)
      if (
        !inBounds(s, i, j) ||
        s.cells[cellIndex(s, i, j)] !== 'rock' ||
        s.objects.some(
          (e) =>
            e !== u &&
            e.hp > 0 &&
            (occupies(e, i, j) || (!e.w && Math.floor(e.x) === i && Math.floor(e.y) === j)),
        )
      )
        return false;
  u.hp = 0;
  add(s, 'yard', u.house, x, y);
  note(s, 'Развёрнут строительный двор.');
  return true;
}
export function destruct(s, id) {
  const u = byId(s, id);
  if (
    s.status !== 'playing' ||
    u?.kind !== 'special' ||
    baseHouse(u.house) !== 'harkonnen' ||
    u.house !== s.house
  )
    return false;
  for (const v of s.objects) if (v.hp > 0 && near(center(v), u) < 2.7) hit(s, u, v, 470, 'blast');
  u.hp = 0;
  return true;
}
function closest(list, p) {
  let best = null,
    d = Infinity;
  for (const e of list) {
    const v = near(center(e), p);
    if (v < d) {
      best = e;
      d = v;
    }
  }
  return best;
}
export function order(s, id, action, point = null, target = 0) {
  const u = byId(s, id);
  if (s.status !== 'playing' || !u || u.house !== s.house || u.w) return false;
  if (
    action === 'attack' &&
    (!byId(s, target) || allied(s, byId(s, target).house, u.house) || !types[u.kind].damage)
  )
    return false;
  if (action === 'scout' && !canScout(u.kind)) return false;
  if (['harvest', 'return'].includes(action) && u.kind !== 'harvester') return false;
  if (
    u.kind === 'harvester' &&
    action === 'move' &&
    point &&
    inBounds(s, point.x, point.y) &&
    s.seen[cellIndex(s, point.x, point.y)] &&
    s.spice[cellIndex(s, point.x, point.y)] > 0
  )
    action = 'harvest';
  if (
    action === 'harvest' &&
    point &&
    (!inBounds(s, point.x, point.y) ||
      !s.seen[cellIndex(s, point.x, point.y)] ||
      !s.spice[cellIndex(s, point.x, point.y)])
  )
    return false;
  if (action === 'return' && target && !isRefinery(byId(s, target), u)) return false;
  if (action === 'service' && (!has(s, 'repairBay') || u.hp >= u.max || foot(u.kind))) return false;
  if (
    action === 'move' &&
    (!point ||
      !inBounds(s, point.x, point.y) ||
      (!flying(u.kind) && blocked(s, Math.floor(point.x), Math.floor(point.y), foot(u.kind))))
  )
    return false;
  if (action === 'escort') {
    const leader = byId(s, target);
    if (!types[u.kind].damage || leader?.kind !== 'harvester' || leader.house !== u.house)
      return false;
    u.escortId = leader.id;
  } else delete u.escortId;
  if (u.docking) {
    if (action === 'return' && (!target || target === u.docking.ref) && u.docking.phase !== 'out')
      return true;
    u.docking.command = { action, point, target };
    u.docking.phase = 'out';
    return true;
  }
  u.order = action;
  u.target = action === 'escort' ? 0 : target;
  if (action !== 'return') u.dest = action === 'escort' ? null : point;
  if (u.kind === 'harvester') u.refineryId = action === 'return' ? target : 0;
  u.path = [];
  u.planAt = 0;
  if (action === 'move') u.path = pathTo(s, u, point);
  return true;
}
function walk(u, dt) {
  const p = u.path[0];
  if (!p) return;
  const dx = p.x - u.x,
    dy = p.y - u.y,
    d = Math.hypot(dx, dy),
    step = stats(u.kind, u.house).speed * dt;
  u.angle = Math.atan2(dx, -dy) + (u.kind === 'harvester' ? Math.PI : 0);
  if (d <= step) {
    u.x = p.x;
    u.y = p.y;
    u.path.shift();
  } else {
    u.x += (step * dx) / d;
    u.y += (step * dy) / d;
  }
}
// Боевой приказ и цель сопровождения независимы: охрана стреляет на ходу.
function followHarvester(s, u) {
  const leader = byId(s, u.escortId);
  if (leader?.kind !== 'harvester' || leader.house !== u.house) {
    u.order = 'guard';
    delete u.escortId;
    u.dest = null;
    u.path = [];
    return;
  }
  const next = u.path[0];
  const obstructed =
    next && !flying(u.kind) && blocked(s, Math.floor(next.x), Math.floor(next.y), foot(u.kind));
  if (!obstructed && u.planAt > s.clock) return;
  u.planAt = s.clock + 0.8;
  const reserved = new Set([cellIndex(s, leader.x, leader.y)]);
  for (const other of s.objects) {
    if (other === u || other.w || other.hp <= 0) continue;
    reserved.add(cellIndex(s, other.x, other.y));
    if (other.order === 'escort' && other.escortId === leader.id && other.dest)
      reserved.add(cellIndex(s, other.dest.x, other.dest.y));
  }
  const distance = (x, y) =>
    reserved.has(cellIndex(s, x, y)) ? Infinity : Math.hypot(x - leader.x, y - leader.y);
  if (!obstructed && u.dest && distance(u.dest.x, u.dest.y) <= 1.8) return;
  const route = groundRoute(s, u, (x, y) => distance(x, y) <= 1.8, distance);
  u.path = route.path;
  u.dest = route.point;
}
function isRefinery(e, u) {
  return e?.kind === 'refinery' && e.house === u.house && e.hp > 0;
}
function approachRefinery(s, u) {
  if (u.path.length || u.planAt > s.clock) return;
  u.planAt = s.clock + 0.8;
  const yards = s.objects.filter((e) => isRefinery(e, u));
  const occupied = new Set(
    s.objects.filter((v) => v.hp > 0 && v.docking).map((v) => v.docking.ref),
  );
  const preferred = yards.find((b) => b.id === u.refineryId);
  const available = yards.filter((b) => !occupied.has(b.id));
  // У явно выбранного завода машина ждёт освобождения приёмника.
  if (preferred && occupied.has(preferred.id)) return;
  const find = (buildings) => {
    const gates = new Map();
    for (const building of buildings) {
      const entrances = refineryGates(building);
      for (const gate of entrances) {
        if (!blocked(s, Math.floor(gate.x), Math.floor(gate.y)))
          gates.set(cellIndex(s, gate.x, gate.y), { ...gate, ref: building.id });
      }
    }
    if (!gates.size) return null;
    const route = groundRoute(s, u, (x, y) => gates.has(cellIndex(s, x, y)));
    return route ? { route, gate: gates.get(cellIndex(s, route.point.x, route.point.y)) } : null;
  };
  const candidates = preferred ? [preferred] : available;
  const entry = find(candidates) ?? (preferred && find(available));
  if (!entry) return;
  const { route, gate } = entry;
  if (route.path.length) {
    u.path = route.path;
    return;
  }
  if (near(u, gate) > 0.14) {
    u.path = [{ x: gate.x, y: gate.y }];
    return;
  }
  u.refineryId = gate.ref;
  u.docking = { ...gate, phase: 'in', progress: 0 };
  positionInBay(u, u.docking, byId(s, gate.ref));
}
function dockCycle(s, u, dt) {
  const d = u.docking,
    b = byId(s, d.ref);
  if (!isRefinery(b, u)) {
    const p = blocked(s, Math.floor(u.x), Math.floor(u.y)) ? freeNear(s, u) : u;
    if (!p) return;
    u.x = p.x;
    u.y = p.y;
    delete u.docking;
    u.refineryId = 0;
    u.planAt = 0;
    u.path = [];
    if (d.command) order(s, u.id, d.command.action, d.command.point, d.command.target);
    return;
  }
  if (d.phase === 'in') {
    d.progress = Math.min(1, d.progress + dt * 1.15);
    positionInBay(u, d, b);
    if (d.progress === 1) {
      d.phase = 'unload';
      delete b.unloading;
    }
  } else if (d.phase === 'unload') {
    unload(s, u, b, dt);
    if (!u.cargo) d.phase = 'out';
  } else {
    if (blocked(s, Math.floor(d.x), Math.floor(d.y))) {
      const exit = refineryGates(b).find((g) => !blocked(s, Math.floor(g.x), Math.floor(g.y)));
      if (!exit) return;
      Object.assign(d, exit);
    }
    d.progress = Math.max(0, d.progress - dt * 1.05);
    positionInBay(u, d, b);
    if (!d.progress) {
      delete u.docking;
      u.planAt = 0;
      if (d.command) order(s, u.id, d.command.action, d.command.point, d.command.target);
    }
  }
}
function unload(s, u, home, dt) {
  // Стартовые средства дома не занимают места в баках с добытой пряностью.
  const room = u.house === s.house ? Math.max(0, storage(s) - (s.credits - s.reserve)) : Infinity;
  const amount = Math.min(u.cargo, room, (dt * 100 * home.hp) / home.max);
  u.cargo -= amount;
  if (u.house === s.house) {
    s.credits += amount;
    s.earned += amount;
  } else changeEnemyCredits(s, u.house, amount);
  if (amount > 0) {
    if (!home.unloading || home.unloading.unit !== u.id)
      home.unloading = { unit: u.id, delivered: 0, total: u.cargo + amount };
    home.unloading.delivered += amount;
    home.unloading.at = s.clock;
  }
  if (u.cargo < 0.001) {
    u.cargo = 0;
    u.order = 'harvest';
    u.refineryId = 0;
    u.planAt = 0;
  }
}
function harvest(s, u, dt) {
  if (u.path.length && blocked(s, Math.floor(u.path[0].x), Math.floor(u.path[0].y))) {
    u.path = [];
    u.planAt = 0;
  }
  if (u.cargo >= 180 && u.order !== 'return') {
    u.order = 'return';
    u.path = [];
    u.planAt = 0;
  }
  if (u.order === 'return') {
    approachRefinery(s, u);
    return;
  }
  const hasSpice = (x, y) =>
    inBounds(s, x, y) &&
    s.spice[cellIndex(s, x, y)] > 0 &&
    (u.house !== s.house || s.seen[cellIndex(s, x, y)]);
  if (u.dest && !hasSpice(u.dest.x, u.dest.y)) {
    u.dest = null;
    u.path = [];
    u.planAt = 0;
  }
  if (u.dest && cellIndex(s, u.x, u.y) === cellIndex(s, u.dest.x, u.dest.y)) {
    u.path = [];
    const k = cellIndex(s, u.dest.x, u.dest.y),
      amount = Math.min(180 - u.cargo, s.spice[k], dt * 25);
    u.cargo += amount;
    if (amount > 0) u.intakeAt = s.clock;
    s.spice[k] -= amount;
    if (s.spice[k] === 0) s.cells[k] = 'sand';
    return;
  }
  if (u.path.length || u.planAt > s.clock) return;
  const preferred =
    u.dest && groundRoute(s, u, (x, y) => cellIndex(s, x, y) === cellIndex(s, u.dest.x, u.dest.y));
  const route = preferred || groundRoute(s, u, hasSpice);
  if (route) {
    u.dest = route.point;
    u.path = route.path;
  } else {
    u.dest = null;
    if (u.cargo > 0) u.order = 'return';
  }
  u.planAt = s.clock + 1;
}
function hit(s, source, target, damage, style) {
  if (s.teams && source.house && allied(s, source.house, target.house)) return;
  target.hp -= damage;
  const a = center(source),
    b = center(target);
  s.effects.push({ a, b, style, ttl: 0.28 });
  if (target.hp <= 0) {
    s.effects.push({ a: b, b, style: 'blast', ttl: 0.75 });
    if (target.house === s.house) note(s, nameOf(target.kind, target.house) + ' потерян.');
  }
}
function fight(s, u) {
  const t = stats(u.kind, u.house),
    turret = ['turret', 'rocketTurret'].includes(u.kind);
  if (!t.damage && !turret) return;
  let range = turret ? (u.kind === 'rocketTurret' ? 6.8 : 4.8) : t.range;
  const pos = center(u),
    hostile = (e) =>
      e.hp > 0 &&
      !(e.docking?.progress > 0.62) &&
      (s.mode === 'skirmish'
        ? !allied(s, e.house, u.house)
        : (e.house === s.house) !== (u.house === s.house)) &&
      (u.house !== s.house || s.seen[cellIndex(s, center(e).x, center(e).y)]);
  let v = byId(s, u.target);
  if (!v || !hostile(v)) {
    v = null;
    u.target = 0;
    if (u.order === 'attack') {
      u.order = 'guard';
      u.path = [];
    }
  }
  const distance = (e) =>
    Math.hypot(
      pos.x - Math.max(e.x, Math.min(pos.x, e.x + e.w)),
      pos.y - Math.max(e.y, Math.min(pos.y, e.y + e.h)),
    );
  if (!v)
    v = closest(
      s.objects.filter((e) => hostile(e) && distance(e) <= range),
      pos,
    );
  if (!v) return;
  if (distance(v) > range) {
    if (u.order === 'attack' && !(u.planAt > s.clock)) {
      u.path = pathTo(s, u, v, range - 0.15);
      u.planAt = s.clock + 1.4;
    }
    return;
  }
  if (
    foot(u.kind) &&
    u.kind !== 'saboteur' &&
    v.w &&
    v.kind !== 'wall' &&
    v.hp < v.max * 0.25 &&
    u.order === 'attack'
  ) {
    if (distance(v) > 0.75) {
      if (!(u.planAt > s.clock)) {
        u.path = pathTo(s, u, v, 0.72);
        u.planAt = s.clock + 1;
      }
      return;
    }
    v.house = u.house;
    v.job = null;
    v.queue = [];
    delete v.completed;
    delete v.rally;
    delete v.freightAt;
    delete v.departedAt;
    v.repair = false;
    v.hp = Math.max(v.hp, v.max * 0.25);
    u.hp = 0;
    note(s, 'Здание захвачено.');
    return;
  }
  if (u.order === 'attack') u.path = [];
  if (u.cool > 0) return;
  const b = center(v);
  u.angle = Math.atan2(b.x - pos.x, pos.y - b.y);
  u.cool = turret ? 1.7 : t.cycle;
  if (
    u.kind === 'special' &&
    baseHouse(u.house) === 'ordos' &&
    !v.w &&
    v.kind !== 'infantry' &&
    !v.originalHouse
  ) {
    v.originalHouse = v.house;
    v.house = u.house;
    v.revert = s.clock + 18;
    v.order = 'guard';
    delete v.escortId;
    v.target = 0;
    v.path = [];
    s.effects.push({ a: pos, b, style: 'gas', ttl: 0.6 });
    u.target = 0;
    return;
  }
  const style =
    u.kind === 'special' && baseHouse(u.house) === 'atreides'
      ? 'sonic'
      : u.kind === 'launcher' || u.kind === 'rocketTurret'
        ? 'rocket'
        : 'shot';
  hit(s, u, v, turret ? 32 : t.damage, style);
  if (u.kind === 'saboteur') u.hp = 0;
  if (style === 'sonic')
    for (const e of s.objects)
      if (e !== v && hostile(e) && near(center(e), b) < 1.5) hit(s, u, e, t.damage * 0.5, style);
}
export function palacePower(s, id, point) {
  const e = byId(s, id);
  if (
    s.status !== 'playing' ||
    e?.house !== s.house ||
    e.kind !== 'palace' ||
    e.ready > 0 ||
    !inBounds(s, point.x, point.y) ||
    (baseHouse(e.house) !== 'vernius' && !s.seen[cellIndex(s, point.x, point.y)])
  )
    return false;
  e.ready = 75;
  if (baseHouse(e.house) === 'harkonnen') {
    for (const v of s.objects)
      if (v.hp > 0 && near(center(v), point) < 3.5) hit(s, e, v, 400, 'rocket');
    s.effects.push({ a: point, b: point, style: 'blast', ttl: 1 });
  } else if (baseHouse(e.house) === 'corrino') {
    for (let i = 0; i < 4; i++) spawn(s, 'troopers', e.house, point);
  } else if (baseHouse(e.house) === 'ecaz') {
    for (const u of s.objects)
      if (!u.w && u.hp > 0 && u.house === e.house && near(u, point) <= 4)
        u.hp = Math.min(u.max, u.hp + u.max / 2);
  } else if (baseHouse(e.house) === 'vernius') {
    reveal(s, point.x, point.y, 10);
  } else if (baseHouse(e.house) === 'atreides') {
    for (let i = 0; i < 5; i++) spawn(s, 'infantry', e.house, point);
  } else {
    const target = closest(
      s.objects.filter((v) => v.w && !allied(s, v.house, s.house) && v.hp > 0),
      point,
    );
    const u = spawn(s, 'saboteur', e.house, center(e));
    if (u && target) {
      u.order = 'attack';
      u.target = target.id;
    }
  }
  note(s, houses[baseHouse(e.house)].power + ' — приказ выполнен.');
  return true;
}
function changeEnemyCredits(s, house, amount) {
  if (s.rivalCredits && Object.hasOwn(s.rivalCredits, house)) s.rivalCredits[house] += amount;
  else s.enemyCredits += amount;
}
function buildForEnemy(s, house, enemies) {
  const credits = s.rivalCredits?.[house] ?? s.enemyCredits;
  const site = (s.enemySites || []).find((p) => {
    const t = types[p.kind];
    if ((house && p.house !== house) || !has(s, 'yard', p.house) || credits < t.cost) return false;
    for (let y = p.y; y < p.y + t.h; y++)
      for (let x = p.x; x < p.x + t.w; x++)
        if (
          s.objects.some(
            (e) =>
              e.hp > 0 &&
              (occupies(e, x, y) || (!e.w && Math.floor(e.x) === x && Math.floor(e.y) === y)),
          )
        )
          return false;
    return true;
  });
  if (site) {
    add(s, site.kind, site.house, site.x, site.y);
    changeEnemyCredits(s, site.house, -types[site.kind].cost);
    return;
  }
  const producers = enemies.filter((e) => ['heavy', 'barracks', 'yard'].includes(e.kind));
  const b = producers[Math.floor(s.clock) % Math.max(1, producers.length)];
  if (b && enemies.filter((e) => !e.w).length < 8 + s.level * 2) {
    const kind = b.kind === 'heavy' ? 'tank' : b.kind === 'barracks' ? 'infantry' : 'trike';
    if (credits >= types[kind].cost && spawn(s, kind, b.house, center(b)))
      changeEnemyCredits(s, b.house, -types[kind].cost);
  }
}
function sendRaid(s, house, enemies) {
  const troops = enemies
    .filter((e) => !e.w && types[e.kind].damage && e.order !== 'attack')
    .slice(0, s.level <= 2 ? 1 : Math.min(2 + Math.floor(s.clock / 160), s.level + 1, 8));
  for (const u of troops) {
    const v = closest(
      s.objects.filter(
        (e) =>
          (house ? !allied(s, e.house, house) : e.house === s.house) &&
          e.hp > 0 &&
          !(e.docking?.progress > 0.62),
      ),
      u,
    );
    if (v) {
      u.order = 'attack';
      u.target = v.id;
    }
  }
}
const expansion = [
  'wind',
  'refinery',
  'barracks',
  'light',
  'radar',
  'heavy',
  'silo',
  'turret',
  'research',
  'airfield',
  'rocketTurret',
  'repairBay',
  'palace',
];
function planBase(s, side, army) {
  const yard = army.find((b) => b.kind === 'yard');
  const buildings = army.filter((b) => b.w);
  let reserve = 0;
  if (yard && !yard.job && !yard.completed?.length) {
    const grid = power(s, side);
    const next = expansion.find(
      (k) => !buildings.some((b) => b.kind === k) && available(s, yard, k, side),
    );
    const kind = next && grid.demand + Math.max(0, types[next].power) > grid.supply ? 'wind' : next;
    if (kind) {
      reserve = types[kind].cost;
      if (s.rivalCredits[side] >= reserve && constructionSite(s, yard, kind, buildings, placement))
        buyProduction(s, yard, kind);
    }
  }
  if (army.filter((u) => !u.w).length >= 8 + s.level * 2) return;
  const choices = [
    ['heavy', 'tank'],
    ['light', 'trike'],
    ['barracks', 'infantry'],
  ];
  for (const [factory, kind] of choices) {
    const b = buildings.find((e) => e.kind === factory && !e.job);
    if (
      b &&
      s.rivalCredits[side] >= types[kind].cost + (yard?.job ? 0 : reserve) &&
      buyProduction(s, b, kind)
    )
      break;
  }
}
function finishComputerConstruction(s, side, army) {
  const yard = army.find((b) => b.kind === 'yard' && b.completed?.length);
  if (!yard) return;
  const kind = yard.completed[0].kind,
    t = types[kind],
    spot = constructionSite(s, yard, kind, army, placement);
  if (!spot) return;
  const check = placement(s, kind, spot.x, spot.y, side);
  const cost = Math.round(t.w * t.h * (1 - check.fraction)) * types.slab.cost;
  if (s.rivalCredits[side] >= cost) {
    changeEnemyCredits(s, side, -cost);
    layConcrete(s, spot.x, spot.y, t.w, t.h);
  }
  placeCompleted(s, yard, 0, spot.x, spot.y);
}
function enemyTurn(s) {
  if (s.ai) {
    for (const [side, plan] of Object.entries(s.ai)) {
      const army = s.objects.filter((e) => e.hp > 0 && e.house === side);
      finishComputerConstruction(s, side, army);
      if (s.clock >= plan.build) {
        planBase(s, side, army);
        survey(s, army, plan);
        plan.build = s.clock + Math.max(12, 34 - s.level * 2) * plan.pace;
      }
      if (s.clock >= plan.raid) {
        sendRaid(s, side, army);
        plan.raid = s.clock + Math.max(65, 120 - s.level * 4) * plan.pace;
      }
    }
    return;
  }
  const build = s.level > 1 && s.clock >= s.enemyBuild,
    raid = s.clock >= s.raid;
  if (!build && !raid) return;
  if (build) s.enemyBuild = s.clock + Math.max(12, 34 - s.level * 2);
  if (raid) s.raid = s.clock + (s.level <= 2 ? 145 : Math.max(65, 120 - s.level * 4));
  for (const house of s.opponents ?? [null]) {
    const enemies = s.objects.filter(
      (e) => e.hp > 0 && (house ? e.house === house : e.house !== s.house),
    );
    if (build) {
      if (s.mode === 'skirmish') {
        finishComputerConstruction(s, house, enemies);
        planBase(s, house, enemies);
      } else buildForEnemy(s, house, enemies);
    }
    if (raid) sendRaid(s, house, enemies);
  }
}
function wormTurn(s) {
  if (s.level < 3) return;
  if (s.worm && s.clock >= s.worm.at) {
    const v = byId(s, s.worm.id);
    if (v && near(v, s.worm) < 1.8 && !['rock', 'ridge'].includes(s.cells[cellIndex(s, v.x, v.y)]))
      hit(s, s.worm, v, v.max, 'blast');
    s.worm = null;
  }
  if (s.clock < s.wormAt) return;
  s.wormAt = s.clock + 105;
  const v = s.objects.find(
    (e) =>
      !e.w &&
      e.hp > 0 &&
      !foot(e.kind) &&
      !flying(e.kind) &&
      !['rock', 'ridge'].includes(s.cells[cellIndex(s, e.x, e.y)]),
  );
  if (v) {
    s.worm = { x: v.x, y: v.y, id: v.id, at: s.clock + 5 };
    if (v.house === s.house) note(s, 'Червь под песком! Уведите технику на скалу.');
  }
}
function runFactory(s, e, dt, online) {
  if (e.job.progress < 1) {
    const t = types[e.job.kind];
    e.job.progress = Math.min(1, e.job.progress + (dt * (online ? 1 : 0.5)) / t.time);
  }
  if (e.job.progress < 1) return;
  if (types[e.job.kind].building) {
    (e.completed ??= []).push(e.job);
    if (e.house === s.house) note(s, types[e.job.kind].name + ' · можно разместить.');
  } else {
    const unit = spawn(s, e.job.kind, e.house, center(e));
    if (!unit) return;
    if (e.rally) sendToRally(s, unit, e.rally);
    if (e.house === s.house) note(s, nameOf(e.job.kind, e.house) + ' в строю.');
  }
  e.job = null;
  advanceQueue(s, e);
}

function landingSpot(s, port, kind) {
  for (let y = port.y - 1; y <= port.y + port.h; y++) {
    for (let x = port.x - 1; x <= port.x + port.w; x++) {
      if (!inBounds(s, x, y) || occupies(port, x, y) || blocked(s, x, y, flying(kind))) continue;
      if (
        !s.objects.some((e) => !e.w && e.hp > 0 && Math.floor(e.x) === x && Math.floor(e.y) === y)
      )
        return { x: x + 0.5, y: y + 0.5 };
    }
  }
  return null;
}

function unloadFreight(s, port) {
  port.job.progress = Math.min(1, Math.max(0, 1 - (port.freightAt - s.clock) / freightTime));
  if (s.clock < port.freightAt) return;
  while (port.job) {
    port.job.progress = 1;
    const spot = landingSpot(s, port, port.job.kind);
    if (!spot) return;
    const unit = add(s, port.job.kind, port.house, spot.x, spot.y);
    if (port.rally) sendToRally(s, unit, port.rally);
    port.job = port.queue?.shift() ?? null;
  }
  port.departedAt = s.clock;
  delete port.freightAt;
  note(s, 'Фрегат разгружен. Техника передана дому.');
}

export function configureMatch(s, seats) {
  const sides = [s.house, ...s.opponents];
  if (seats.length !== sides.length || seats.some((p, i) => p.side !== sides[i]))
    throw Error('Состав не совпадает с расстановкой баз.');
  s.teams = {};
  s.ai = {};
  s.pilots = {};
  s.competitive = seats.some((p) => p.type === 'human');
  for (const [i, seat] of seats.entries()) {
    if (seat.team) s.teams[seat.side] = seat.team;
    const base = s.objects.find((e) => e.house === seat.side && e.kind === 'yard'),
      home = { x: base.x + 2, y: base.y + 2 };
    if (i && seat.type === 'human') {
      const pilot = {
        house: seat.side,
        credits: 2000,
        reserve: 2000,
        earned: 0,
        seen: Array(s.width * s.height).fill(0),
        home,
        log: [],
      };
      s.pilots[seat.side] = pilot;
      s.objects = s.objects.filter((e) => e.house !== seat.side || e.w || e.kind === 'harvester');
      for (const kind of [
        'infantry',
        baseHouse(seat.side) === 'harkonnen' ? 'quad' : 'trike',
        'tank',
      ])
        spawn(s, kind, seat.side, home);
    } else if (i) {
      const pace = { easy: 1.65, normal: 1, hard: 0.65 }[seat.difficulty] ?? 1;
      s.ai[seat.side] = { pace, build: 8 * pace, raid: 155 * pace };
    }
  }
  shareTeamVision(s);
  for (const e of s.objects.filter((e) => e.kind === 'yard')) revealForTeams(s, e, 8.7);
  return s;
}
function shareTeamVision(s) {
  const seenByTeam = new Map();
  for (const view of [s, ...Object.values(s.pilots ?? {})]) {
    const team = s.teams?.[view.house];
    if (!team) continue;
    const shared = seenByTeam.get(team);
    if (!shared) {
      seenByTeam.set(team, view.seen);
      continue;
    }
    if (shared !== view.seen) {
      for (let i = 0; i < shared.length; i++) if (view.seen[i]) shared[i] = 1;
      view.seen = shared;
    }
  }
}
function revealForTeams(s, e, radius) {
  for (const view of [s, ...Object.values(s.pilots ?? {})]) {
    if (allied(s, view.house, e.house)) {
      reveal({ width: s.width, height: s.height, seen: view.seen }, e.x + 0.5, e.y + 0.5, radius);
      return;
    }
  }
}
export function withPilot(s, side, fn) {
  const view = s.pilots?.[side];
  if (!view) return side === s.house ? fn() : false;
  const old = {};
  for (const key of Object.keys(view)) {
    old[key] = s[key];
    s[key] = view[key];
  }
  try {
    return fn();
  } finally {
    for (const key of Object.keys(view)) {
      view[key] = s[key];
      s[key] = old[key];
    }
  }
}
export function tick(s, dt) {
  if (s.status !== 'playing') return;
  s.reserve = Math.max(0, Math.min(s.reserve, s.credits));
  s.clock += dt;
  airSupply(s);
  const grid = power(s);
  const grids = {};
  for (const side of Object.keys(s.pilots ?? {}))
    grids[side] = withPilot(s, side, () => power(s).online);
  for (const side of Object.keys(s.ai ?? {})) grids[side] = power(s, side).online;
  for (const e of [...s.objects]) {
    if (e.hp <= 0) continue;
    const pilot = s.pilots?.[e.house];
    if (pilot) withPilot(s, e.house, () => tickObject(s, e, dt, grids[e.house]));
    else tickObject(s, e, dt, grids[e.house] ?? grid.online);
  }
  if (s.clock >= s.think) {
    s.think = s.clock + 1;
    enemyTurn(s);
    wormTurn(s);
  }
  s.effects = s.effects.filter((f) => (f.ttl -= dt) > 0);
  s.objects = s.objects.filter((e) => e.hp > 0);
  if (s.teams) {
    for (const e of s.objects)
      if (!e.w && s.ai?.[e.house] && s.teams[e.house])
        revealForTeams(s, e, e.kind === 'trike' ? 5.8 : 4);
    const standing = s.objects.filter((e) => e.w && e.hp > 0).map((e) => e.house);
    const teamAlive = (side) => standing.some((other) => allied(s, side, other));
    const contenders = [s.house, ...Object.keys(s.pilots ?? {})];
    const hasOpponent = s.opponents.some((h) => !allied(s, s.house, h));
    if (
      !contenders.some(teamAlive) ||
      (hasOpponent && !standing.some((h) => !allied(s, h, standing[0])))
    ) {
      s.status = teamAlive(s.house) ? 'won' : 'lost';
      s.winners = standing;
    }
    return;
  }
  const quota = missions[s.level - 1][3],
    enemyBuildings = s.objects.some((e) => e.house !== s.house && e.w);
  if (!s.objects.some((e) => e.house === s.house && (e.w || types[e.kind].damage)))
    s.status = 'lost';
  else if (
    (quota && s.earned > 0 && s.credits >= quota - 0.001) ||
    (s.level > 1 && !enemyBuildings)
  )
    s.status = 'won';
  // Без двора и завода квоту первого сектора выполнить уже невозможно.
  else if (s.level === 1 && !has(s, 'yard') && !has(s, 'refinery')) s.status = 'lost';
}
function tickObject(s, e, dt, online) {
  e.cool = Math.max(0, e.cool - dt);
  if (e.revert && e.revert <= s.clock) {
    e.house = e.originalHouse;
    delete e.originalHouse;
    delete e.revert;
    delete e.escortId;
    e.order = e.kind === 'harvester' ? 'harvest' : 'guard';
    e.target = 0;
    e.path = [];
  }
  if (e.kind === 'palace') e.ready = Math.max(0, e.ready - dt);
  if (e.repair) {
    const n = Math.min(dt * 10, e.max - e.hp, s.credits * 2);
    e.hp += n;
    s.credits -= n / 2;
    if (e.hp >= e.max || s.credits < 0.5) e.repair = false;
  }
  if (e.job) {
    if (e.kind === 'starport') unloadFreight(s, e);
    else runFactory(s, e, dt, online);
  }
  if (!e.w) {
    if (e.kind === 'harvester' && e.docking) {
      dockCycle(s, e, dt);
      return;
    }
    if (e.order === 'service') {
      const bay = closest(
        s.objects.filter((v) => v.house === e.house && v.kind === 'repairBay' && v.hp > 0),
        e,
      );
      if (!bay) e.order = 'guard';
      else if (
        Math.abs(e.x - center(bay).x) <= bay.w / 2 + 0.72 &&
        Math.abs(e.y - center(bay).y) <= bay.h / 2 + 0.72
      ) {
        const n = Math.min(dt * 19, e.max - e.hp, s.credits * 3);
        e.hp += n;
        s.credits -= n / 3;
        if (e.hp >= e.max || s.credits < 0.34) e.order = 'guard';
      } else if (!(e.planAt > s.clock)) {
        e.path = pathTo(s, e, bay, 0.72);
        e.planAt = s.clock + 1.5;
      }
    }
    if (e.kind === 'carryall' && e.order === 'guard') {
      const harv = s.objects.find(
        (v) =>
          v.house === e.house &&
          v.kind === 'harvester' &&
          !v.docking &&
          v.order === 'return' &&
          v.cargo > 0 &&
          near(e, v) < 1.5,
      );
      if (harv) {
        const r = closest(
            s.objects.filter((v) => v.kind === 'refinery' && v.house === e.house && v.hp > 0),
            e,
          ),
          p =
            r &&
            near(center(r), harv) > 4 &&
            (refineryGates(r).find((g) => !blocked(s, Math.floor(g.x), Math.floor(g.y))) ??
              freeNear(s, center(r)));
        if (p) {
          harv.x = p.x;
          harv.y = p.y;
          harv.path = [];
          e.x = p.x;
          e.y = p.y;
        }
      } else if (!e.path.length) {
        const v = s.objects.find(
          (u) =>
            u.house === e.house &&
            u.kind === 'harvester' &&
            !u.docking &&
            u.order === 'return' &&
            u.cargo > 0,
        );
        if (v) e.path = [center(v)];
      }
    }
    if (e.order === 'scout' && !e.path.length) {
      const route = groundRoute(s, e, (x, y) => !s.seen[cellIndex(s, x, y)]);
      if (route) {
        e.path = route.path;
        e.dest = route.point;
      } else {
        e.order = 'guard';
        e.dest = null;
        note(s, 'Разведка завершена.');
      }
    }
    if (e.order === 'escort') followHarvester(s, e);
    if (e.kind === 'harvester' && ['return', 'harvest'].includes(e.order)) harvest(s, e, dt);
    if (e.path.length) walk(e, dt);
    else if (e.order === 'move') {
      e.order = e.kind === 'harvester' ? 'harvest' : 'guard';
      e.dest = null;
    }
    if (e.house === s.house) reveal(s, e.x, e.y, e.kind === 'trike' ? 5.8 : 4);
  }
  fight(s, e);
}
function validJob(j) {
  return (
    j &&
    Object.hasOwn(types, j.kind) &&
    Number.isFinite(j.progress) &&
    j.progress >= 0 &&
    j.progress <= 1 &&
    (j.paid === undefined || (Number.isFinite(j.paid) && j.paid >= 0))
  );
}
function validDock(s, d) {
  return (
    d &&
    Number.isInteger(d.ref) &&
    ['in', 'unload', 'out'].includes(d.phase) &&
    inBounds(s, d.x, d.y) &&
    Number.isInteger(d.dx) &&
    Number.isInteger(d.dy) &&
    Math.abs(d.dx) + Math.abs(d.dy) === 1 &&
    Number.isFinite(d.progress) &&
    d.progress >= 0 &&
    d.progress <= 1
  );
}
export function restore(raw, { live = false } = {}) {
  try {
    const s = JSON.parse(raw);
    if (
      s?.version !== 1 ||
      !(houseOrder.includes(s.house) || (live && validSide(s.house))) ||
      !Number.isInteger(s.level) ||
      !missions[s.level - 1] ||
      !['playing', 'won', 'lost'].includes(s.status)
    )
      return null;
    if (s.width === undefined && s.height === undefined) {
      s.width = 34;
      s.height = 28;
    }
    if (!(
      mapSizes.some((m) => m.width === s.width && m.height === s.height) ||
      (s.width === 34 && s.height === 28)
    ))
      return null;
    for (const key of ['cells', 'spice', 'seen', 'slabs'])
      if (!Array.isArray(s[key]) || s[key].length !== s.width * s.height) return null;
    if (
      !Array.isArray(s.objects) ||
      !Array.isArray(s.log) ||
      !s.camera ||
      ![1, 2, 4].includes(s.speed) ||
      !Number.isFinite(s.clock) ||
      !Number.isFinite(s.credits) ||
      !inBounds(s, s.camera.x, s.camera.y)
    )
      return null;
    if (
      !s.objects.every(
        (e) =>
          Object.hasOwn(types, e.kind) &&
          validSide(e.house) &&
          (!e.house.includes('-') || e.house === s.house || s.opponents?.includes(e.house)) &&
          inBounds(s, e.x, e.y) &&
          Number.isFinite(e.hp) &&
          Number.isFinite(e.max) &&
          e.max > 0 &&
          Array.isArray(e.path) &&
          e.path.every((p) => inBounds(s, p.x, p.y)) &&
          (e.docking === undefined || (e.kind === 'harvester' && validDock(s, e.docking))) &&
          (e.rally === undefined ||
            (canRally(e) &&
              Number.isFinite(e.rally?.x) &&
              Number.isFinite(e.rally.y) &&
              inBounds(s, e.rally.x, e.rally.y))) &&
          (e.order !== 'escort' ||
            (Number.isInteger(e.escortId) && e.escortId > 0 && types[e.kind].damage > 0)) &&
          (e.completed === undefined ||
            (e.kind === 'yard' &&
              Array.isArray(e.completed) &&
              e.completed.every(
                (j) =>
                  validJob(j) &&
                  j.progress === 1 &&
                  types[j.kind].producer === 'yard' &&
                  Number.isInteger(j.serial),
              ))) &&
          (!e.job || validJob(e.job)) &&
          (e.queue === undefined ||
            (Array.isArray(e.queue) &&
              (!e.queue.length || e.job) &&
              e.queue.every((j) => validJob(j) && j.progress === 0 && Number.isFinite(j.paid)))),
      )
    )
      return null;
    for (const yard of s.objects.filter((e) => e.kind === 'yard')) {
      const jobs = [
        ...(yard.completed ?? []),
        ...(yard.job ? [yard.job] : []),
        ...(yard.queue ?? []),
      ];
      // Самые ранние сохранения не присваивали заказам номера. Новые номера стабильны после загрузки.
      let serial = Number.isSafeInteger(yard.orderSerial) ? yard.orderSerial : 0;
      for (const job of jobs)
        if (Number.isSafeInteger(job.serial)) serial = Math.max(serial, job.serial);
      for (const job of jobs) if (job.serial === undefined) job.serial = ++serial;
      if (
        !jobs.every((j) => Number.isSafeInteger(j.serial) && j.serial >= 0) ||
        new Set(jobs.map((j) => j.serial)).size !== jobs.length
      )
        return null;
      yard.orderSerial = serial;
      if (yard.job?.progress === 1 && types[yard.job.kind].producer === 'yard') {
        (yard.completed ??= []).push(yard.job);
        yard.job = yard.queue?.shift() ?? null;
      }
    }
    for (const port of s.objects.filter((e) => e.kind === 'starport')) {
      if (port.departedAt !== undefined && !Number.isFinite(port.departedAt)) return null;
      if (!port.job) {
        delete port.freightAt;
        continue;
      }
      if (![port.job, ...(port.queue ?? [])].every((j) => tradeGoods.includes(j.kind))) return null;
      // Из прежней поштучной очереди сохраняем оплату, состав и готовность первого заказа.
      port.freightAt ??= s.clock + (1 - port.job.progress) * freightTime;
      if (!Number.isFinite(port.freightAt)) return null;
    }
    if (s.deliveries && !Array.isArray(s.deliveries)) return null;
    if (
      s.enemySites &&
      (!Array.isArray(s.enemySites) ||
        !s.enemySites.every(
          (p) => types[p.kind]?.building && inBounds(s, p.x, p.y) && validSide(p.house),
        ))
    )
      return null;
    s.mode ??= 'campaign';
    if (
      !['campaign', 'skirmish'].includes(s.mode) ||
      (s.mode === 'skirmish' && (!validSide(s.opponent) || s.opponent === s.house || s.level !== 8))
    )
      return null;
    if (s.mode === 'campaign' && (!campaignHouses.includes(s.house) || s.width > 52)) return null;
    if (s.mode === 'skirmish') {
      s.landscape ??= 'classic';
      if (!Object.hasOwn(landscapes, s.landscape)) return null;
      s.opponents ??= [s.opponent];
      if (!validRivals(s.house, s.opponents) || s.opponents[0] !== s.opponent) return null;
      s.rivalCredits ??= Object.fromEntries(s.opponents.map((h) => [h, s.enemyCredits]));
      if (!s.opponents.every((h) => Number.isFinite(s.rivalCredits[h]) && s.rivalCredits[h] >= 0))
        return null;
    }
    const grant = startingCredits(s.house, s.level, s.mode === 'skirmish');
    s.reserve = Math.max(
      0,
      Math.min(
        grant,
        s.credits,
        Number.isFinite(s.reserve) ? s.reserve : Math.max(0, grant - s.earned),
      ),
    );
    s.groups = Object.fromEntries(
      Object.entries(s.groups || {})
        .filter(([key, ids]) => /^\d$/.test(key) && Array.isArray(ids))
        .map(([key, ids]) => [key, ids.filter(Number.isInteger)]),
    );
    s.effects =
      live && Array.isArray(s.effects)
        ? s.effects.filter(
            (f) =>
              f?.a &&
              f.b &&
              inBounds(s, f.a.x, f.a.y) &&
              inBounds(s, f.b.x, f.b.y) &&
              Number.isFinite(f.ttl),
          )
        : [];
    s.deliveries ??= [];
    if (
      s.mode === 'skirmish' &&
      s.status === 'won' &&
      s.teams &&
      s.opponents.every((h) => allied(s, s.house, h))
    ) {
      s.status = 'playing';
      delete s.winners;
    }
    if (s.pilots) shareTeamVision(s);
    return s;
  } catch {
    return null;
  }
}
