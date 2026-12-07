import {
  newShift,
  craftItem,
  containerContents,
  containerPortions,
  transferItem,
  deathCauses,
  dropItem,
  furnitureCommands,
  bedrollCommands,
  gameMinute,
  huntCommand,
  interact,
  items,
  nearby,
  placeFurniture,
  quickCommand,
  quickInteract,
  markMap,
  fridgeStatus,
  report,
  startMinute,
  swing,
  tick,
  travel,
  treeCommand,
  branchCommand,
  useItem,
} from './simulation.mjs';
import { browserShortcut, installFullscreen } from './fullscreen.mjs';
import { installCoop } from './coop.mjs';
import { createView } from './view.mjs';
import { daylightAt } from './daylight.mjs';
import { installAccounts } from './account-ui.mjs';
import { createGameAudio } from './audio.mjs';
import { carCommands } from './vehicles.mjs';
import {
  bagCapacity,
  bagUsed,
  bindItem,
  defaultHotbar,
  hotbarItem,
  itemAction,
  itemCommands,
  itemDescription,
} from './items.mjs';
import { conditionLabel, nextExpiry, shelfLife } from './food.mjs';
import { doorCommands, isOpening } from './openings.mjs';
import { createHealthCard } from './health-card.mjs';
import { districts, landmarks, isFurniture, size } from './world.mjs';
import { windowCommands } from './windows.mjs';
import { weatherAt, clockText } from './weather.mjs';
import { fireCommands, groundCommands } from './camp.mjs';

const byId = (id) => document.getElementById(id);
const scene = byId('scene');
const dialog = byId('overlay');
const overlayAction = byId('overlay-action');
const resultStatus = byId('result-status');
const atlas = byId('atlas');
const atlasCanvas = byId('atlas-map');
const bag = byId('bag');
const healthCard = byId('health-card');
const healthButton = byId('open-health');
const bagItems = byId('bag-items');
const bagFeedback = byId('bag-feedback');
const mapMenu = byId('map-menu');
const mapActions = [...mapMenu.querySelectorAll('[data-map-action]')];
const objectActions = byId('object-actions');
const audio = createGameAudio();
const availableMenuButtons = () => [
  ...mapMenu.querySelectorAll('button:not([hidden]):not(:disabled)'),
];
const startButton = byId('start');
const context = byId('context');
const contextLabel = byId('context-label');
const contextSecondary = byId('context-secondary');
const contextSecondaryLabel = byId('context-secondary-label');
const events = byId('events');
const touchSprint = byId('touch-sprint');
const touchControls = document.querySelector('.touch-controls');
const directionButtons = [...touchControls.querySelectorAll('[data-direction]')];
const footControls = { up: 'Вверх', down: 'Вниз', left: 'Влево', right: 'Вправо' };
const carControls = {
  up: 'Газ',
  down: 'Тормоз и задний ход',
  left: 'Руль влево',
  right: 'Руль вправо',
};
const slots = defaultHotbar.map((_, index) => {
  const button = byId('quick-slot').content.firstElementChild.cloneNode(true);
  button.querySelector('kbd').textContent = index + 1;
  button.setAttribute('aria-keyshortcuts', String(index + 1));
  byId('quick-slots').append(button);
  return button;
});
const meters = ['health', 'stamina', 'food', 'water'].map((key) => ({
  key,
  meter: byId(key),
  value: byId(`${key}-value`),
}));

const keys = new Set();
const pointers = new Map();
const directions = {
  up: [0, -1],
  left: [-1, 0],
  down: [0, 1],
  right: [1, 0],
};
const keyboard = {
  KeyW: 'up',
  KeyV: 'up',
  ArrowUp: 'up',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyD: 'right',
  ArrowRight: 'right',
};
const slotNumber = (code) => Number(/^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1]) || 0;
const quickKeys = { KeyE: 'E', KeyF: 'F' };
const touch = matchMedia('(pointer: coarse), (max-width: 690px)');
const timeText = (minute) =>
  [Math.floor(minute / 60) % 24, minute % 60]
    .map((part) => String(part).padStart(2, '0'))
    .join(':');
