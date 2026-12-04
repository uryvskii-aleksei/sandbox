import {
  newShift,
  craftItem,
  deathCauses,
  dropItem,
  furnitureCommands,
  gameMinute,
  huntCommand,
  interact,
  items,
  nearby,
  placeFurniture,
  quickCommand,
  quickInteract,
  report,
  startMinute,
  swing,
  tick,
  travel,
  treeCommand,
  branchCommand,
  useItem,
} from './simulation.mjs';
import { installCoop } from './coop.mjs';
import { createView } from './view.mjs';
import { daylightAt } from './daylight.mjs';
import { installAccounts } from './account-ui.mjs';
import { createGameAudio } from './audio.mjs';
import { carCommands } from './vehicles.mjs';
import { bagCapacity, bagUsed, itemAction, itemCommands, itemDescription } from './items.mjs';
import { doorCommands, isOpening } from './openings.mjs';
import { createHealthCard } from './health-card.mjs';
import { isFurniture, size } from './world.mjs';
import { windowCommands } from './windows.mjs';
import { fireCommands, groundCommands, rainAt } from './camp.mjs';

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
const slots = [...document.querySelectorAll('[data-item]')];
const counts = Object.fromEntries(Object.keys(items).map((key) => [key, byId(`count-${key}`)]));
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
  ArrowUp: 'up',
  KeyA: 'left',
  ArrowLeft: 'left',
  KeyS: 'down',
  ArrowDown: 'down',
  KeyD: 'right',
  ArrowRight: 'right',
};
const itemKeys = { Digit1: 'water', Digit2: 'food', Digit3: 'med' };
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
let controlHeld = false;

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
  const minute = gameMinute(game);
  setText(byId('day'), `День ${String(Math.floor(minute / 1440) + 1).padStart(2, '0')}`);
  byId('clock').dateTime = timeText(minute);
  setText(byId('clock'), timeText(minute));
  const { period } = daylightAt(minute);
  setText(
    byId('day-period'),
    [period, rainAt(minute) && 'Дождь', player.warmth < 25 && 'Холод'].filter(Boolean).join(' · '),
  );
  scene.classList.toggle('placing-furniture', Boolean(game.movingFurniture));
  for (const { key, meter, value } of meters) {
    const current = Math.round(player[key]);
    if (meter.value !== current) meter.value = current;
    setText(value, current);
  }
  for (const slot of slots) {
    const key = slot.dataset.item;
    const count = inventory[key];
    setText(counts[key], count);
    slot.classList.toggle('empty', count === 0);
    slot.disabled = !count || phase !== 'playing' || Boolean(game.sleep);
    const label = `${itemAction(game, key) || items[key].label}. В запасе ${count}`;
    if (slot.getAttribute('aria-label') !== label) slot.setAttribute('aria-label', label);
  }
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
    setText(contextLabel, target.name);
    context.setAttribute('aria-label', `Обыскать. ${target.name}`);
  }
  setText(
    byId('touch-search'),
    game.sleep
      ? 'Проснуться'
      : isOpening(target) || isFurniture(target) || ['tree', 'campfire'].includes(target?.kind)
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
}

function clearInput() {
  keys.clear();
  pointers.clear();
  controlHeld = false;
  if (game.crouching) {
    game.crouching = false;
    painted = false;
  }
  touchSprint.setAttribute('aria-pressed', 'false');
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
    crouch: controlHeld,
    sprint:
      keys.has('ShiftLeft') ||
      keys.has('ShiftRight') ||
      touchSprint.getAttribute('aria-pressed') === 'true',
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
  const propCommands = isFurniture(target)
    ? furnitureCommands(game, target)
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
      !overAtlas && !target ? groundCommands(game, position, gameMinute(game)) : commands,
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
  setMenuCommands(commands);
  placeMenu(bag.open ? bag : document.body, clientX, clientY);
}

function renderBag() {
  const { pack, coat, weapon } = game.equipment;
  setText(
    byId('bag-equipment'),
    `${items[pack].label} · ${bagUsed(game)} / ${bagCapacity(game)} мест
Надето · ${items[coat].label}
В руках · ${weapon ? items[weapon].label : 'Ничего'}`,
  );
  const nodes = [];
  for (const [key, count] of Object.entries(game.inventory)) {
    if (!count) continue;
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.bagItem = key;
    const icon = document.createElement('span');
    icon.className = `item-icon item-${key}`;
    if (items[key].slot) {
      icon.classList.add(`gear-${items[key].slot}`);
      icon.style.setProperty('--gear-color', items[key].color);
    }
    if (items[key].color && !items[key].slot) {
      icon.classList.add('gear-tool');
      icon.style.setProperty('--gear-color', items[key].color);
    }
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
    button.append(icon, label, detail);
    row.append(button);
    nodes.push(row);
  }
  if (!nodes.length) {
    const empty = document.createElement('li');
    empty.className = 'bag-empty';
    empty.textContent = 'Рюкзак пуст.';
    nodes.push(empty);
  }
  bagItems.replaceChildren(...nodes);
}

