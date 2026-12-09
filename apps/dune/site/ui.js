import {
  houses,
  houseOrder,
  campaignHouses,
  sideName,
  campaigns,
  missionName,
  baseHouse,
  canScout,
  allied,
  missions,
  types,
  nameOf,
  objective,
  foot,
} from './data.js';
import { inBounds, cellIndex, occupies, center, near, mapSizes } from './map.js';
import {
  createGame,
  createSkirmish,
  configureMatch,
  tick,
  byId,
  available,
  canRally,
  placement,
  power,
  storage,
  saleRefund,
  restore,
  price,
  tradeGoods,
} from './game.js';
import { loadArt, Field, sprite } from './render.js';

import { controllable, unitsInBox, saveGroup } from './groups.js';
import { initProductionHelp, closeProductionHelp, productionChoice } from './production-help.js';
import { initMusic } from './music.js';
import { networkLobby } from './network-lobby.js';
import { matchSetup } from './match-setup.js';
import { CoOp } from './coop.js';
import { accountRequest, Progress } from './progress.js';
import { connectAccount } from './account-ui.js';
const $ = (id) => document.getElementById(id);
const cameraBindings = {
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
};
const cameraCodes = new Set(Object.values(cameraBindings).flat());
const heldCameraKeys = new Set();
const held = (direction) => cameraBindings[direction].some((code) => heldCameraKeys.has(code));
initProductionHelp();
const music = initMusic($('music'));
const setup = matchSetup();
let networkSetup = false;
function newSkirmish() {
  const { size, landscape, opponents, seed, seats } = setup.options();
  return configureMatch(createSkirmish(seats[0].house, opponents, seed, size, landscape), seats);
}
const progress = new Progress({
  getItem: (k) => localStorage.getItem(k),
  setItem: (k, v) => localStorage.setItem(k, v),
  removeItem: (k) => localStorage.removeItem(k),
});
let lobbyMode = 'campaign';
try {
  if (localStorage.getItem('arrakis-mode') === 'skirmish') lobbyMode = 'skirmish';
} catch {}
const waiting = networkLobby({
  setup,
  owner: () => progress.account?.id,
  createWorld: newSkirmish,
  startGame: async (ticket) => {
    if (ticket) await coop.join(ticket);
    else await coop.host(progress.account.id, newSkirmish());
  },
});
let lobbyAccount = null;
const isSkirmish = () => s?.mode === 'skirmish';
const commonBaseGame = () => isSkirmish() && s.opponents.every((h) => allied(s, s.house, h));
const currentObjective = () =>
  commonBaseGame()
    ? 'Развивайте базы и исследуйте Арракис вместе с союзниками.'
    : objective(s.level);
const battleName = () =>
  isSkirmish() ? (coop.room ? 'Сетевая игра' : 'Одиночная игра') : missionName(s.house, s.level);
const restart = () =>
  enter(
    isSkirmish()
      ? configureMatch(
          createSkirmish(
            s.house,
            s.opponents,
            s.seed,
            mapSizes.find((m) => m.width === s.width) ?? mapSizes[0],
            s.landscape,
          ),
          [s.house, ...s.opponents].map((side, i) => ({
            side,
            team: s.teams?.[side] ?? 0,
            type: i === 0 ? 'host' : s.pilots?.[side] ? 'human' : 'ai',
            difficulty:
              s.ai?.[side]?.pace < 1 ? 'hard' : s.ai?.[side]?.pace > 1 ? 'easy' : 'normal',
          })),
        )
      : createGame(s.house, s.level, s.route),
    replaying,
  );
let s = null,
  replaying = false,
  field = null,
  art = null,
  chosen = 'atreides',
  selection = [],
  readyPanel = false,
  placingType = null,
  mode = '',
  hover = null,
  drag = null,
  edgePointer = null,
  dialogType = '',
  paused = false;
let lastPanel = '',
  lastPaint = 0,
  notifyUntil = 0,
  notification = '',
  nextSave = 0,
  audio = null,
  sound = false,
  lastFx = null;
let previous = 0,
  acc = 0;