const elapsedText = (elapsed) => {
  const total = Math.floor(elapsed);
  const minutes = Math.floor(total / 60);
  const seconds = String(total % 60).padStart(2, '0');
  if (minutes < 60) return `${minutes}:${seconds}`;
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}:${seconds}`;
};

let game = newShift();
let accounts;
let coop;
let shownEvent = null;
let lastFrame = 0;
let lastHud = 0;
let panel = '';
let painted = false;
let mapSelection = null;
let travelMode = 'walk';
let pendingModifier = null;
function setTravelMode(mode) {
  travelMode = mode;
  touchSprint.setAttribute('aria-pressed', String(mode === 'run'));
  setText(byId('travel-mode'), mode === 'run' ? 'Бег' : mode === 'sneak' ? 'Скрытность' : '');
}
let mousePosition = null;
let openContainer = null;
let seenSearch = 0;
let lastBagView = '';
function checkSearch() {
  if (game.searchSerial === seenSearch) return;
  seenSearch = game.searchSerial;
  if (
    !game.searchTarget ||
    !accounts?.active ||
    game.phase !== 'playing' ||
    dialog.open ||
    healthCard.open ||
    atlas.open
  )
    return;
  openContainer = game.searchTarget;
  closeMapMenu();
  clearInput();
  renderBag();
  setText(bagFeedback, 'Перетащите предмет или нажмите стрелку, чтобы переложить одну штуку.');
  if (!bag.open) {
    bag.showModal();
    byId('close-bag').focus();
  }
}

function setText(node, value) {
  if (node.textContent !== String(value)) node.textContent = value;
}

function syncLog() {
  if (shownEvent === game.log.at(-1)) return;
  const previous = game.log.indexOf(shownEvent);
  if (previous < 0) events.replaceChildren();
  for (const entry of game.log.slice(previous + 1)) {
    const row = document.createElement('li');
    row.className = entry.kind;
    const time = document.createElement('time');
    time.dateTime = timeText(entry.time);
    time.textContent = time.dateTime;
    const text = document.createElement('span');
    text.textContent = entry.text;
    row.append(time, text);
    events.append(row);
  }
  while (events.children.length > 3) events.firstElementChild.remove();
  events.scrollTop = events.scrollHeight;
  shownEvent = game.log.at(-1);
}

function syncHud() {
  const { phase, player, inventory } = game;
  game.actorName = accounts?.account?.login;
  const minute = gameMinute(game);
  setText(byId('day'), `День ${String(Math.floor(minute / 1440) + 1).padStart(2, '0')}`);
  byId('clock').dateTime = timeText(minute);
  setText(byId('clock'), timeText(minute));
  const { period } = daylightAt(minute);
  const weather = weatherAt(minute, game.weatherSeed);
  setText(
    byId('day-period'),
    [
      period,
      game.sleep && (game.cooperative && !game.fastSleep ? 'Сон' : 'Ускоренный сон'),
      player.foodPoisoned && 'Отравление',
      weather.season,
      weather.label + ' ' + weather.temperature + ' °C',
      player.warmth < 25 && 'Холод',
      player.fatigue >= 65 && 'Усталость',
    ]
      .filter(Boolean)
      .join(' · '),
  );
  scene.classList.toggle('placing-furniture', Boolean(game.movingFurniture));
  for (const { key, meter, value } of meters) {
    const current = Math.round(player[key]);
    if (meter.value !== current) meter.value = current;
    setText(value, current);
  }
  for (const [index, slot] of slots.entries()) {
    const key = hotbarItem(game, index);
    slot.hidden = !key;
    if (!key) continue;
    if (slot.dataset.item !== key) {
      slot.dataset.item = key;
      setItemIcon(slot.querySelector('.item-icon'), key);
      setText(slot.querySelector('.item-name'), items[key].label);
    }
    setText(slot.querySelector('.count'), inventory[key]);
    slot.classList.toggle('empty', !inventory[key]);
    slot.disabled = !inventory[key] || phase !== 'playing' || Boolean(game.sleep);
    const label = `${index + 1} · ${itemAction(game, key) || items[key].label} · В запасе ${inventory[key]}`;
    if (slot.title !== label) {
      slot.title = label;
      slot.setAttribute('aria-label', label);
    }
  }
  byId('infection-alert').hidden = !player.infection || phase !== 'playing';
  const healthLabel = player.infection
    ? 'Карточка персонажа. Заражение'
    : player.wounds.length
      ? `Карточка персонажа. Повреждения ${player.wounds.length}`
      : 'Карточка персонажа';
  if (healthButton.getAttribute('aria-label') !== healthLabel)
    healthButton.setAttribute('aria-label', healthLabel);
  healthButton.classList.toggle('injured', Boolean(player.wounds.length || player.infection));
  const target = phase === 'playing' ? nearby(game) : null;
  if (context === document.activeElement && !target) scene.focus({ preventScroll: true });
  context.hidden = !target;
  const command = quickCommand(game, target);
  const alternate = quickCommand(game, target, 'F');
  contextSecondary.hidden = !alternate;
  if (alternate) setText(contextSecondaryLabel, alternate.label);
  if (command) {
    const object = {
      door: 'дверью',
      window: 'окном',
      car: 'машиной',
      tree: 'деревом',
      bed: 'кроватью',
      bedroll: 'спальником',
      campfire: 'костром',
    }[target.kind];
    const condition = target.kind === 'car' ? ` Прочность кузова ${target.durability}%.` : '';
    const secondary = alternate ? ` F — ${alternate.label}.` : '';
    setText(
      contextLabel,
      game.vehicle ? `${command.label} · ${target.durability}%` : command.label,
    );
    context.setAttribute(
      'aria-label',
      `Действия с ${object}. E — ${command.label}.${secondary}${condition}`,
    );
  } else if (target?.kind === 'pickup') {
    setText(contextLabel, `Подобрать · ${target.name}`);
    context.setAttribute('aria-label', `Подобрать. ${target.name}.`);
  } else if (target) {
    setText(contextLabel, target.kind === 'corpse' ? 'Обыскать тело' : target.name);
    context.setAttribute('aria-label', `Обыскать. ${target.name}`);
  }
  setText(
    byId('touch-search'),
    game.sleep
      ? 'Проснуться'
      : isOpening(target) ||
          isFurniture(target) ||
          ['tree', 'campfire', 'bedroll'].includes(target?.kind)
        ? target.name
        : target?.kind === 'car'
          ? 'Машина'
          : 'Обыск',
  );
  byId('touch-hit').hidden = Boolean(game.vehicle || game.sleep);
  touchSprint.hidden = Boolean(game.vehicle || game.sleep);
  const controlLabels = game.vehicle ? carControls : footControls;
  for (const button of directionButtons) {
    const label = controlLabels[button.dataset.direction];
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
  }

  startButton.hidden = phase !== 'ready';
  setText(byId('survival-time'), elapsedText(game.elapsed));
  syncLog();
  checkSearch();
}

function clearInput() {
  mousePosition = null;
  keys.clear();
  pointers.clear();
  pendingModifier = null;
  if (game.crouching) {
    game.crouching = false;
    painted = false;
  }
}

function start() {
  if (!accounts?.active || dialog.open || atlas.open || bag.open || game.phase !== 'ready') return;
  game.phase = 'playing';
  accounts.changed();
  syncHud();
  scene.focus({ preventScroll: true });
}

function restart() {
  if (dialog.open) dialog.close();
  clearInput();
  setTravelMode('walk');
  game = newShift();
  painted = false;
  syncHud();
  start();
}

function showPanel(kind) {
  if (dialog.open || atlas.open || bag.open) return;
  closeMapMenu();
  clearInput();
  panel = kind;
  const messages = {
    help: [
      'Управление',
      'Бег и удары привлекают заражённых. Обыскивайте ящики и следите за запасами.',
      'Закрыть',
    ],
    pause: [
      'Пауза',
      'Игровое время остановлено. Можно вернуться к смене или начать заново.',
      'Продолжить',
    ],
    resume: ['Смена сохранена', 'Продолжите с того места, где остановились.', 'Продолжить смену'],
    lost: [
      game.player.turned ? 'Персонаж превратился в заражённого' : 'Персонаж погиб',
      '',
      'Новая смена',
    ],
  };
  const [title, description, action] = messages[kind];
  const lost = kind === 'lost';
  setText(byId('overlay-title'), title);
  setText(byId('overlay-copy'), description);
  byId('overlay-copy').hidden = lost;
  setText(overlayAction, action);
  overlayAction.disabled = false;
  resultStatus.hidden = true;
  byId('run-results').hidden = !lost;
  if (lost) {
    const minutes = gameMinute(game) - startMinute;
    const days = Math.floor(minutes / 1440);
    const hours = Math.floor(minutes / 60) % 24;
    setText(byId('result-time'), elapsedText(game.elapsed));
    setText(byId('result-days'), `${days} д ${hours} ч ${minutes % 60} мин`);
    setText(
      byId('result-kills'),
      game.retiredKills + game.zombies.filter((zombie) => zombie.health === 0).length,
    );
    setText(byId('result-cause'), deathCauses[game.deathCause] ?? 'Неизвестна');
  }
  byId('control-list').hidden = kind !== 'help';
  byId('audio-settings').hidden = kind !== 'pause' && kind !== 'resume';
  byId('restart').hidden = kind !== 'pause' || coop?.active;
  if (kind === 'lost' && coop?.active) setText(overlayAction, 'Вернуться в личную смену');
  byId('overlay-account').hidden = kind === 'help';
  dialog.showModal();
  overlayAction.focus();
}

function pressAction(action) {
  if (coop?.active && !coop.ready) return;
  if (!accounts?.active || dialog.open || atlas.open || bag.open) return;
  if (action === interact || action === quickInteract || action === swing) game.order = null;
  start();
  action(game);
  accounts.changed();
  syncHud();
}

function movement() {
  const active = new Set([...pointers.values(), ...[...keys].map((key) => keyboard[key])]);
  return {
    x: Number(active.has('right')) - Number(active.has('left')),
    y: Number(active.has('down')) - Number(active.has('up')),
    crouch: travelMode === 'sneak',
    look: mousePosition ? view.lookHeading(game.player, mousePosition) : null,
    sprint: travelMode === 'run',
  };
}

function closeMapMenu(restoreFocus = false) {
  if (!mapSelection) return;
  const { origin } = mapSelection;
  mapSelection = null;
  mapMenu.hidden = true;
  if (restoreFocus) origin.focus({ preventScroll: true });
}

function setMenuCommands(commands) {
  objectActions.replaceChildren(
    ...commands.map(({ id, label, disabled }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.dataset.mapAction = id;
      button.disabled = Boolean(disabled);
      button.setAttribute('role', 'menuitem');
      button.textContent = label;
      return button;
    }),
  );
  objectActions.hidden = !commands.length;
}

function placeMenu(host, clientX, clientY) {
  host.append(mapMenu);
  mapMenu.hidden = false;
  const padding = 8;
  mapMenu.style.left = `${Math.max(padding, Math.min(clientX, innerWidth - mapMenu.offsetWidth - padding))}px`;
  mapMenu.style.top = `${Math.max(padding, Math.min(clientY, innerHeight - mapMenu.offsetHeight - padding))}px`;
  const firstAction = availableMenuButtons()[0];
  if (firstAction) firstAction.focus({ preventScroll: true });
  else closeMapMenu(true);
}

function showMapMenu(origin, clientX, clientY, position, target) {
  if (dialog.open || bag.open) return;
  clearInput();
  const overAtlas = origin === atlasCanvas;
  if (!overAtlas && game.vehicle) target = game.vehicle;
  if (game.sleep) target = game.sleep.bed;
  mapSelection = { origin, position, target };
  const onMap =
    position.x >= 0 && position.x < size.width && position.y >= 0 && position.y < size.height;
  const [walk, run, search, hit] = mapActions;
  const placing = !overAtlas && game.movingFurniture && !game.vehicle && !game.sleep;
  walk.disabled = !onMap || Boolean(game.vehicle || game.sleep);
  run.disabled = walk.disabled;
  walk.hidden = Boolean(game.vehicle || game.sleep || placing);
  run.hidden = walk.hidden;
  const treeAction = target?.kind === 'tree' ? treeCommand(game, target) : null;
  const propCommands = target?.fridge
    ? [
        { id: 'interact', label: 'Открыть холодильник' },
        game.fridgePower.get(target)?.powered === false
          ? { id: 'fridge-on', label: 'Включить холодильник' }
          : { id: 'fridge-off', label: 'Отключить холодильник' },
      ]
    : isFurniture(target)
      ? furnitureCommands(game, target)
      : target?.kind === 'bedroll'
        ? bedrollCommands(game, target)
        : treeAction
          ? [branchCommand(game, target), treeAction]
          : target?.kind === 'campfire'
            ? fireCommands(game, target)
            : target?.kind === 'rabbit'
              ? [huntCommand(game)]
              : [];
  const commands =
    target?.kind === 'door'
      ? doorCommands(game, target)
      : target?.kind === 'window'
        ? windowCommands(game, target)
        : target?.kind === 'car'
          ? carCommands(game, target)
          : target?.kind === 'pickup'
            ? [
                { id: 'pick-up', label: 'Подобрать' },
                { id: 'inspect-ground', label: 'Осмотреть предмет' },
              ]
            : propCommands;
  search.hidden = !target || Boolean(placing) || commands.length > 0;
  if (placing) {
    setMenuCommands([
      {
        id: 'place-furniture',
        label: target?.kind === 'door' ? 'Подпереть дверь' : 'Поставить мебель',
      },
      { id: 'cancel-furniture', label: 'Отменить перенос' },
    ]);
  } else {
    setMenuCommands(
      overAtlas && onMap
        ? [{ id: 'mark-location', label: 'Оставить метку здесь' }]
        : !overAtlas && !target
          ? groundCommands(game, position, gameMinute(game))
          : commands,
    );
  }
  hit.hidden = overAtlas || Boolean(game.vehicle || game.sleep || placing);
  setText(byId('map-menu-title'), target?.name || 'Место на карте');
  placeMenu(overAtlas ? atlas : document.body, clientX, clientY);
}

function showItemMenu(origin, key, clientX, clientY) {
  const commands = itemCommands(game, key);
  if (!commands.length || dialog.open || atlas.open) return;
  clearInput();
  mapSelection = { origin, key };
  for (const button of mapActions) button.hidden = true;
  setText(byId('map-menu-title'), items[key].label);
  const condition = foodLabel(key);
  if (condition) setText(byId('map-menu-title'), items[key].label + ' · ' + condition);
  setMenuCommands([...commands, { id: 'item-bind', label: 'Назначить на клавишу…' }]);
  placeMenu(bag.open ? bag : document.body, clientX, clientY);
}

function setItemIcon(icon, key) {
  icon.className = `item-icon item-${key}`;
  if (items[key].slot) {
    icon.classList.add(`gear-${items[key].slot}`);
    icon.style.setProperty('--gear-color', items[key].color);
  }
  if (items[key].color && !items[key].slot) {
    icon.classList.add('gear-tool');
    icon.style.setProperty('--gear-color', items[key].color);
  }
}
function foodLabel(key, expires) {
  return shelfLife(key)
    ? conditionLabel(key, expires ?? nextExpiry(game, key), gameMinute(game))
    : '';
}
function transfer(key, direction) {
  if (!openContainer || (coop?.active && !coop.ready)) return;
  const moved = transferItem(game, openContainer, key, direction);
  setText(
    bagFeedback,
    moved
      ? `${items[key].label} · ${direction === 'take' ? 'в рюкзак' : 'в контейнер'}`
      : direction === 'take' && bagUsed(game) >= bagCapacity(game)
        ? openContainer.kind === 'corpse'
          ? 'Рюкзак заполнен. Освободите место через меню предмета.'
          : 'Рюкзак заполнен. Переложите вещь в контейнер, чтобы освободить место.'
        : 'Предмет уже перемещён или контейнер слишком далеко.',
  );
  if (moved) {
    accounts.changed();
    renderBag();
    syncHud();
  }
}
function renderBag() {
  const stock = openContainer ? containerContents(game, openContainer) : null;
  const corpse = openContainer?.kind === 'corpse';
  const conditionFor = (key) => foodLabel(key, containerPortions(game, openContainer, key)[0]);
  const snapshot = JSON.stringify([
    game.inventory,
    game.equipment,
    game.player.hotbar,
    game.player.foodDates,
    Object.keys(game.inventory)
      .filter((k) => game.inventory[k] && shelfLife(k))
      .map((k) => foodLabel(k)),
    stock &&
      Object.keys(stock)
        .filter((k) => shelfLife(k))
        .map(conditionFor),
    openContainer?.fridge && fridgeStatus(game, openContainer),
    openContainer?.kind,
    openContainer?.x,
    openContainer?.y,
    stock,
    openContainer && game.containerDates.get(openContainer),
  ]);
  if (lastBagView === snapshot) return;
  lastBagView = snapshot;
  const previous = document.activeElement?.dataset;
  bag.classList.toggle('searching', Boolean(openContainer));
  byId('container-pane').hidden = !openContainer;
  if (openContainer) {
    const distanceTo = (place) => Math.hypot(place.x - openContainer.x, place.y - openContainer.y);
    const closest = (places) => places.reduce((a, b) => (distanceTo(a) < distanceTo(b) ? a : b));
    const district = closest(districts);
    const landmark = closest(landmarks);
    const location = [landmark.label];
    if (distanceTo(district) < distanceTo(landmark)) location[0] = district.label;
    else if (openContainer.specialty) location.push(district.label);
    const cooling = openContainer.fridge ? ' · ' + fridgeStatus(game, openContainer) : '';
    setText(byId('container-name'), openContainer.name + cooling);
    setText(
      byId('container-location'),
      `${location.join(' · ')} · ${Math.floor(openContainer.x)}, ${Math.floor(openContainer.y)}`,
    );
    const nodes = Object.entries(stock)
      .filter(([, n]) => n)
      .map(([key, count]) => {
        const li = document.createElement('li');
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.take = key;
        button.draggable = true;
        const icon = document.createElement('span');
        setItemIcon(icon, key);
        icon.setAttribute('aria-hidden', 'true');
        const name = document.createElement('span');
        name.textContent = items[key].label;
        const detail = document.createElement('span');
        detail.className = 'bag-item-count';
        detail.textContent = '×' + count + (shelfLife(key) ? ' · ' + conditionFor(key) : '');
        button.title = 'Взять в рюкзак · ' + items[key].label;
        button.setAttribute('aria-label', button.title + ' · ' + detail.textContent);
        const arrow = document.createElement('span');
        arrow.className = 'transfer-arrow';
        arrow.textContent = '←';
        arrow.setAttribute('aria-hidden', 'true');
        button.append(arrow, icon, name, detail);
        li.append(button);
        return li;
      });
    if (!nodes.length) {
      const empty = document.createElement('li');
      empty.className = 'bag-empty';
      empty.textContent = corpse ? 'На теле ничего не осталось' : 'Контейнер пуст';
      nodes.push(empty);
    }
    byId('container-items').replaceChildren(...nodes);
  }
  const { pack, coat, weapon } = game.equipment;
  const ammo = items[weapon]?.ranged?.ammo;
  setText(
    byId('bag-equipment'),
    `${items[pack].label} · ${bagUsed(game)} / ${bagCapacity(game)} мест
