const $ = (id) => document.getElementById(id);
const randomHex = (n) =>
  Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
const roles = {
  mafia: ['Мафия', 'Выберите ночную жертву. При равенстве голосов мафии никто не выбывает.'],
  doctor: ['Доктор', 'Защитите одного игрока на ночь. Можно выбрать себя.'],
  detective: ['Комиссар', 'Проверьте одного игрока ночью. Результат увидите только вы.'],
  citizen: ['Мирный житель', 'Следите за обсуждением и голосуйте днём. Ночью город спит.'],
};
const phases = {
  lobby: 'Лобби',
  night: 'Город засыпает',
  vote: 'Голосование',
  finished: 'Партия окончена',
};
const minPlayers = 4;
const roomPath = (id) => '/mafia/room/' + id;
const pathRoom = location.pathname.match(/^\/mafia\/room\/([a-f0-9]{32})\/?$/)?.[1];
const legacyRoom =
  location.pathname === '/mafia/' && location.hash.match(/^#room=([a-f0-9]{32})$/)?.[1];
let room = pathRoom || legacyRoom || '';
if (room) history.replaceState(null, '', roomPath(room));

let state;
let busy = false;
let pendingRequest;
let token;

let clockOffset = 0;

const notify = (s = '') => {
  $('notice').textContent = s;
  $('notice').hidden = !s;
};
function remember(key, value) {
  localStorage.setItem('mafia.' + key, value);
}
function recall(key) {
  return localStorage.getItem('mafia.' + key);
}
function node(tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  return el;
}

async function api(action, fields = {}) {
  const response = await fetch('/mafia/api.cgi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ room, token, action, ...fields }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error(data.error || 'Сервер временно недоступен.');
    error.status = response.status;
    throw error;
  }
  clockOffset = data.serverTime * 1000 - Date.now();
  return data;
}

function updateList(id, data, build) {
  const container = $(id);
  const fingerprint = JSON.stringify(data);
  if (container.dataset.list === fingerprint) return;
  container.dataset.list = fingerprint;
  container.replaceChildren(...data.map(build));
  if (id === 'messages' && atBottom) container.scrollTop = container.scrollHeight;
}

function tick() {
  if (!state?.deadline) {
    $('clock').textContent = '';
    return;
  }
  const remaining = Math.max(0, state.deadline - Math.floor((Date.now() + clockOffset) / 1000));
  $('clock').textContent =
    Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0');
}

const emblems = { mafia: '♠', doctor: '✚', detective: '◎', citizen: '☀' };
function seatCard(p, index, seats) {
  const seat = document.createElement('li');
  const angle = Math.PI / 2 + (2 * Math.PI * index) / seats.length;
  seat.style.setProperty('--x', 50 + 42 * Math.cos(angle) + '%');
  seat.style.setProperty('--y', 50 + 36 * Math.sin(angle) + '%');
  if (p.empty) {
    const add = node('button', '+ Добавить бота');
    add.id = 'add-bot';
    add.className = 'seat-card empty-seat';
    add.onclick = () => send('addBot', { seats: state.players.length });
    seat.append(add);
    return seat;
  }
  const card = document.createElement(p.targetable ? 'button' : 'div');
  card.className = 'seat-card' + (p.role ? ' face-up' : '') + (p.alive ? '' : ' eliminated');
  seat.dataset.player = p.id;
  const previous = $('people').querySelector('[data-player="' + p.id + '"] .seat-card');
  if (p.role && previous && !previous.classList.contains('face-up'))
    card.classList.add('card-flip');
  if (p.self) card.classList.add('own-seat');
  const emblem = node('span', p.role ? emblems[p.role] : '♢');
  emblem.className = 'emblem';
  emblem.setAttribute('aria-hidden', 'true');
  card.append(
    emblem,
    node('strong', p.name),
    node('span', roles[p.role]?.[0] || (p.bot ? 'Бот' : 'Игрок')),
  );
  const status = [
    p.self && 'вы',
    p.host && 'организатор',
    !p.alive && 'выбыл',
    p.selected && 'ваш выбор',
  ].filter(Boolean);
  if (status.length) card.append(node('small', status.join(' · ')));
  if (p.targetable)
    card.onclick = () =>
      send(
        'move',
        { step: p.step, target: p.id },
        () => {
          $('move-status').textContent =
            (p.voting ? 'Голос принят' : 'Ход принят') + ' · ' + p.name;
        },
        card,
      );
  seat.append(card);
  if (p.canRemove) {
    const remove = node('button', 'Убрать');
    remove.className = 'remove-bot';
    remove.setAttribute('aria-label', 'Убрать ' + p.name);
    remove.onclick = () =>
      send('removeBot', { step: p.step, target: p.id }, () => $('add-bot')?.focus(), remove);
    seat.append(remove);
  }
  return seat;
}

function render(data) {
  if (state?.step !== data.step) $('move-status').textContent = '';
  state = data;
  const { phase, players, me, host, role, targets, move } = data;
  const lobby = phase === 'lobby',
    finished = phase === 'finished',
    owner = me === host;
  const self = players.find((p) => p.id === me);
  $('entry').hidden = true;
  $('table').hidden = false;
  $('round').hidden = lobby;
  $('round').textContent = 'Круг ' + data.round;
  $('phase').textContent = finished
    ? data.winner === 'city'
      ? 'Город победил'
      : 'Мафия победила'
    : phases[phase];
  $('table-caption').textContent = lobby
    ? 'За столом'
    : finished
      ? 'Карты открыты'
      : phase === 'night'
        ? 'Ночь'
        : 'День';
  $('count').textContent = lobby
    ? players.length + ' / 12'
    : 'В игре · ' + players.filter((p) => p.alive).length;
  $('instruction').textContent = lobby
    ? players.length < minPlayers
      ? 'Для раздачи нужны хотя бы четыре игрока.'
      : owner
        ? ''
        : 'Ожидаем раздачи организатором.'
    : finished
      ? ''
      : !self.alive
        ? 'Вы выбыли и наблюдаете за столом.'
        : move
          ? 'Ваш выбор принят. Ждём остальных.'
          : phase === 'vote'
            ? 'Нажмите карту игрока, чтобы проголосовать.'
            : targets.length
              ? roles[role][1]
              : 'Город спит. Дождитесь рассвета.';
  $('leave').hidden = !lobby;
  $('rematch').hidden = !finished || !owner;
  $('start').hidden = !owner || !lobby;
  $('start').disabled = players.length < minPlayers;
  tick();
  const seats = players.map((p) => ({
    ...p,
    role: p.id === me ? role : p.role,
    self: p.id === me,
    host: p.id === host,
    step: data.step,
    targetable: !move && targets.includes(p.id),
    selected: move === p.id,
    voting: phase === 'vote',
    canRemove: lobby && owner && p.bot,
  }));
  const ownIndex = seats.findIndex((p) => p.self);
  const ordered = seats.slice(ownIndex).concat(seats.slice(0, ownIndex));
  if (lobby && owner && players.length < 12) ordered.push({ empty: true });
  updateList('people', ordered, seatCard);
  $('checks').hidden = !data.checks.length;
  updateList('checks', data.checks, (c) =>
    node('li', 'Проверка · ' + c.name + ' — ' + (c.mafia ? 'мафия' : 'город')),
  );
  $('history-empty').hidden = Boolean(data.history.length);
  updateList('history', data.history.slice().reverse(), (h) => node('li', h));
}

function enterRoom(data) {
  const first = !state;
  if (first) {
    remember('lastRoom', room);
    sessionStorage.removeItem('mafia.creating');
    history.replaceState(null, '', roomPath(room));
  }
  render(data);
  if (first) {
    $('phase').tabIndex = -1;
    $('phase').focus();
  }
}

function renderDoor(data) {
  $('entry-title').textContent = data.joinable ? 'За стол.' : 'Стол закрыт';
  $('intro').textContent = data.joinable
    ? 'Вас пригласили в закрытую комнату Mafia. Представьтесь остальным игрокам.'
    : data.playing
      ? 'Карты уже розданы. Войти можно только до начала партии.'
      : 'Все двенадцать мест заняты.';
  $('entry-form').hidden = !data.joinable;
  $('entry-note').textContent = '';
  $('enter').disabled = !data.joinable;
  $('enter').textContent = 'Занять место';
}

async function refresh() {
  if (!room || busy || pendingRequest) return;
  pendingRequest = (async () => {
    try {
      const data = await api('state');
      if (data.me) enterRoom(data);
      else renderDoor(data);
      if ($('notice').dataset.poll) {
        notify();
        delete $('notice').dataset.poll;
      }
    } catch (err) {
      if (err.status === 404) {
        if (recall('lastRoom') === room) localStorage.removeItem('mafia.lastRoom');
        $('entry').hidden = false;
        $('table').hidden = true;
        $('entry-form').hidden = true;
        $('entry-title').textContent = 'Стол закрыт';
        $('intro').textContent = err.message;
        $('entry-note').textContent = '';
        $('resume').hidden = false;
        $('resume').href = '/mafia/';
        $('resume').textContent = 'Создать свой стол →';
        room = '';
        state = undefined;
      } else {
        $('notice').dataset.poll = '1';
        notify('Связь со столом прервалась. Повторяем подключение…');
      }
    }
  })();
  try {
    await pendingRequest;
  } finally {
    pendingRequest = null;
  }
}

const actionButtons = {
  create: '#enter',
  join: '#enter',
  start: '#start',
  rematch: '#rematch',
  addBot: '#add-bot',
  leave: '#leave',
};
async function send(
  action,
  fields,
  onSuccess,
  button = document.querySelector(actionButtons[action]),
) {
  if (busy) return;
  busy = true;
  const label = button.textContent;
  button.disabled = true;
  if (action !== 'move') button.textContent = 'Подождите…';
  try {
    if (pendingRequest) await pendingRequest;
    notify();
    const data = await api(action, fields);
    if (data.me) enterRoom(data);
    if (onSuccess) onSuccess(data);
  } catch (err) {
    notify(
      err.status
        ? err.message
        : 'Не удалось получить ответ. Проверьте соединение и повторите действие.',
    );
  } finally {
    if (action !== 'move') button.textContent = label;
    button.disabled = action === 'start' && (state?.players.length ?? 0) < minPlayers;
    busy = false;
  }
}

$('entry-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const joining = location.pathname.startsWith('/mafia/room/');
  if (!joining) {
    room = sessionStorage.getItem('mafia.creating') || randomHex(16);
    sessionStorage.setItem('mafia.creating', room);
  }
  send(joining ? 'join' : 'create', { name: $('name').value.trim() });
});
$('leave').addEventListener('click', () =>
  send('leave', {}, () => {
    if (recall('lastRoom') === room) localStorage.removeItem('mafia.lastRoom');
    location.replace('/mafia/');
  }),
);
$('start').addEventListener('click', () => send('start', { step: state.step }));
$('rematch').addEventListener('click', () =>
  send('rematch', { step: state.step }, () => $('phase').focus()),
);
$('rules-link').addEventListener('click', (e) => {
  e.preventDefault();
  $('rules').focus();
  $('rules').scrollIntoView();
});
try {
  token = recall('key') || randomHex(32);
  remember('key', token);
  if (room) {
    $('enter').disabled = true;
    $('entry-title').textContent = 'За стол.';
    $('intro').textContent = 'Проверяем приглашение…';
    refresh();
  } else if (recall('lastRoom')) {
    $('resume').hidden = false;
    $('resume').href = roomPath(recall('lastRoom'));
  }
  setInterval(() => {
    if (!document.hidden && location.pathname.startsWith('/mafia/room/')) refresh();
  }, 2500);
  setInterval(tick, 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && location.pathname.startsWith('/mafia/room/')) refresh();
  });
} catch {
  $('enter').disabled = true;
  notify('Для участия разрешите этому сайту сохранять данные браузера и обновите страницу.');
}