function runItemAction(key, action) {
  if (coop?.active && !coop.ready) return;
  if (!game.inventory[key]) return;
  if (action === 'item-inspect') {
    if (bag.open) setText(bagFeedback, itemDescription(key));
    else {
      report(game, itemDescription(key));
      syncHud();
    }
    return;
  }
  if (game.phase === 'ready' && bag.open) bag.close();
  start();
  if (action === 'item-use') useItem(game, key);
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
    renderBag();
    setText(bagFeedback, 'Выберите предмет, чтобы открыть меню действий.');
    bag.showModal();
    byId('close-bag').focus();
  }

  byId('open-bag').addEventListener('click', opened);
  byId('close-bag').addEventListener('click', () => bag.close());
  bag.addEventListener('close', () => closeMapMenu());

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
  return opened;
}

function installMapControls(view) {
  const scopeButtons = [...atlas.querySelectorAll('[data-map-scope]')];
  let nearbyOnly = false;

  function openAtlas() {
    if (dialog.open || atlas.open || bag.open) return;
    closeMapMenu();
    clearInput();
    atlas.showModal();
    view.atlas.render(game, nearbyOnly);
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
    const target = view.objectAt(game, position);
    if (game.vehicle) {
      showMapMenu(scene, event.clientX, event.clientY, position, game.vehicle);
      return;
    }
    scene.focus({ preventScroll: true });
    if (game.movingFurniture) {
      pressAction((state) => placeFurniture(state, position, target));
      return;
    }
    pressAction((state) => travel(state, target || position, { target, sprint: event.detail > 1 }));
  });

  scene.addEventListener('pointermove', (event) => {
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
    } else if (['collect-river', 'collect-rain', 'fire-build'].includes(action)) {
      const spot = { ...position, kind: action === 'collect-river' ? 'river' : 'ground' };
      pressAction((state) => travel(state, spot, { action, target: spot }));
    } else if (action === 'hit') pressAction(swing);
    else if (action === 'inspect-ground') {
      report(game, itemDescription(target.key));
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
  const openAtlas = installMapControls(view);
  const openBag = installBagControls();
  function switchGame(next = newShift()) {
    closeMapMenu();
    clearInput();
    for (const modal of [dialog, atlas, bag, healthCard]) {
      if (modal.open) modal.close();
    }
    game = next;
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
      !bag.open &&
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
      if (bag.open) renderBag();
      if (lost) showPanel('lost');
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
    showHealth();
  }
  healthButton.addEventListener('click', openHealth);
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
      target?.kind === 'campfire'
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
    touchSprint.setAttribute(
      'aria-pressed',
      String(touchSprint.getAttribute('aria-pressed') !== 'true'),
    );
  });
  for (const slot of slots) {
    slot.addEventListener('click', () => {
      const key = slot.dataset.item;
      scene.focus({ preventScroll: true });
      pressAction((state) => useItem(state, key));
    });
  }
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
      (event.ctrlKey && !control && !shift && !direction)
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
    controlHeld = event.ctrlKey;
    if (direction) {
      event.preventDefault();
      start();
      keys.add(code);
      game.order = null;
    } else if (shift) {
      keys.add(code);
    } else if (event.key === 'Escape' && !event.repeat) {
      event.preventDefault();
      if (game.movingFurniture) {
        if (game.sendCommand) game.sendCommand({ name: 'cancel' });
        game.movingFurniture = null;
        syncHud();
      } else showPanel('pause');
    } else if (!event.repeat && (quickKeys[code] || itemKeys[code] || code === 'Space')) {
      if (code === 'Space' && event.target.closest('button')) return;
      event.preventDefault();
      if (code === 'Space') pressAction(swing);
      else if (quickKeys[code]) pressAction((state) => quickInteract(state, quickKeys[code]));
      else pressAction((state) => useItem(state, itemKeys[code]));
    }
  });
  document.addEventListener('keyup', (event) => {
    keys.delete(event.code);
    controlHeld = event.ctrlKey && controlHeld;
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
        syncHud();
        showPanel('lost');
        void accounts.save();
      } else if (now - lastHud > 110) {
        syncHud();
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
