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
  day: 'Город проснулся',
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
const botSeat = $('bot-seat');
let state;
let busy = false;
let pendingRequest;
let token;
let showing = false;
let clockOffset = 0;
let messageDraft;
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

function updateList(id, data, build, lastRow) {
  const container = $(id);
  const fingerprint = JSON.stringify(data);
  if (container.dataset.list === fingerprint) return;
  container.dataset.list = fingerprint;
  const atBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 8;
  container.replaceChildren(...data.map(build));
  if (lastRow) container.append(lastRow);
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

function roleCard() {
  if (!state?.role) return;
  const [name, help] = roles[state.role];
  $('role-title').textContent = showing ? name : 'Карта закрыта';
  $('role-help').textContent = showing ? help : 'Откройте карту, чтобы узнать свою роль.';
  $('reveal').textContent = showing ? 'Закрыть карту' : 'Посмотреть карту';
  $('reveal').setAttribute('aria-expanded', String(showing));
  $('checks').hidden = !showing || !state.checks.length;
  updateList('checks', state.checks, (c) =>
    node(
      'li',
      'Круг ' + c.round + ' · ' + c.name + ' — ' + (c.mafia ? 'мафия' : 'на стороне города'),
    ),
  );
}

function playerRow(p, finished) {
  const item = document.createElement('li');
  const tags = [
    p.self && 'вы',
    !finished && p.bot && 'компьютер',
    !finished && p.host && 'организатор',
    p.role && (!finished || p.role !== 'mafia') && roles[p.role][0],
    !p.alive && 'выбыл',
  ].filter(Boolean);
  const details = node('small', tags.join(' · '));
  if (p.canRemove) {
    const remove = node('button', 'Убрать');
    remove.type = 'button';
    remove.className = 'remove-bot';
    remove.setAttribute('aria-label', 'Убрать ' + p.name);
    remove.addEventListener('click', () =>
      send('removeBot', { target: p.id, step: state.step }, () => $('add-bot').focus(), remove),
    );
    details.append(remove);
  }
  item.append(node('span', p.name), details);
  return item;
}

function render(data) {
  const enteringFinish = data.phase === 'finished' && state?.phase !== 'finished';
  if (state && data.game !== state.game) {
    showing = false;
    messageDraft = null;
    $('message').value = '';
    $('journal').open = false;
  }
  state = data;
  const { phase, players, me, host, move, targets } = data;
  const self = players.find((p) => p.id === me);
  const lobby = phase === 'lobby',
    finished = phase === 'finished',
    owner = host === me;
  $('entry').hidden = true;
  $('table').hidden = false;
  $('table').classList.toggle('in-lobby', lobby);
  $('table').classList.toggle('finished', finished);
  $('roster-title').textContent = finished ? 'Состав команд' : 'За столом';
  $('round').hidden = lobby;
  $('round').textContent = 'Круг ' + data.round;
  $('phase').textContent = finished
    ? data.winner === 'city'
      ? 'Город победил'
      : 'Мафия победила'
    : phases[phase];
  $('instruction').textContent = {
    lobby:
      players.length < minPlayers
        ? 'Для раздачи нужны хотя бы четыре игрока.'
        : owner
          ? ''
          : 'Ожидаем раздачи организатором.',
    day: 'Обсудите события ночи. Через две минуты начнётся голосование.',
    night: 'Ночные роли выбирают игроков. Город узнает итог на рассвете.',
    vote: 'У каждого живого игрока один голос. На решение — одна минута.',
    finished: 'Ваша роль — ' + (roles[data.role]?.[0] ?? '') + '.',
  }[phase];
  if (!self.alive && !finished) $('instruction').textContent += ' Вы выбыли и наблюдаете за игрой.';
  $('count').textContent = lobby ? players.length + ' / 12' : String(players.length);
  $('leave').hidden = !lobby;
  $('rematch').hidden = !finished || !owner;
  botSeat.hidden = !owner || !lobby || players.length >= 12;
  $('start').hidden = !owner || !lobby;
  $('start').disabled = players.length < minPlayers;
  $('private').hidden = !data.role || finished;
  roleCard();
  tick();
  const privateNight = phase === 'night' && !showing;
  const canMove = !privateNight && targets.length > 0 && !move;
  $('actions').hidden = !['night', 'vote', 'day'].includes(phase);
  $('action-title').textContent =
    phase === 'day' ? 'Дневной совет' : phase === 'vote' ? 'Голос города' : 'Ночной ход';
  $('action-help').textContent = privateNight
    ? 'Откройте личную карту, чтобы увидеть свою задачу.'
    : phase === 'day'
      ? 'Обсуждение открыто в чате стола.'
      : move
        ? 'Ваш выбор принят. Ждём остальных игроков.'
        : canMove
          ? phase === 'vote'
            ? 'Выберите, кого исключить из игры.'
            : roles[data.role][1]
          : 'Дождитесь следующего этапа.';
  $('move-form').hidden = !canMove;
  $('open-vote').hidden = !(owner && phase === 'day');
  const targetKey = data.step + ':' + targets.join();
  if ($('target').dataset.key !== targetKey) {
    $('target').dataset.key = targetKey;
    $('target').replaceChildren(
      new Option('Выберите игрока', ''),
      ...players.filter((p) => targets.includes(p.id)).map((p) => new Option(p.name, p.id)),
    );
  }
  const canChat = self.alive && ['lobby', 'day', 'vote'].includes(phase);
  $('chat-panel').hidden = !canChat && !data.chat.length;
  $('chat-form').hidden = !canChat;
  $('chat-hint').textContent = canChat
    ? data.chat.length
      ? ''
      : 'Пока никто не написал.'
    : 'Обсуждение доступно для чтения.';
  updateList('messages', data.chat, (m) => {
    const item = document.createElement('li');
    item.append(node('strong', m.name), document.createTextNode(' ' + m.text));
    return item;
  });
  const members = players.map((p) => ({
    ...p,
    role: finished || showing ? p.role : null,
    host: p.id === host,
    self: p.id === me,
    canRemove: lobby && owner && p.bot,
  }));
  if (finished) {
    const teams = [
      { name: 'Мафия', members: members.filter((p) => p.role === 'mafia') },
      { name: 'Город', members: members.filter((p) => p.role !== 'mafia') },
    ];
    updateList('people', teams, (team) => {
      const group = document.createElement('li');
      const list = document.createElement('ul');
      list.append(...team.members.map((p) => playerRow(p, true)));
      group.append(node('h3', team.name), list);
      return group;
    });
  } else {
    updateList('people', members, (p) => playerRow(p, false), botSeat);
  }
  if (enteringFinish) $('journal').open = true;
  $('journal').hidden = !data.history.length;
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
  move: '#move-form button',
  chat: '#chat-form button',
  openVote: '#open-vote',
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
  button.textContent = 'Подождите…';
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
    button.textContent = label;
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
$('add-bot').addEventListener('click', () => send('addBot', { seats: state.players.length }));
$('start').addEventListener('click', () => send('start', { step: state.step }));
$('rematch').addEventListener('click', () =>
  send('rematch', { step: state.step }, () => $('phase').focus()),
);
$('reveal').addEventListener('click', () => {
  showing = !showing;
  render(state);
});
$('open-vote').addEventListener('click', () => send('openVote', { step: state.step }));
$('move-form').addEventListener('submit', (e) => {
  e.preventDefault();
  send('move', { step: state.step, target: $('target').value });
});
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('message').value.trim();
  if (!messageDraft || messageDraft.text !== text)
    messageDraft = { text, messageId: randomHex(12) };
  send('chat', { ...messageDraft, step: state.step }, () => {
    $('message').value = '';
    messageDraft = null;
  });
});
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