Надето · ${items[game.equipment.under].label} · ${items[coat].label}
В руках · ${weapon ? items[weapon].label : 'Ничего'}${ammo ? ' · ' + items[ammo].label + ' ×' + game.inventory[ammo] : ''}`,
  );
  const nodes = [];
  for (const [key, count] of Object.entries(game.inventory)) {
    if (!count) continue;
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.bagItem = key;
    const icon = document.createElement('span');
    setItemIcon(icon, key);
    icon.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.textContent = items[key].label;
    const detail = document.createElement('span');
    detail.className = 'bag-item-count';
    detail.textContent = items[key].capacity
      ? `${items[key].capacity} мест · ×${count}`
      : game.equipment[key] || weapon === key
        ? `×${count} · В использовании`
        : `×${count}`;
    const slot = game.player.hotbar.findIndex((_, index) => hotbarItem(game, index) === key);
    detail.textContent = [detail.textContent, foodLabel(key), slot >= 0 && `[${slot + 1}]`]
      .filter(Boolean)
      .join(' · ');
    button.append(icon, label, detail);
    row.append(button);
    if (openContainer && !corpse) {
      button.draggable = true;
      row.className = 'transfer-row';
      const store = document.createElement('button');
      store.type = 'button';
      store.className = 'transfer-arrow';
      store.dataset.store = key;
      store.textContent = '→';
      store.title = 'Переложить в контейнер · ' + items[key].label;
      store.setAttribute('aria-label', store.title);
      row.append(store);
    }
    nodes.push(row);
  }
  if (!nodes.length) {
    const empty = document.createElement('li');
    empty.className = 'bag-empty';
    empty.textContent = 'Рюкзак пуст.';
    nodes.push(empty);
  }
  bagItems.replaceChildren(...nodes);
  if (previous)
    for (const attr of ['take', 'store', 'bagItem'])
      if (previous[attr]) {
        const selector = { take: 'data-take', store: 'data-store', bagItem: 'data-bag-item' }[attr];
        (
          bag.querySelector(`[${selector}="${previous[attr]}"]`) ||
          bag.querySelector(`[${selector}]`) ||
          byId('close-bag')
        ).focus({ preventScroll: true });
        break;
      }
}

function runItemAction(key, action) {
  if (coop?.active && !coop.ready) return;
  if (!game.inventory[key]) return;
  if (action.startsWith('bind-')) {
    const number = Number(action.slice(5));
    bindItem(game, key, number);
    accounts.changed();
    syncHud();
    if (bag.open) {
      renderBag();
      setText(
        bagFeedback,
        number ? `${items[key].label} · клавиша ${number}` : 'Назначение снято.',
      );
      bagItems.querySelector(`[data-bag-item="${key}"]`)?.focus();
    }
    return;
  }
  if (action === 'item-inspect') {
    const description = [itemDescription(key), foodLabel(key)].filter(Boolean).join(' ');
    if (bag.open) setText(bagFeedback, description);
    else {
      report(game, description);
      syncHud();
    }
    return;
  }
  if (game.phase === 'ready' && bag.open) bag.close();
  start();
  if (action === 'item-use') useItem(game, key);
  else if (action === 'drink-untreated') useItem(game, key, action);
  else if (action === 'item-drop') dropItem(game, key);
  else if (action === 'item-craft') craftItem(game, key);
  accounts.changed();
  painted = false;
  syncHud();
  if (bag.open) {
    renderBag();
    setText(bagFeedback, game.log.at(-1).text);
    (bagItems.querySelector(`[data-bag-item="${key}"]`) || byId('close-bag')).focus();
  }
}

function installBagControls() {
  function opened() {
    if (dialog.open || atlas.open || bag.open) return;
    closeMapMenu();
    clearInput();
    openContainer = null;
    renderBag();
    setText(bagFeedback, 'Выберите предмет, чтобы открыть меню действий.');
    bag.showModal();
    byId('close-bag').focus();
  }

  byId('open-bag').addEventListener('click', opened);
  byId('close-bag').addEventListener('click', () => bag.close());
  bag.addEventListener('close', () => {
    closeMapMenu();
    openContainer = null;
    lastBagView = '';
  });

  function openFromButton(event) {
    const origin = event.target.closest('[data-item], [data-bag-item]');
    if (!origin) return;
    const key = origin.dataset.item || origin.dataset.bagItem;
    if (
      event.type === 'keydown' &&
      event.key !== 'ContextMenu' &&
      !(event.shiftKey && event.key === 'F10')
    )
      return;
    event.preventDefault();
    const point = origin.getBoundingClientRect();
    const x = event.type === 'contextmenu' ? event.clientX : point.left;
    const y = event.type === 'contextmenu' ? event.clientY : point.bottom;
    showItemMenu(origin, key, x, y);
  }

  for (const target of [bagItems, ...slots]) {
    target.addEventListener('contextmenu', openFromButton);
    target.addEventListener('keydown', openFromButton);
  }
  bagItems.addEventListener('click', openFromButton);
  bag.addEventListener('click', (event) => {
    const node = event.target.closest('[data-take],[data-store]');
    if (node)
      transfer(node.dataset.take || node.dataset.store, node.dataset.take ? 'take' : 'store');
  });
  let dragged = null;
  bag.addEventListener('dragstart', (event) => {
    const row = event.target.closest('[data-bag-item],[data-take]');
    if (!openContainer || !row) return;
    dragged = {
      key: row.dataset.bagItem || row.dataset.take,
      fromPack: Boolean(row.dataset.bagItem),
    };
    event.dataTransfer.setData('text/plain', dragged.key);
    event.dataTransfer.effectAllowed = 'move';
  });
  for (const [id, pack] of [
    ['pack-pane', true],
    ['container-pane', false],
  ]) {
    const pane = byId(id);
    pane.addEventListener('dragover', (event) => {
      if (dragged && dragged.fromPack !== pack) {
        event.preventDefault();
        pane.classList.add('drop-ready');
      }
    });
    pane.addEventListener('dragleave', (event) => {
      if (!pane.contains(event.relatedTarget)) pane.classList.remove('drop-ready');
    });
    pane.addEventListener('drop', (event) => {
      if (!dragged || dragged.fromPack === pack) return;
      event.preventDefault();
      transfer(dragged.key, pack ? 'take' : 'store');
      dragged = null;
      pane.classList.remove('drop-ready');
    });
  }
  bag.addEventListener('dragend', () => {
    dragged = null;
    bag.querySelectorAll('.drop-ready').forEach((p) => p.classList.remove('drop-ready'));
  });
  return opened;
}

function installMapControls(view) {
  const scopeButtons = [...atlas.querySelectorAll('[data-map-scope]')];
  let nearbyOnly = false;
  let pinPoint;
  let previousNotes;
  const pinInput = byId('pin-label');
  function selectPoint(point) {
    pinPoint = { x: Math.floor(point.x) + 0.5, y: Math.floor(point.y) + 0.5 };
    setText(byId('pin-location'), '· ' + Math.floor(point.x) + ', ' + Math.floor(point.y));
  }
  function drawNotes() {
    view.atlas.render(game, nearbyOnly);
    const canMark = game.phase === 'playing' && (!coop?.active || coop.ready);
    byId('pin-form').querySelector('button').disabled = !canMark;
    const notes = [...game.pins, ...game.caches];
    const signature = JSON.stringify([canMark, notes]);
    if (previousNotes === signature) return;
    previousNotes = signature;
    byId('atlas-notes').replaceChildren(
      ...notes.map((note) => {
        const li = document.createElement('li');
        li.textContent =
          (note.label ?? note.name) +
          ' · ' +
          Math.floor(note.x) +
          ', ' +
          Math.floor(note.y) +
          ' · ' +
          note.author +
          ' · день ' +
          (Math.floor(note.minute / 1440) + 1) +
          ', ' +
          clockText(note.minute);
        if (note.kind !== 'cache') {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.disabled = !canMark;
          remove.className = 'secondary';
          remove.textContent = 'Стереть';
          remove.setAttribute('aria-label', 'Стереть метку ' + note.label);
          remove.onclick = () => {
            markMap(game, note, '');
            accounts.changed();
            drawNotes();
          };
          li.append(remove);
        }
        return li;
      }),
    );
  }
  atlas.addEventListener('world-updated', drawNotes);
  byId('pin-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!pinInput.value.trim() || (coop?.active && !coop.ready)) return;
    markMap(game, pinPoint, pinInput.value, accounts.account?.login);
    pinInput.value = '';
    accounts.changed();
    drawNotes();
  });

  function openAtlas() {
    if (dialog.open || atlas.open || bag.open) return;
    closeMapMenu();
    clearInput();
    atlas.showModal();
    selectPoint(game.player);
    drawNotes();
    byId('close-atlas').focus();
  }

  for (const button of scopeButtons) {
    button.addEventListener('click', () => {
      closeMapMenu();
      nearbyOnly = button.dataset.mapScope === 'nearby';
      for (const option of scopeButtons)
        option.setAttribute('aria-pressed', String(option === button));
      view.atlas.render(game, nearbyOnly);
    });
  }
  byId('open-atlas').addEventListener('click', openAtlas);
  byId('close-atlas').addEventListener('click', () => atlas.close());
  atlas.addEventListener('close', () => closeMapMenu());
  atlasCanvas.addEventListener('click', (event) => {
    if (event.pointerType !== 'touch' && event.pointerType !== 'pen') return;
    if (mapSelection) {
      closeMapMenu(true);
      return;
    }
    const position = view.atlas.worldAt(event.clientX, event.clientY);
    showMapMenu(atlasCanvas, event.clientX, event.clientY, position, null);
  });

  scene.addEventListener('click', (event) => {
    if (event.button !== 0 || event.ctrlKey || dialog.open || atlas.open) return;
    if (mapSelection) {
      closeMapMenu(true);
      return;
    }
    const position = view.worldAt(event.clientX, event.clientY);
    if (game.vehicle) {
      showMapMenu(scene, event.clientX, event.clientY, position, game.vehicle);
      return;
    }
    scene.focus({ preventScroll: true });
    if (game.movingFurniture) {
      const target = view.objectAt(game, position);
      pressAction((state) => placeFurniture(state, position, target));
      return;
    }
    const look = view.lookHeading(game.player, { x: event.clientX, y: event.clientY });
    pressAction((state) => swing(state, look));
  });

  scene.addEventListener('pointerleave', () => {
    mousePosition = null;
    scene.classList.remove('object-under-pointer');
  });
  scene.addEventListener('pointermove', (event) => {
    mousePosition = event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null;
    const position = view.worldAt(event.clientX, event.clientY);
    scene.classList.toggle('object-under-pointer', Boolean(view.objectAt(game, position)));
  });

  for (const origin of [scene, atlasCanvas]) {
    const overAtlas = origin === atlasCanvas;
    const projection = overAtlas ? view.atlas : view;
    origin.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      const position = projection.worldAt(event.clientX, event.clientY);
      const target = overAtlas ? null : view.objectAt(game, position);
      showMapMenu(origin, event.clientX, event.clientY, position, target);
    });
    origin.addEventListener('keydown', (event) => {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
      event.preventDefault();
      const { left, top, width, height } = origin.getBoundingClientRect();
      showMapMenu(
        origin,
        left + width / 2,
        top + height / 2,
        game.player,
        overAtlas ? null : nearby(game),
      );
    });
  }

  mapMenu.addEventListener('click', (event) => {
    const action = event.target.closest('[data-map-action]')?.dataset.mapAction;
    if (!action || !mapSelection) return;
    const { target, position, key } = mapSelection;
    if (action === 'mark-location') {
      closeMapMenu();
      selectPoint(position);
      pinInput.focus();
      return;
    }
    if (key && action === 'item-bind') {
      const rect = mapMenu.getBoundingClientRect();
      const choices = game.player.hotbar.map((bound, i) => ({
        id: 'bind-' + (i + 1),
        label: i + 1 + ' · ' + (bound ? items[bound].label : 'Свободно'),
      }));
      if (game.player.hotbar.includes(key))
        choices.push({ id: 'bind-0', label: 'Снять назначение' });
      setMenuCommands(choices);
      placeMenu(bag.open ? bag : document.body, rect.left, rect.top);
      return;
    }
    if (key) {
      closeMapMenu(true);
      runItemAction(key, action);
      return;
    }
    closeMapMenu();
    if (atlas.open) atlas.close();
    scene.focus({ preventScroll: true });
    if (action === 'place-furniture')
      pressAction((state) => placeFurniture(state, position, target));
    else if (action === 'cancel-furniture') {
      if (game.sendCommand) game.sendCommand({ name: 'cancel' });
      game.movingFurniture = null;
      syncHud();
    } else if (
      [
        'collect-river',
        'collect-rain',
        'collect-snow',
        'cache-build',
        'fire-build',
        'bedroll-lay',
      ].includes(action)
    ) {
      const spot = { ...position, kind: action === 'collect-river' ? 'river' : 'ground' };
      pressAction((state) => travel(state, spot, { action, target: spot }));
    } else if (action === 'hit') pressAction(swing);
    else if (action === 'inspect-ground') {
      report(
        game,
        [
          itemDescription(target.key),
          foodLabel(target.key, target.expires ?? startMinute + shelfLife(target.key)),
        ]
          .filter(Boolean)
          .join(' '),
      );
      syncHud();
    } else if (action === 'interact' || action === 'pick-up')
      pressAction((state) => travel(state, target, { target }));
    else if (target && action !== 'walk' && action !== 'run') {
      pressAction((state) => travel(state, target, { target, action }));
    } else pressAction((state) => travel(state, position, { sprint: action === 'run' }));
  });

  mapMenu.addEventListener('keydown', (event) => {
    const { key } = event;
    if (key === 'Escape' || key === 'Tab') {
      event.preventDefault();
      closeMapMenu(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const active = availableMenuButtons();
    const current = active.indexOf(document.activeElement);
    const next =
      key === 'Home'
        ? 0
        : key === 'End'
          ? active.length - 1
          : (current + (key === 'ArrowDown' ? 1 : -1) + active.length) % active.length;
    active[next]?.focus();
  });

  document.addEventListener('pointerdown', (event) => {
    if (
      !mapSelection ||
      event.button !== 0 ||
      mapMenu.contains(event.target) ||
      event.target === scene
    )
      return;
    closeMapMenu();
  });
  window.addEventListener('resize', () => closeMapMenu(true));
  return openAtlas;
}

function setup(view) {
  const toggleFullscreen = installFullscreen(byId('fullscreen'), scene, (message) => {
    report(game, message);
    syncHud();
  });
  const openAtlas = installMapControls(view);
  const openBag = installBagControls();
  function switchGame(next = newShift()) {
    closeMapMenu();
    clearInput();
    for (const modal of [dialog, atlas, bag, healthCard]) {
      if (modal.open) modal.close();
    }
    setTravelMode('walk');
    game = next;
    seenSearch = game.searchSerial;
    openContainer = null;
    lastFrame = 0;
    lastHud = 0;
    painted = false;
    syncHud();
  }
  accounts = installAccounts({
    getGame: () => coop?.solo ?? game,
    formatTime: elapsedText,
    pause() {
      closeMapMenu();
      clearInput();
    },
    leaveGame: () => {
      coop?.reset();
      switchGame();
    },
    loadGame(saved) {
      coop?.reset();
      switchGame(saved ?? undefined);
      if (game.phase === 'lost') showPanel('lost');
      else if (saved && game.phase === 'playing') showPanel('resume');
      else startButton.focus();
    },
  });
  function roomCanPlay() {
    return (
      accounts.active &&
      !dialog.open &&
      !atlas.open &&
      (!bag.open || (coop?.active && openContainer)) &&
      !healthCard.open &&
      !byId('coop-dialog').open &&
      !mapSelection &&
      !document.hidden &&
      game.phase === 'playing'
    );
  }
  coop = installCoop({
    account: () => accounts.account,
    getGame: () => game,
    saveSolo: accounts.save,
    canPlay: roomCanPlay,
    movement,
    replace(next) {
      const lost = next.phase === 'lost' && game.phase !== 'lost';
      game = next;
      painted = false;
      syncHud();
      if (bag.open) {
        if (openContainer?.kind === 'cache')
          openContainer = game.caches.find(
            (c) => c.x === openContainer.x && c.y === openContainer.y,
          );
        if (openContainer?.kind === 'corpse') openContainer = game.searchTarget;
        renderBag();
      }
      if (atlas.open) atlas.dispatchEvent(new Event('world-updated'));
      if (healthCard.open) showHealth.render();
      if (lost) {
        if (bag.open) bag.close();
        if (healthCard.open) healthCard.close();
        showPanel('lost');
      }
    },
  });
  const showHealth = createHealthCard(
    healthCard,
    () => game,
    () => {
      accounts.changed();
      painted = false;
      syncHud();
    },
  );
  function openHealth() {
    if (dialog.open || atlas.open || bag.open || healthCard.open) return;
    closeMapMenu(true);
    clearInput();
    showHealth.open();
  }
  healthButton.addEventListener('click', openHealth);
  byId('infection-alert').addEventListener('click', openHealth);
  document.addEventListener('pointerup', audio.unlock);
  document.addEventListener('keydown', audio.unlock);
  for (const slider of document.querySelectorAll('[data-audio-level]')) {
    const key = slider.dataset.audioLevel;
    slider.value = audio.levels[key];
    slider.addEventListener('input', () => audio.setLevel(key, slider.valueAsNumber));
  }
  window.addEventListener('pagehide', audio.stop);
  startButton.addEventListener('click', start);
  byId('help').addEventListener('click', () => showPanel('help'));
  byId('pause').addEventListener('click', () => showPanel('pause'));
  overlayAction.addEventListener('click', async () => {
    if (panel !== 'lost') {
      dialog.close();
      return;
    }
    if (coop.active) {
      await coop.leave();
      if (dialog.open && !coop.active) dialog.close();
      return;
    }
    const finished = game;
    overlayAction.disabled = true;
    resultStatus.hidden = false;
    setText(resultStatus, 'Сохраняем результат…');
    const saved = await accounts.save();
    if (game !== finished || !dialog.open) return;
    overlayAction.disabled = false;
    if (saved && accounts.active) restart();
    else if (accounts.active) {
      setText(resultStatus, 'Не удалось сохранить результат. Попробуйте ещё раз.');
      overlayAction.focus();
    } else resultStatus.hidden = true;
  });
  byId('restart').addEventListener('click', restart);
  dialog.addEventListener('cancel', (event) => {
    if (panel === 'lost') event.preventDefault();
  });
  function contextAction(event) {
    const target = nearby(game);
    if (game.sleep) {
      scene.focus({ preventScroll: true });
      pressAction(quickInteract);
    } else if (
      isOpening(target) ||
      isFurniture(target) ||
      target?.kind === 'car' ||
      target?.kind === 'tree' ||
      target?.kind === 'campfire' ||
      target?.kind === 'bedroll'
    ) {
      const { left, top } = event.currentTarget.getBoundingClientRect();
      showMapMenu(scene, left, top, target, target);
    } else {
      scene.focus({ preventScroll: true });
      pressAction(interact);
    }
  }

  context.addEventListener('click', contextAction);
  byId('touch-search').addEventListener('click', contextAction);
  byId('touch-hit').addEventListener('click', () => pressAction(swing));
  touchSprint.addEventListener('click', () => {
    start();
    setTravelMode(travelMode === 'run' ? 'walk' : 'run');
  });
  function activateSlot(slot) {
    const key = slot.dataset.item;
    if (!key || slot.hidden || slot.disabled) return;
    if (itemAction(game, key)) {
      scene.focus({ preventScroll: true });
      pressAction((state) => useItem(state, key));
    } else {
      const rect = slot.getBoundingClientRect();
      showItemMenu(slot, key, rect.left, rect.top);
    }
  }
  for (const slot of slots) slot.addEventListener('click', () => activateSlot(slot));
  for (const button of directionButtons) {
    const direction = button.dataset.direction;
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      game.order = null;
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      start();
      pointers.set(event.pointerId, direction);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, (event) => pointers.delete(event.pointerId));
    }
    button.addEventListener('click', (event) => {
      if (event.detail !== 0 || dialog.open) return;
      start();
      const [x, y] = directions[direction];
      if (game.sendCommand) game.sendCommand({ name: 'step', x, y });
      else if (coop.active) coop.advance(0.07, { x, y });
      else tick(game, 0.07, { x, y, sprint: false });
      accounts.changed();
    });
  }
  function touchMode() {
    touchControls.hidden = !touch.matches;
    clearInput();
  }
  touch.addEventListener('change', touchMode);
  touchMode();

  document.addEventListener('keydown', (event) => {
    const { code } = event;
    if (pendingModifier !== code) pendingModifier = null;
    if (
      event.isComposing ||
      event.target.isContentEditable ||
      event.target.closest?.('input, textarea, select')
    )
      return;
    if (accounts.active && event.target === scene && !mapSelection && browserShortcut(event)) {
      event.preventDefault();
      return;
    }
    const control = code === 'ControlLeft' || code === 'ControlRight';
    const shift = code === 'ShiftLeft' || code === 'ShiftRight';
    const direction = keyboard[code];
    if (
      !accounts.active ||
      byId('coop-dialog').open ||
      dialog.open ||
      mapSelection ||
      event.defaultPrevented ||
      event.altKey ||
      event.metaKey ||
      (event.ctrlKey && !control && !shift)
    )
      return;
    if (code === 'KeyH' && !event.repeat) {
      if (healthCard.open) healthCard.close();
      else openHealth();
      return;
    }
    if (healthCard.open) return;
    if (code === 'KeyI' && !event.repeat) {
      if (bag.open) bag.close();
      else openBag();
      return;
    }
    if (bag.open) return;
    if (code === 'KeyM' && !event.repeat) {
      if (atlas.open) atlas.close();
      else openAtlas();
      return;
    }
    if (atlas.open) return;
    if (code === 'F8' && !event.shiftKey) {
      event.preventDefault();
      if (!event.repeat) void toggleFullscreen();
      return;
    }
    if ((code === 'KeyC' || code === 'KeyR') && !event.shiftKey) {
      event.preventDefault();
      const mode = code === 'KeyC' ? 'sneak' : 'run';
      if (!event.repeat) setTravelMode(travelMode === mode ? 'walk' : mode);
      return;
    }
    if (control || shift) {
      if (!event.repeat && !(control && event.shiftKey) && !(shift && event.ctrlKey))
        pendingModifier = code;
      return;
    }
    if (direction) {
      event.preventDefault();
      start();
      keys.add(code);
      game.order = null;
    } else if (event.key === 'Escape' && !event.repeat && !document.fullscreenElement) {
      event.preventDefault();
      if (game.movingFurniture) {
        if (game.sendCommand) game.sendCommand({ name: 'cancel' });
        game.movingFurniture = null;
        syncHud();
      } else showPanel('pause');
    } else if (!event.repeat && (quickKeys[code] || slotNumber(code) || code === 'Space')) {
      if (code === 'Space' && event.target.closest('button')) return;
      event.preventDefault();
      if (code === 'Space') pressAction(swing);
      else if (quickKeys[code]) pressAction((state) => quickInteract(state, quickKeys[code]));
      else activateSlot(slots[slotNumber(code) - 1]);
    }
  });
  document.addEventListener('keyup', (event) => {
    keys.delete(event.code);
    if (pendingModifier === event.code) {
      const mode = event.code.startsWith('Control') ? 'sneak' : 'run';
      setTravelMode(travelMode === mode ? 'walk' : mode);
      pendingModifier = null;
    }
  });
  window.addEventListener('blur', clearInput);
  document.addEventListener('visibilitychange', () => {
    clearInput();
    lastFrame = 0;
    if (document.hidden) audio.stop();
  });
  new ResizeObserver(() => {
    view.resize();
    painted = false;
  }).observe(scene);

  function frame(now) {
    const delta = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
    lastFrame = now;
    const playing = roomCanPlay() && coop.ready;
    if (playing) {
      if (coop.active) coop.advance(delta, movement());
      else {
        tick(game, delta, movement());
        accounts.changed();
      }
      painted = false;
      if (game.phase === 'lost') {
        if (bag.open) bag.close();
        syncHud();
        showPanel('lost');
        void accounts.save();
      } else if (now - lastHud > 110) {
        syncHud();
        if (bag.open && openContainer) renderBag();
        lastHud = now;
      }
    }
    if (playing && game.phase === 'playing') audio.play(game, gameMinute(game));
    else audio.stop();
    if (!painted) {
      view.render(game, delta);
      painted = true;
    }
    requestAnimationFrame(frame);
  }

  view.resize();
  syncHud();
  requestAnimationFrame(frame);
}

const view = createView(scene, byId('map'), atlasCanvas);
if (view) setup(view);
else {
  byId('fatal').hidden = false;
  startButton.disabled = true;
  byId('help').disabled = true;
  byId('pause').disabled = true;
  byId('open-atlas').disabled = true;
}