const coop = new CoOp({
  enter,
  state: () => s,
  paused: () => hostPaused() || document.hidden || s?.status !== 'playing',
  update: receiveWorld,
  status: roomStatus,
  notice,
  exit: (message) => {
    closeModal();
    lobby();
    modal(
      'room-exit',
      'СОВМЕСТНАЯ ИГРА',
      'Связь с картой завершена',
      [message],
      [['К выбору игры', closeModal]],
    );
  },
});
const guest = () => Boolean(coop.room && !coop.room.writer);
const hostPaused = () => paused && dialogType !== 'invite';
function issue(command) {
  command.seed = s.seed;
  return coop.order(command);
}
function issueUnits(units, mode, point = null, target = null) {
  return issue({
    type: 'units',
    ids: units.map((e) => e.id),
    mode,
    point,
    target: target?.id ?? 0,
  });
}
let motion = null;
function receiveWorld(game) {
  if (!s || s.seed !== game.seed || s.level !== game.level) {
    enter(game);
    return;
  }
  const previousWorld = motion ? renderWorld() : s;
  const previousObjects = new Map(previousWorld.objects.filter((e) => !e.w).map((e) => [e.id, e]));
  motion = {
    previousObjects,
    clock: previousWorld.clock,
    at: performance.now(),
    duration: Math.min(850, Math.max(150, (1000 * (game.clock - s.clock)) / s.speed)),
  };
  game.camera = s.camera;
  game.groups = s.groups;
  s = game;
  // Обработчики панели используют идентификаторы. Выделение, камера и группы принадлежат этому экрану.
  if (dialogType === 'result' && s.status === 'playing') closeModal();
  if (s.status !== 'playing' && dialogType !== 'result') result();
  paint();
}
// На экране союзника движения плавно переходят между подтверждёнными положениями.
function renderWorld() {
  if (!guest() || !motion) return s;
  const part = Math.min(1, (performance.now() - motion.at) / motion.duration);
  if (part >= 1) {
    motion = null;
    return s;
  }
  return {
    ...s,
    clock: motion.clock + (s.clock - motion.clock) * part,
    objects: s.objects.map((e) => {
      const from = motion.previousObjects.get(e.id);
      if (!from || e.w || Math.hypot(from.x - e.x, from.y - e.y) > 4) return e;
      return { ...e, x: from.x + (e.x - from.x) * part, y: from.y + (e.y - from.y) * part };
    }),
  };
}
function roomStatus() {
  const r = coop.room;
  $('roomStatus').hidden = !r;
  const status = r
    ? r.error
      ? 'Восстанавливаем связь…'
      : r.writer
        ? s?.competitive
          ? 'Сетевой матч · владелец'
          : 'Общая карта · владелец'
        : r.online
          ? s?.competitive
            ? 'Сетевой матч · своя база'
            : 'Общая карта · союзник'
          : 'Карта на паузе · ждём владельца'
    : '';
  if ($('roomStatus').textContent !== status) $('roomStatus').textContent = status;
  $('coop').hidden = !s;
  $('coop').textContent = guest() ? 'Общая карта' : 'Пригласить';

  $('account').hidden = Boolean(r);
}
function readSave() {
  try {
    if (lobbyMode === 'skirmish') return restore(progress.read('skirmish'));
    const save = restore(progress.read('campaign-' + chosen));
    if (save) return save;
    const legacy = restore(progress.read('campaign'));
    return legacy?.house === chosen ? legacy : null;
  } catch {
    return null;
  }
}
function persist(announce = false) {
  if (!s || coop.room) return false;
  try {
    const slot = isSkirmish() ? 'skirmish' : (replaying ? 'replay-' : 'campaign-') + s.house;
    progress.write(slot, JSON.stringify(s));
    if (announce)
      notice(progress.account ? 'Партия сохранена на устройстве.' : 'Партия сохранена.');
    return true;
  } catch {
    notice('Браузер не смог сохранить игру.');
    return false;
  }
}
function notice(text) {
  notification = text;
  notifyUntil = performance.now() + 4200;
  $('message').textContent = text;
}
function tone(hz = 310, duration = 0.06) {
  if (!sound || !audio) return;
  const o = audio.createOscillator(),
    g = audio.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(hz, audio.currentTime);
  o.frequency.exponentialRampToValueAtTime(hz * 0.58, audio.currentTime + duration);
  g.gain.setValueAtTime(0.06, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0002, audio.currentTime + duration);
  o.connect(g).connect(audio.destination);
  o.start();
  o.stop(audio.currentTime + duration);
}
$('audio').onclick = async () => {
  try {
    if (!audio) audio = new AudioContext();
    await audio.resume();
    sound = !sound;
    $('audio').setAttribute('aria-pressed', String(sound));
    $('audioLabel').textContent = sound ? 'Звук вкл.' : 'Звук выкл.';
    tone();
  } catch {
    $('audioLabel').textContent = 'Звук недоступен';
  }
};
function button(text, cls, action) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = cls;
  b.onclick = action;
  return b;
}
function rivalNames() {
  const foes = s.opponents.filter((h) => !allied(s, s.house, h));
  return foes.length > 2
    ? foes.length + ' · ' + s.width + ' × ' + s.height
    : foes.map(sideName).join(' и ');
}
function emblem(el, info) {
  el.classList.toggle('extra-emblem', info.emblem >= 3);
  el.style.backgroundPosition = (info.emblem % 3) * 50 + '% center';
}
function setHouse(h) {
  chosen = h;
  for (const el of $('houses').children) {
    el.hidden = lobbyMode === 'campaign' && !campaignHouses.includes(el.dataset.house);
    el.setAttribute('aria-pressed', String(el.dataset.house === h));
    el.querySelector('.desc').textContent =
      lobbyMode === 'campaign' ? campaigns[el.dataset.house].name : houses[el.dataset.house].desc;
  }
  if (lobbyMode === 'skirmish') setup.selectHouse(h);
  refreshResume();
  $('campaignInfo').textContent =
    'Дом ' +
    houses[h].gen +
    (lobbyMode === 'campaign'
      ? ' · 9 операций'
      : networkSetup
        ? ' · сетевая схватка'
        : ' · одиночная схватка');
}
for (const h of houseOrder) {
  const info = houses[h],
    b = button('', 'house', () => {
      setHouse(h);
      tone();
    });
  b.dataset.house = h;
  b.style.setProperty('--tint', info.color);
  b.innerHTML =
    '<span class="emblem" aria-hidden="true"></span><span><span class="origin">' +
    info.origin +
    '</span><strong>' +
    info.name +
    '</strong><span class="desc">' +
    info.desc +
    '</span></span>';
  emblem(b.firstChild, info);
  $('houses').append(b);
}
function refreshResume() {
  const saved = readSave();
  $('resume').hidden = networkSetup || !saved;
  if (lobbyMode === 'campaign') {
    const completed = saved ? saved.level - 1 + Number(saved.status === 'won') : 0;
    $('campaignTitle').textContent = campaigns[chosen].name;
    $('campaignBrief').textContent = campaigns[chosen].brief;
    $('campaignOps').replaceChildren(
      ...missions.map((_, i) => {
        const li = document.createElement('li');
        const level = i + 1;
        const replay = level <= completed;
        const locked = level > completed + 1;
        const choice = button(missionName(chosen, level), 'mission-choice', () => {
          const checkpoint = replay ? restore(progress.read('replay-' + chosen)) : saved;
          const resume = checkpoint?.level === level && checkpoint.status === 'playing';
          enter(
            resume
              ? checkpoint
              : createGame(chosen, level, checkpoint?.level === level ? checkpoint.route : 0),
            replay,
          );
        });
        const state = document.createElement('small');
        state.textContent = locked
          ? 'Закрыта'
          : replay
            ? 'Пройдена'
            : saved?.level === level && saved.status === 'playing'
              ? 'Продолжить'
              : 'Доступна';
        choice.disabled = locked || !field;
        if (!replay && !locked) choice.setAttribute('aria-current', 'step');
        choice.append(state);
        li.append(choice);
        return li;
      }),
    );
  }
}
function chooseMode(value) {
  networkSetup = value === 'network';
  setup.network(networkSetup);
  if (!networkSetup) waiting.stop();
  lobbyMode = networkSetup ? 'skirmish' : value;
  try {
    localStorage.setItem('arrakis-mode', lobbyMode);
  } catch {}
  for (const b of document.querySelectorAll('[data-mode]'))
    b.setAttribute('aria-pressed', String(b.dataset.mode === value));
  const solo = lobbyMode === 'skirmish';
  $('networkGame').setAttribute('aria-pressed', String(networkSetup));
  $('matchSetup').hidden = !solo;
  $('campaignList').hidden = solo;
  $('catalogTitle').textContent = solo ? 'Выберите Великий дом' : 'Кампании домов';
  $('modeLabel').textContent = networkSetup ? 'СОВМЕСТНАЯ ИГРА' : solo ? 'СХВАТКА' : 'КАМПАНИЯ';
  $('start').textContent = networkSetup
    ? 'Открыть сетевую игру →'
    : solo
      ? 'Начать схватку →'
      : 'Начать кампанию →';
  $('resume').textContent = solo ? 'Продолжить схватку ↗' : 'Продолжить кампанию ↗';
  setHouse(!solo && !campaignHouses.includes(chosen) ? campaignHouses[0] : chosen);
  refreshResume();
}
for (const b of document.querySelectorAll('[data-mode]'))
  b.onclick = () => chooseMode(b.dataset.mode);
chooseMode(lobbyMode);
function lobby() {
  heldCameraKeys.clear();
  music.reset();
  if (s && lobbyMode === 'skirmish') setup.newSeed();
  closeProductionHelp();
  document.title = 'Dune';
  s = null;
  roomStatus();
  paused = false;
  document.body.classList.remove('in-battle');
  $('battleHead').hidden = true;
  $('lobby').hidden = false;
  $('battle').hidden = true;
  $('resume').hidden = networkSetup || !readSave();
  window.scrollTo(0, 0);
}
function closeModal() {
  $('dialog').dataset.locked = '';
  if ($('dialog').open) $('dialog').close();
  dialogType = '';
  paused = false;
  previous = 0;
}
function modal(type, tag, title, paragraphs, actions) {
  heldCameraKeys.clear();
  edgePointer = null;
  closeModal();
  paused = true;
  dialogType = type;
  const body = $('dialogBody');
  body.replaceChildren();
  const k = document.createElement('div');
  k.className = 'kicker';
  k.textContent = tag;
  const h = document.createElement('h2');
  h.textContent = title;
  body.append(k, h);
  for (const text of paragraphs) {
    const p = document.createElement('p');
    p.textContent = text;
    body.append(p);
  }
  const row = document.createElement('div');
  row.className = 'actions';
  for (const [label, fn] of actions)
    row.append(button(label, row.children.length ? 'outline' : 'gold', fn));
  body.append(row);
  $('dialog').showModal();
}
$('dialog').addEventListener('cancel', (ev) => {
  ev.preventDefault();
  if (dialogType !== 'result' && !$('dialog').dataset.locked) closeModal();
});
function showHelp() {
  modal(
    'help',
    'СПРАВОЧНИК',
    'Управление',
    [
      'Выберите объект на карте. В командной панели справа закажите постройку или отдайте приказ. После завершения строительства нажмите на свободную скалу рядом с базой.',
      'Левая кнопка выбирает юнит или здание. Правой кнопкой укажите место для движения, противника для атаки или поле пряности для харвестера.',
      'Правый щелчок по своему харвестеру назначает выбранные боевые юниты охраной. Новый приказ снимает сопровождение.',
      'Зажмите левую кнопку и обведите отряд рамкой. Ctrl + цифра запоминает отряд, цифра выбирает его. Если браузер перехватывает Ctrl, используйте Shift + цифру. Для прокрутки задержите мышь у свободного края карты. В углу карта движется по диагонали. При выделении рамкой камера остаётся на месте. Также можно перетаскивать карту правой или средней кнопкой, пальцем или нажать на миникарту. Колесо меняет масштаб. WASD или стрелки перемещают карту. Shift + стрелки двигают прицел по клеткам, Enter выбирает клетку. Tab переходит между кнопками.',
      'Выберите казармы или фабрику и нажмите правой кнопкой на карте, чтобы назначить точку сбора. На сенсорном экране удерживайте клетку, с клавиатуры нажмите Shift + Enter. Чтобы снять флаг, укажите само здание.',
      'Пробел или Esc — пауза. Home — к базе. M — движение, F — атака, H — добыча, R — возврат харвестера. F1 вызывает ментата.',
    ],
    [['Понятно', closeModal]],
  );
}
$('help').onclick = showHelp;
function enter(game, replay = false) {
  heldCameraKeys.clear();
  music.reset();
  motion = null;
  readyPanel = false;
  placingType = null;
  closeModal();
  s = game;
  replaying = replay;
  chosen = baseHouse(s.house);
  chooseMode(s.mode || 'campaign');
  field.reset();
  field.zoom = 1;
  selection = [
    (
      s.objects.find((e) => e.house === s.house && e.kind === 'yard') ||
      s.objects.find((e) => e.house === s.house)
    )?.id,
  ].filter(Boolean);
  mode = '';
  hover = null;
  lastPanel = '';
  drag = null;
  edgePointer = null;
  notifyUntil = 0;
  nextSave = s.clock + 8;
  previous = 0;
  acc = 0;
  lastFx = null;
  document.body.classList.add('in-battle');
  $('battleHead').hidden = false;
  $('lobby').hidden = true;
  $('battle').hidden = false;
  roomStatus();
  document.documentElement.style.setProperty('--house', houses[baseHouse(s.house)].color);
  emblem($('crest'), houses[baseHouse(s.house)]);
  $('houseName').textContent =
    'ДОМ ' +
    houses[baseHouse(s.house)].gen +
    (isSkirmish() ? ' / СХВАТКА' : ' / ОПЕРАЦИЯ ' + String(s.level).padStart(2, '0'));
  $('missionName').textContent = battleName();
  $('objective').textContent = currentObjective();
  $('sector').textContent = isSkirmish()
    ? commonBaseGame()
      ? 'Союзники · ' + s.opponents.map(sideName).join(', ')
      : 'Противники · ' + rivalNames()
    : missions[s.level - 1][1];
  document.title = battleName() + ' · Dune';
  window.scrollTo(0, 0);
  paint();
  persist();
  if (s.status !== 'playing') result();
}
async function roomAction(fn) {
  const dialog = $('dialog');
  if (dialog.dataset.locked) return;
  dialog.dataset.locked = 'true';
  const buttons = [...dialog.querySelectorAll('button')];
  buttons.forEach((b) => (b.disabled = true));
  try {
    await fn();
  } catch (e) {
    let msg = $('roomError');
    if (!msg) {
      msg = document.createElement('p');
      msg.id = 'roomError';
      msg.setAttribute('role', 'alert');
      $('dialogBody').append(msg);
    }
    msg.textContent = e.message;
  } finally {
    dialog.dataset.locked = '';
    buttons.forEach((b) => (b.disabled = false));
  }
}
function invitePanel() {
  const r = coop.room;
  if (!r?.writer) return;
  const url = new URL(location.href);
  url.hash = 'join=' + r.invite;
  modal(
    'invite',
    'СОВМЕСТНАЯ ИГРА',
    'Пригласить на карту',
    [
      'Отправьте ссылку союзнику. Вы управляете одним домом, общей базой и войсками. Вход по ссылке доступен гостям.',
    ],
    [
      [
        'Скопировать ссылку',
        async () => {
          try {
            await navigator.clipboard.writeText(url.href);
            $('copyStatus').textContent = 'Ссылка скопирована.';
          } catch {
            $('inviteLink').select();
            $('copyStatus').textContent = 'Скопируйте выделенную ссылку.';
          }
        },
      ],
      ['К карте', closeModal],
      [
        'Закрыть общую карту',
        () => {
          modal(
            'end',
            'СОВМЕСТНАЯ ИГРА',
            'Закрыть общую карту?',
            ['Сохранение общей карты будет удалено. Ссылка перестанет действовать.'],
            [
              [
                'Закрыть карту',
                () =>
                  roomAction(async () => {
                    if (await coop.leave(true)) {
                      closeModal();
                      lobby();
                    }
                  }),
              ],
              ['Назад', invitePanel],
            ],
          );
        },
      ],
    ],
  );
  const link = document.createElement('input');
  link.id = 'inviteLink';
  link.readOnly = true;
  link.value = url.href;
  link.setAttribute('aria-label', 'Ссылка для приглашения');
  const status = document.createElement('p');
  status.id = 'copyStatus';
  status.setAttribute('role', 'status');
  const row = $('dialogBody').querySelector('.actions');
  row.before(link, status);
}
function checkInvite() {
  const invite = new URLSearchParams(location.hash.slice(1)).get('join');
  if (invite === null || !field || coop.room) return;
  modal(
    'join',
    'ПРИГЛАШЕНИЕ',
    'Присоединиться к общей карте?',
    [
      'Вы будете командовать одной базой вместе с владельцем. Ваши личные сохранения останутся в меню выбора игры.',
    ],
    [
      [
        'Присоединиться',
        () =>
          roomAction(async () => {
            persist();
            await coop.join(invite);
          }),
      ],
      [
        'Назад',
        () => {
          history.replaceState(null, '', location.pathname + location.search);
          closeModal();
        },
      ],
    ],
  );
}
window.addEventListener('hashchange', checkInvite);
async function openNetworkGame() {
  if (coop.room?.writer && s?.competitive)
    return modal(
      'competitive',
      'СЕТЕВОЙ МАТЧ',
      'Управление матчем',
      ['Каждый участник играет со своей базы.'],
      [
        ['Продолжить', closeModal],
        [
          'Закрыть матч',
          () =>
            roomAction(async () => {
              if (await coop.leave(true)) {
                closeModal();
                lobby();
              }
            }),
        ],
      ],
    );
  if (coop.room?.writer) return invitePanel();
  if (guest()) return menu();
  if (!progress.account) {
    modal(
      'coop',
      'СОВМЕСТНАЯ ИГРА',
      'Пригласить союзника',
      ['Войдите, чтобы открыть общую карту и получить ссылку. По приглашению можно играть гостем.'],
      [
        ['Войти', () => $('account').click()],
        ['Назад', closeModal],
      ],
    );
    return;
  }
  const owner = progress.account.id;
  modal(
    'coop',
    'СОВМЕСТНАЯ ИГРА',
    'Общая карта',
    ['Открываем список карт…'],
    [['Назад', closeModal]],
  );
  try {
    const { exists } = await accountRequest('roomInfo', { owner });
    if (dialogType !== 'coop') return;
    modal(
      'coop',
      'СОВМЕСТНАЯ ИГРА',
      exists ? 'Продолжить общую карту?' : 'Пригласить союзника',
      [
        exists
          ? 'Вы вернётесь на сохранённую общую карту. Управление владельца перейдёт в эту вкладку.'
          : s
            ? 'Совместная игра начнётся с копии текущей партии.'
            : 'Начните общую схватку с выбранными размером, типом карты и соперниками.',
      ],
      [
        [
          exists ? 'Продолжить общую карту' : 'Создать общую карту',
          () =>
            roomAction(async () => {
              persist();
              const game = s ?? (lobbyMode === 'skirmish' ? newSkirmish() : createGame(chosen));
              await coop.host(owner, game);
              invitePanel();
            }),
        ],
        ['Назад', closeModal],
      ],
    );
  } catch (e) {
    if (dialogType === 'coop')
      modal(
        'coop',
        'СОВМЕСТНАЯ ИГРА',
        'Не удалось открыть карту',
        [e.message],
        [['Назад', closeModal]],
      );
  }
}
$('networkGame').onclick = () => {
  chooseMode('network');
  waiting.watch(new URLSearchParams(location.hash.slice(1)).get('seat'));
};
$('coop').onclick = openNetworkGame;
function start() {
  enter(lobbyMode === 'skirmish' ? newSkirmish() : createGame(chosen));
  tone(460, 0.15);
}
$('start').onclick = () => {
  if (lobbyMode === 'skirmish') {
    const { seats } = setup.options();
    if (networkSetup && progress.account && seats.some((p) => p.type === 'human'))
      return waiting.create();
  }
  if (networkSetup) return openNetworkGame();
  if (readSave())
    modal(
      'new',
      lobbyMode === 'campaign' ? 'НОВАЯ КАМПАНИЯ' : 'ОДИНОЧНАЯ ИГРА',
      'Начать заново?',
      [
        lobbyMode === 'campaign'
          ? 'Новая кампания заменит сохранение выбранного дома.'
          : 'Новая схватка заменит сохранённую одиночную игру.',
      ],
      [
        ['Начать заново', start],
        ['Назад', closeModal],
      ],
    );
  else start();
};
$('resume').onclick = () => {
  const v = readSave();
  if (v) enter(v);
  else lobby();
};
async function toLobby() {
  if (coop.room) {
    if (!(await coop.leave())) return;
    history.replaceState(null, '', location.pathname + location.search);
  } else persist();
  closeModal();
  lobby();
}
function menu() {
  if (!s || s.status !== 'playing') return;
  const gameActions = [['Ментат', mentat]];
  if (!guest())
    gameActions.push([
      'Скорость ×' + s.speed,
      (event) => {
        s.speed = s.speed === 1 ? 2 : s.speed === 2 ? 4 : 1;
        event.currentTarget.textContent = 'Скорость ×' + s.speed;
      },
    ]);
  if (coop.room) {
    modal(
      'pause',
      'СОВМЕСТНАЯ ИГРА',
      guest() ? 'Общая карта' : 'Игра на паузе',
      [
        guest()
          ? 'Карта продолжает жить у владельца.'
          : 'Союзники смогут продолжить, когда вы вернётесь к карте.',
      ],
      [['Продолжить', closeModal], ...gameActions, ['Выйти к выбору игры', toLobby]],
    );
    return;
  }
  modal(
    'pause',
    'КОМАНДОВАНИЕ',
    'Игра на паузе',
    [houses[baseHouse(s.house)].name + ' · ' + battleName()],
    [
      ['Продолжить', closeModal],
      ...gameActions,
      [
        'Сохранить',
        () => {
          closeModal();
          persist(true);
        },
      ],
      ['Сохранить и выйти', toLobby],
      [
        'Начать миссию заново',
        () =>
          modal(
            'restart',
            'КОМАНДОВАНИЕ',
            'Переиграть миссию?',
            ['Текущее состояние сектора будет заменено.'],
            [
              ['Начать миссию', restart],
              ['Назад', menu],
            ],
          ),
      ],
    ],
  );
}
$('pause').onclick = menu;
function result() {
  const win = s.status === 'won';
  if (guest()) {
    modal(
      'result',
      'ОБЩАЯ КАРТА',
      win ? 'Победа дома' : 'Сектор потерян',
      ['Владелец выбирает продолжение игры.'],
      [['К выбору игры', toLobby]],
    );
    return;
  }
  persist();
  if (replaying && !coop.room) {
    modal(
      'result',
      'ПОВТОР МИССИИ',
      win ? 'Миссия выполнена' : 'Сектор потерян',
      [battleName()],
      [
        ['К списку миссий', toLobby],
        ['Повторить миссию', restart],
      ],
    );
    return;
  }
  if (s.competitive && coop.room?.writer) {
    modal(
      'result',
      'СЕТЕВОЙ МАТЧ',
      win ? 'Ваша команда победила' : 'Победила другая команда',
      [],
      [
        [
          'Завершить матч',
          () =>
            roomAction(async () => {
              if (await coop.leave(true)) {
                closeModal();
                lobby();
              }
            }),
        ],
      ],
    );
    return;
  }
  if (isSkirmish()) {
    modal(
      'result',
      'ОДИНОЧНАЯ ИГРА',
      win ? 'Победа в схватке' : 'Поражение в схватке',
      ['Противники в схватке — ' + rivalNames() + '.'],
      [
        ['К выбору игры', toLobby],
        ['Сыграть ещё раз', restart],
      ],
    );
    return;
  }
  const sectors =
    win && s.level < 9 ? [0, 1].map((route) => createGame(s.house, s.level + 1, route)) : [];
  const actions =
    win && s.level < 9
      ? [
          ['Южный плацдарм', () => enter(sectors[0])],
          ['Северный плацдарм', () => enter(sectors[1])],
        ]
      : win
        ? []
        : [['Повторить миссию', () => enter(createGame(s.house, s.level, s.route))]];
  actions.push(['К выбору дома', toLobby]);
  modal(
    'result',
    'ДОНЕСЕНИЕ МЕНТАТА',
    win ? (s.level === 9 ? 'Арракис под вашим контролем' : 'Миссия выполнена') : 'Сектор потерян',
    [
      win
        ? s.level === 9
          ? 'Дом ' + houses[baseHouse(s.house)].gen + ' победил в борьбе за планету.'
          : 'Следующая операция — «' +
            missionName(s.house, s.level + 1) +
            '». Выберите район высадки. Ромбом отмечена ваша база.'
        : 'Экспедиция утратила возможность выполнить приказ.',
      'Заработано на пряности — ' + Math.floor(s.earned) + ' кр.',
    ],
    actions,
  );
  if (sectors.length) {
    const row = $('dialogBody').querySelector('.actions');
    row.classList.add('sector-choices');
    sectors.forEach((sector, i) => {
      const map = document.createElement('canvas');
      map.width = sector.width * 4;
      map.height = sector.height * 4;
      map.setAttribute('aria-hidden', 'true');
      const g = map.getContext('2d'),
        colors = { sand: '#ae946b', rock: '#726a57', spice: '#c47d41', ridge: '#473f35' };
      sector.cells.forEach((v, k) => {
        g.fillStyle = colors[v];
        g.fillRect((k % sector.width) * 4, Math.floor(k / sector.width) * 4, 4, 4);
      });
      g.translate(sector.home.x * 4, sector.home.y * 4);
      g.rotate(Math.PI / 4);
      g.fillStyle = houses[baseHouse(s.house)].color;
      g.fillRect(-5, -5, 10, 10);
      g.strokeStyle = '#1c231e';
      g.strokeRect(-5, -5, 10, 10);
      row.children[i].prepend(map);
    });
  }
}
function mentat() {
  if (!s) return;
  const tips = [
    currentObjective(),
    'Ветроловушка открывает завод. Стройте на скале рядом с базой. Каждая бетонная плита под зданием повышает его начальную прочность. Ремонт доступен в панели здания.',
    'Завод поставляется с харвестером. Пряность выделена рыжими прожилками. Для расширения разведанной зоны отправьте трайк к краю карты.',
  ];
  if (s.level > 1)
    tips.push(
      'Запас каждого завода и хранилища вмещает 1 000 кредитов. Радар показывает вражеские сигналы при достаточном питании.',
    );
  if (s.log.length) tips.push('Последняя передача. ' + s.log[0].msg);
  modal('mentat', 'ДОМ ' + houses[baseHouse(s.house)].gen, 'Ментат', tips, [
    ['К операции', closeModal],
  ]);
}
function home() {
  const e =
    s.objects.find((o) => o.kind === 'yard' && o.house === s.house) ||
    s.objects.find((o) => o.house === s.house);
  if (e) {
    s.camera = center(e);
    select(e);
    hover = center(e);
  }
}
$('home').onclick = home;
function zoom(n) {
  field.zoom = Math.max(0.65, Math.min(1.8, field.zoom * n));
  paint();
}
$('zoomIn').onclick = () => zoom(1.18);
$('zoomOut').onclick = () => zoom(1 / 1.18);
function selectedUnit() {
  const e = byId(s, selection[0]);
  return e?.house === s.house ? e : null;
}
function selectedBlueprint() {
  const ready = selectedUnit()?.completed;
  return placingType === null ? ready?.[0] : ready?.find((j) => j.kind === placingType);
}
function placingKind() {
  return selectedBlueprint()?.kind ?? null;
}
function select(e) {
  pick(e ? [e.id] : []);
}
function pick(ids) {
  selection = ids;
  readyPanel = false;
  placingType = null;
  mode = '';
  lastPanel = '';
  tone(350);
  paint();
}
function setMode(action) {
  mode = action;
  lastPanel = '';
  notice(
    {
      move: 'Укажите клетку назначения.',
      attack: 'Укажите противника.',
      harvest: 'Укажите поле пряности.',
      palace: s.house === 'vernius' ? 'Укажите область для разведки.' : 'Укажите разведанную цель.',
    }[action],
  );
  paint();
}
function objectAt(p) {
  const x = Math.floor(p.x),
    y = Math.floor(p.y);
  if (!inBounds(s, x, y) || !s.seen[cellIndex(s, x, y)]) return null;
  return (
    s.objects.filter((e) => !e.w && near(e, p) < 0.62).sort((a, b) => near(a, p) - near(b, p))[0] ||
    s.objects.find((e) => occupies(e, x, y))
  );
}
function interact(p, context = false, selectOnly = false) {
  if (!s || paused || !inBounds(s, p.x, p.y)) return;
  const x = Math.floor(p.x),
    y = Math.floor(p.y),
    unit = selectedUnit();
  if (context && canRally(unit)) {
    const point = occupies(unit, x, y) ? null : { x, y };
    if (issue({ type: 'rally', id: unit.id, point })) {
      mode = '';
      notice(point ? 'Точка сбора назначена.' : 'Точка сбора снята.');
      persist();
      paint();
    }
    return;
  }
  const target = objectAt(p);
  if (placingKind() && !context && (!target || target.house !== s.house || target.id === unit.id)) {
    if (
      placement(s, placingKind(), x, y).ok &&
      issue({
        type: 'place',
        id: selection[0],
        serial: selectedBlueprint().serial,
        point: { x, y },
      })
    ) {
      tone(550);
      mode = '';
      persist();
      lastPanel = '';
    } else notice(placement(s, placingKind(), x, y).reason);
    paint();
    return;
  }
  if (selectOnly) {
    select(target?.house === s.house ? target : null);
    return;
  }
  if (mode === 'palace') {
    if (issue({ type: 'palace', id: selection[0], point: p })) {
      mode = '';
      lastPanel = '';
    } else
      notice(
        s.house === 'vernius'
          ? 'Разведка пока недоступна.'
          : 'Цель должна находиться в разведанной зоне.',
      );
    paint();
    return;
  }
  const units = controllable(s, selection);
  const docking =
    target?.kind === 'refinery' &&
    target.house === s.house &&
    units.some((u) => u.kind === 'harvester');
  if (
    !context &&
    !mode &&
    target?.house === s.house &&
    !docking &&
    !(target.id === unit?.id && unit.kind === 'harvester' && s.spice[cellIndex(s, x, y)] > 0)
  ) {
    select(target);
    return;
  }
  if (unit && !unit.w) {
    if (mode === 'harvest' && !s.seen[cellIndex(s, x, y)]) {
      notice('Сначала разведайте поле.');
      return;
    }
    if (issueUnits(units, mode, { x: x + 0.5, y: y + 0.5 }, target)) {
      const escort =
        !mode &&
        context &&
        target?.house === s.house &&
        target.kind === 'harvester' &&
        units.some((u) => types[u.kind].damage);
      mode = '';
      tone(225);
      notice(escort ? 'Охрана сопровождает харвестер.' : 'Приказ принят.');
      lastPanel = '';
    } else notice('Приказ недоступен для этой цели.');
  } else if (target && !context) {
    select(target.house === s.house ? target : null);
  }
  paint();
}
const canvas = $('field');
canvas.oncontextmenu = (ev) => ev.preventDefault();
canvas.onpointerdown = (ev) => {
  if (!s || paused || ev.button > 2) return;
  heldCameraKeys.clear();
  canvas.focus({ preventScroll: true });
  edgePointer = null;
  drag = {
    x: ev.clientX,
    y: ev.clientY,
    cx: s.camera.x,
    cy: s.camera.y,
    moved: false,
    id: ev.pointerId,
    button: ev.button,
    touchStart: ev.pointerType === 'touch' ? performance.now() : null,
    box: ev.button === 0 && ev.pointerType !== 'touch',
    from: field.point(ev.clientX, ev.clientY),
  };
  canvas.setPointerCapture(ev.pointerId);
};
canvas.onpointermove = (ev) => {
  if (!s || !field || paused) return;
  hover = field.point(ev.clientX, ev.clientY);
  edgePointer =
    ev.pointerType === 'mouse' && !drag && ev.buttons === 0
      ? field.edgePointer(ev.clientX, ev.clientY, edgePointer, performance.now())
      : null;
  if (edgePointer && objectAt(hover)?.house === s.house) edgePointer = null;
  if (drag && drag.id === ev.pointerId) {
    const dx = ev.clientX - drag.x,
      dy = ev.clientY - drag.y;
    if (Math.hypot(dx, dy) > 5 || drag.moved) {
      drag.moved = true;
      if (!drag.box) s.camera = { x: drag.cx - dx / field.cell, y: drag.cy - dy / field.cell };
      paint();
    }
  }
};
canvas.onpointerup = (ev) => {
  if (!drag || ev.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  const end = field.point(ev.clientX, ev.clientY);
  if (d.box && (d.moved || Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 5))
    pick(unitsInBox(s, d.from, end));
  else if (!d.moved && (d.button === 0 || d.button === 2))
    interact(
      end,
      d.button === 2 ||
        (d.touchStart !== null &&
          performance.now() - d.touchStart >= 450 &&
          (canRally(selectedUnit()) || controllable(s, selection).length > 0)),
      d.touchStart === null && d.button === 0,
    );
};
canvas.onpointercancel = () => {
  drag = null;
  edgePointer = null;
};
canvas.onlostpointercapture = (ev) => {
  if (drag?.id === ev.pointerId) drag = null;
};
canvas.onpointerleave = () => {
  edgePointer = null;
  if (!drag) hover = null;
};
window.addEventListener('blur', () => {
  heldCameraKeys.clear();
  edgePointer = null;
});
canvas.addEventListener('blur', () => heldCameraKeys.clear());
window.addEventListener('resize', () => {
  edgePointer = null;
});
canvas.addEventListener(
  'wheel',
  (ev) => {
    ev.preventDefault();
    zoom(ev.deltaY < 0 ? 1.08 : 1 / 1.08);
  },
  { passive: false },
);
$('mini').onpointerdown = (ev) => {
  const r = $('mini').getBoundingClientRect();
  s.camera = {
    x: ((ev.clientX - r.left) / r.width) * s.width,
    y: ((ev.clientY - r.top) / r.height) * s.height,
  };
  paint();
};
function panWithKeys(seconds) {
  const dx = Number(held('right')) - Number(held('left'));
  const dy = Number(held('down')) - Number(held('up'));
  if (!dx && !dy) return;
  const { x, y } = s.camera;
  field.pan(s, dx, dy, seconds);
  hover = hover
    ? { x: hover.x + (s.camera.x - x), y: hover.y + (s.camera.y - y) }
    : { ...s.camera };
}
document.addEventListener('keyup', (ev) => heldCameraKeys.delete(ev.code));
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && closeProductionHelp()) {
    ev.preventDefault();
    return;
  }
  if (ev.code === 'F1') {
    ev.preventDefault();
    if (!dialogType) {
      if (s) mentat();
      else showHelp();
    }
    return;
  }
  if (
    !s ||
    paused ||
    ev.altKey ||
    ev.metaKey ||
    ev.target.closest?.('input,textarea,select,[contenteditable="true"]')
  )
    return;
  const digit = /^(?:Digit|Numpad)([0-9])$/.exec(ev.code)?.[1];
  if (digit !== undefined) {
    ev.preventDefault();
    if (ev.repeat) return;
    if (ev.ctrlKey || ev.shiftKey) {
      saveGroup(s, digit, selection);
      notice('Группа ' + digit + ' · ' + s.groups[digit].length + ' ед.');
      persist();
    } else {
      const ids = controllable(s, s.groups[digit] || []).map((u) => u.id);
      if (ids.length) pick(ids);
      else notice('Группа ' + digit + ' пуста.');
    }
    return;
  }
  if (ev.ctrlKey) return;
  if (ev.code === 'Space' && ev.target.tagName === 'BUTTON') return;
  if (ev.code === 'Escape') {
    ev.preventDefault();
    if (mode) {
      mode = '';
      lastPanel = '';
    } else menu();
    return;
  }
  if (ev.code === 'Space') {
    ev.preventDefault();
    menu();
    return;
  }
  if (ev.code === 'Home') {
    ev.preventDefault();
    home();
    return;
  }
  if (cameraCodes.has(ev.code) && !(ev.shiftKey && ev.code.startsWith('Arrow'))) {
    ev.preventDefault();
    if (drag || ev.repeat || heldCameraKeys.has(ev.code)) return;
    canvas.focus({ preventScroll: true });
    edgePointer = null;
    const starting = heldCameraKeys.size === 0;
    heldCameraKeys.add(ev.code);
    if (starting) panWithKeys(1 / 60);
    return;
  }
  if (ev.shiftKey && ev.code.startsWith('Arrow')) {
    heldCameraKeys.clear();
    edgePointer = null;
    ev.preventDefault();
    canvas.focus({ preventScroll: true });
    const p = hover || center(selectedUnit() || s.camera),
      dx = ev.key === 'ArrowLeft' ? -1 : ev.key === 'ArrowRight' ? 1 : 0,
      dy = ev.key === 'ArrowUp' ? -1 : ev.key === 'ArrowDown' ? 1 : 0;
    hover = {
      x: Math.max(0.5, Math.min(s.width - 0.5, Math.floor(p.x) + 0.5 + dx)),
      y: Math.max(0.5, Math.min(s.height - 0.5, Math.floor(p.y) + 0.5 + dy)),
    };
    if (hover.x < field.left + 1 || hover.x > field.left + field.w / field.cell - 1)
      s.camera.x += dx;
    if (hover.y < field.top + 1 || hover.y > field.top + field.h / field.cell - 1) s.camera.y += dy;
    paint();
    return;
  }
  if (ev.code === 'Enter' && ev.target === canvas) {
    ev.preventDefault();
    interact(hover || s.camera, ev.shiftKey);
    return;
  }
  const u = selectedUnit();
  if (!u || u.w) return;
  if (ev.code === 'KeyM') setMode('move');
  const units = controllable(s, selection);
  if (ev.code === 'KeyF' && units.some((v) => types[v.kind].damage)) setMode('attack');
  if (units.some((v) => v.kind === 'harvester')) {
    if (ev.code === 'KeyH') setMode('harvest');
    if (ev.code === 'KeyR') issueUnits(units, 'return');
  }
});
function control(e) {
  const units = controllable(s, selection),
    multi = units.length > 1;
  const key = JSON.stringify([
    selection,
    e?.id,
    e?.kind,
    readyPanel,
    placingType,
    e?.completed?.map((j) => j.serial),
    e?.job?.kind,
    e?.job?.serial,
    e?.queue?.map((j) => [j.kind, j.serial]),
    e?.job?.progress >= 1,
    e?.repair,
    e?.hp < e?.max,
    e?.ready <= 0,
    mode,
    s.level,
    e &&
      Object.keys(types)
        .filter((k) => available(s, e, k))
        .map((k) => [k, s.credits >= price(s, e, k), price(s, e, k)]),
  ]);
  if (lastPanel !== key) {
    const focus = document.activeElement?.dataset?.order;
    lastPanel = key;
    const box = $('orders');
    const sidebar = box.closest('aside'),
      scroll = sidebar.scrollTop;
    closeProductionHelp();
    box.replaceChildren();
    const action = (title, detail, fn, disabled = false, active = false, kind = null) => {
      const b = button('', 'choice' + (active ? ' active' : ''), () => {
        if (disabled) return;
        fn();
        paint();
      });
      b.dataset.order = title;
      if (kind) b.setAttribute('aria-disabled', String(disabled));
      else b.disabled = disabled;
      const l = document.createElement('span'),
        r = document.createElement('span');
      l.textContent = title;
      r.textContent = detail;
      b.append(l, r);
      box.append(kind ? productionChoice(b, kind, s.house) : b);
      return b;
    };
    const hint = (text) => {
      const p = document.createElement('p');
      p.className = 'orderhint';
      p.textContent = text;
      box.append(p);
    };
    const portrait = $('portrait').getContext('2d');
    portrait.clearRect(0, 0, 112, 88);
    if (e) sprite(portrait, art, e.kind, e.house, 56, 44, 94, 82);
    $('category').textContent = e ? (e.w ? 'СООРУЖЕНИЕ' : 'ПОДРАЗДЕЛЕНИЕ') : 'СЕЛЕКТОР';
    $('selectedName').textContent = e ? nameOf(e.kind, e.house) : 'Выберите объект';
    if (multi) {
      $('category').textContent = 'ОТРЯД';
      $('selectedName').textContent = 'Выделено юнитов · ' + units.length;
      action('Движение', 'M', () => setMode('move'), false, mode === 'move');
      if (units.some((u) => types[u.kind].damage))
        action('Атака', 'F', () => setMode('attack'), false, mode === 'attack');
      if (units.some((u) => u.kind === 'harvester')) {
        action('Добыча', 'H', () => setMode('harvest'), false, mode === 'harvest');
        action('На завод', 'R', () => issueUnits(units, 'return'));
      }
      action('Стоять', '■', () => {
        issueUnits(units, 'guard');
        mode = '';
      });
    } else if (!e) {
      hint('Нажмите на свой отряд или здание на карте.');
    } else if (e.w) {
      if (e.kind === 'yard') {
        const tabs = document.createElement('div');
        tabs.className = 'yard-tabs';
        for (const [label, ready] of [
          ['Заказать', false],
          ['Разместить · ' + (e.completed?.length ?? 0), true],
        ]) {
          const tab = button(label, 'choice', () => {
            readyPanel = ready;
            paint();
          });
          tab.setAttribute('aria-pressed', String(readyPanel === ready));
          tab.dataset.order = ready ? 'Готовые постройки' : 'Каталог построек';
          tabs.append(tab);
        }
        box.append(tabs);
      }
      const port = e.kind === 'starport';
      const unloading = port && e.freightAt <= s.clock;
      if (port) {
        hint(
          e.job
            ? 'Груз фрегата · ' + (1 + (e.queue?.length ?? 0)) + ' ед.'
            : 'Первая покупка вызывает фрегат. Добавляйте технику до посадки.',
        );
        if (e.job) {
          const status = document.createElement('p');
          status.className = 'orderhint';
          status.id = 'freightStatus';
          box.append(status);
        }
      }
      if (e.kind === 'yard' && readyPanel) {
        const ready = e.completed ?? [];
        hint(
          ready.length
            ? 'Выберите готовую постройку, затем укажите место на карте.'
            : 'Здесь появятся готовые постройки.',
        );
        const grouped = new Map();
        for (const job of ready) {
          if (!grouped.has(job.kind)) grouped.set(job.kind, []);
          grouped.get(job.kind).push(job);
        }
        const selected = selectedBlueprint();
        for (const [kind, jobs] of grouped) {
          const active = selected?.kind === kind;
          const b = action(
            nameOf(kind, e.house),
            '×' + jobs.length,
            () => {
              placingType = kind;
              notice('Укажите площадку · ' + nameOf(kind, e.house));
            },
            false,
            active,
          );
          b.setAttribute('aria-pressed', String(active));
        }
        if (selected)
          action(
            'Отменить готовый заказ',
            '+' + (selected.paid ?? types[selected.kind].cost) + ' кр.',
            () => {
              issue({ type: 'cancel', id: e.id, serial: selected.serial });
            },
          );
      } else
        for (const [k, t] of Object.entries(types)) {
          if (
            k === 'yard' ||
            (t.producer !== e.kind && !(e.kind === 'starport' && tradeGoods.includes(k))) ||
            t.level > s.level
          )
            continue;
          const open = available(s, e, k);
          const need = t.needs || 'research';
          action(
            nameOf(k, s.house),
            unloading
              ? 'Идёт разгрузка'
              : open
                ? price(s, e, k) + ' кр.'
                : 'Нужно: ' + types[need].name,
            () => {
              if (issue({ type: 'produce', id: e.id, kind: k })) {
                tone(470);
                notice('Заказ принят.');
              }
            },
            !open || s.credits < price(s, e, k),
            false,
            k,
          );
        }
      if (e.job) {
        const j = e.job;
        hint(
          port
            ? 'В трюме · ' + nameOf(j.kind, s.house)
            : j.progress >= 1
              ? types[j.kind].building
                ? 'Готово · укажите площадку на карте.'
                : 'Готово · ожидает свободный выезд.'
              : 'Производство · ' + nameOf(j.kind, s.house),
        );
        const bar = document.createElement('div');
        bar.className = 'progress';
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', nameOf(j.kind, s.house));
        bar.innerHTML = '<i id="progressFill"></i>';
        box.append(bar);
        action(
          'Отменить заказ',
          '↩',
          () => {
            issue({ type: 'cancel', id: e.id, serial: j.serial ?? 0 });
            mode = '';
          },
          unloading,
        );
        for (const [i, job] of (e.queue ?? []).entries()) {
          action(
            (port ? 'Из груза · ' : 'Убрать из очереди · ') +
              (i + (port ? 2 : 1)) +
              '. ' +
              nameOf(job.kind, s.house),
            '×',
            () => issue({ type: 'cancel', id: e.id, serial: job.serial }),
            unloading,
          );
        }
      }
      if (e.kind === 'palace')
        action(
          houses[baseHouse(e.house)].power,
          e.ready > 0 ? 'Заряжается' : 'Выбрать цель',
          () => setMode('palace'),
          e.ready > 0,
        );
      if (e.kind === 'refinery') hint('Харвестер разгружается у завода.');
      if (e.kind === 'silo') hint('Вместимость — 1 000 кредитов.');
      if (e.kind !== 'wall' && e.hp < e.max)
        action(
          e.repair ? 'Остановить ремонт' : 'Ремонт',
          '½ кр. / ед.',
          () => issue({ type: 'repair', id: e.id }),
          false,
          e.repair,
        );
      const sale = action('Продать здание', '', () => {
        if (issue({ type: 'sell', id: e.id })) persist();
      });
      sale.lastElementChild.id = 'saleRefund';
    } else {
      action('Движение', 'M', () => setMode('move'), false, mode === 'move');
      if (types[e.kind].damage)
        action('Атака', 'F', () => setMode('attack'), false, mode === 'attack');
      if (e.kind === 'harvester') {
        action('Добыча', 'H', () => setMode('harvest'), false, mode === 'harvest');
        action('На завод', 'R', () => issueUnits([e], 'return'));
      }
      if (canScout(e.kind))
        action('Разведка', e.order === 'scout' ? 'В пути' : '↗', () => {
          issueUnits([e], 'scout');
          lastPanel = '';
        });
      if (e.kind === 'mcv')
        action('Развернуть двор', '2 × 2', () => {
          if (issue({ type: 'deploy', id: e.id })) home();
          else notice('Нужна свободная скала размером 2 × 2.');
        });
      if (e.kind === 'special' && baseHouse(e.house) === 'harkonnen')
        action('Самоуничтожение', '◇', () =>
          modal(
            'destruct',
            'ОПУСТОШИТЕЛЬ',
            'Подорвать танк?',
            ['Взрыв заденет все объекты рядом с машиной.'],
            [
              [
                'Подорвать',
                () => {
                  issue({ type: 'destruct', id: e.id });
                  closeModal();
                },
              ],
              ['Отмена', closeModal],
            ],
          ),
        );
      if (
        !foot(e.kind) &&
        e.hp < e.max &&
        s.objects.some((v) => v.kind === 'repairBay' && v.house === s.house)
      )
        action('В ремонтный цех', '↗', () => issueUnits([e], 'service'));
      action('Стоять', '■', () => {
        issueUnits([e], 'guard');
        mode = '';
        notice('Позиция удерживается.');
      });
    }
    if (focus) {
      const b = [...box.querySelectorAll('button')].find(
        (x) => x.dataset.order === focus && !x.disabled,
      );
      b?.focus({ preventScroll: true });
    }
    sidebar.scrollTop = scroll;
  }
  $('health').textContent = multi
    ? [...new Set(units.map((v) => nameOf(v.kind, v.house)))].join(' · ')
    : e
      ? 'Прочность ' +
        Math.ceil(e.hp) +
        ' / ' +
        e.max +
        (e.kind === 'harvester'
          ? ' · Груз ' +
            Math.floor(e.cargo) +
            '/180 · ' +
            (e.order === 'return'
              ? s.credits - s.reserve >= storage(s) - 0.001 && !e.path.length
                ? 'Хранилище заполнено'
                : 'На разгрузку'
              : e.order === 'harvest'
                ? 'Добыча'
                : e.order === 'move'
                  ? 'Движение'
                  : 'Стоит')
          : '')
      : '';
  const escorts = units.filter((u) => u.order === 'escort');
  if (escorts.length)
    $('health').textContent += multi ? ' · Охрана: ' + escorts.length : ' · Сопровождает харвестер';
  const freight = $('freightStatus');
  const refund = $('saleRefund');
  if (refund && e?.w) {
    const amount = '+' + saleRefund(e) + ' кр.';
    if (refund.textContent !== amount) refund.textContent = amount;
  }
  if (freight && e?.job)
    freight.textContent =
      e.freightAt <= s.clock
        ? 'Фрегат на площадке · освободите выезд.'
        : 'До посадки · ' + Math.ceil(e.freightAt - s.clock) + ' с';
  const fill = $('progressFill');
  if (fill && e?.job) {
    const percent = Math.floor(100 * e.job.progress);
    fill.style.width = percent + '%';
    fill.parentElement.setAttribute('aria-valuenow', percent);
  }
}
function paint() {
  if (!s || !field) return;
  selection = selection.filter((id) => {
    const u = byId(s, id);
    return u?.house === s.house && u.hp > 0;
  });
  field.draw(
    renderWorld(),
    selection,
    hover,
    placingKind(),
    drag?.box && drag.moved ? drag.from : null,
    guest() ? 0 : acc,
  );
  control(selectedUnit());
  $('credits').textContent = Math.floor(s.credits + 0.00001).toLocaleString('ru-RU');
  const p = power(s);
  $('energy').textContent = p.supply + ' / ' + p.demand;
  $('energy').style.color = p.online ? '' : '#f0956e';
  $('radarStatus').textContent =
    s.objects.some((e) => e.house === s.house && e.kind === 'radar') && p.online
      ? 'РАДАР ВКЛ.'
      : 'ТОПОКАРТА';
  $('coords').textContent = hover
    ? String(Math.floor(hover.x)).padStart(2, '0') +
      ' / ' +
      String(Math.floor(hover.y)).padStart(2, '0')
    : '';
  const statusMessage =
    performance.now() < notifyUntil
      ? notification
      : placingKind()
        ? 'Разместить: ' + nameOf(placingKind(), s.house) + ' · выберите скалу рядом с базой.'
        : s.log[0]?.msg || '';
  if ($('message').textContent !== statusMessage) $('message').textContent = statusMessage;
}
function frame(now) {
  if (s && (!paused || (coop.room?.writer && !hostPaused())) && !document.hidden) {
    if (!paused && previous && !drag && s.status === 'playing') {
      const seconds = Math.min(0.08, (now - previous) / 1000);
      if (heldCameraKeys.size) panWithKeys(seconds);
      else if (edgePointer) {
        const point = field.panAtEdge(s, edgePointer, now, seconds);
        if (point) hover = point;
      }
    }
    if (!guest() && previous) acc += Math.min(0.2, (now - previous) / 1000) * s.speed;
    while (!guest() && acc >= 0.1 && s.status === 'playing') {
      tick(s, 0.1);
      acc -= 0.1;
    }
    if (s.effects.length && s.effects.at(-1) !== lastFx) {
      lastFx = s.effects.at(-1);
      if (s.seen[cellIndex(s, lastFx.b.x, lastFx.b.y)])
        tone(lastFx.style === 'blast' ? 58 : 97, 0.08);
    }
    if (s.status !== 'playing') {
      paint();
      result();
    } else if (s.clock >= nextSave) {
      nextSave = s.clock + 8;
      persist();
    }
    if (now - lastPaint >= 32) {
      paint();
      lastPaint = now;
    }
  }
  music.frame(s, now);
  previous = now;
  requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => {
  previous = 0;
  if (document.hidden) {
    heldCameraKeys.clear();
    edgePointer = null;
    persist();
  }
});
window.addEventListener('pagehide', () => persist());
$('start').disabled = true;
$('resume').disabled = true;
lobby();
const initAccount = connectAccount(progress, {
  modal,
  close: closeModal,
  leave: lobby,
  persist,
  refresh: () => {
    const id = progress.account?.id ?? null;
    if (id !== lobbyAccount) {
      const previous = lobbyAccount;
      lobbyAccount = id;
      if (previous) {
        waiting.stop();
        setup.forgetEmails();
      }
      if (networkSetup && id && !s)
        waiting.watch(new URLSearchParams(location.hash.slice(1)).get('seat'));
    }
    refreshResume();
  },
});
try {
  [art] = await Promise.all([loadArt(), initAccount()]);
  field = new Field(canvas, $('mini'), art);
  refreshResume();
  $('start').disabled = false;
  $('resume').disabled = false;
  $('coop').disabled = false;
  $('networkGame').disabled = false;
  const ticket = new URLSearchParams(location.hash.slice(1)).get('seat');
  if (ticket) {
    chooseMode('network');
    waiting.watch(ticket);
  } else checkInvite();
  requestAnimationFrame(frame);
} catch {
  modal(
    'error',
    'ЗАГРУЗКА',
    'Не удалось открыть графику',
    ['Обновите страницу, чтобы повторить загрузку игровых материалов.'],
    [['Повторить', () => location.reload()]],
  );
}
