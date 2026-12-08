import { accountRequest } from './progress.js';
export function networkLobby({ setup, owner, startGame, createWorld }) {
  const el = (id) => document.getElementById(id),
    box = el('waitingRoom'),
    message = el('waitingMessage'),
    actions = el('waitingActions');
  let room = null,
    ticket = null,
    timer,
    epoch = 0,
    busy = false,
    last = '',
    joining = false;
  const identity = () => (ticket ? { ticket } : { owner: owner() });
  function action(title, fn, disabled = false) {
    const b = document.createElement('button');
    b.className = 'outline';
    b.type = 'button';
    b.textContent = title;
    b.disabled = disabled;
    b.onclick = () => void run(fn);
    actions.append(b);
  }
  function stop() {
    epoch++;
    clearTimeout(timer);
    timer = null;
    room = null;
    ticket = null;
    busy = false;
    joining = false;
    last = '';
    box.hidden = true;
    el('start').hidden = false;
    for (const b of el('houses').children) b.disabled = false;
    setup.display(null);
  }
  async function run(fn) {
    if (busy) return;
    busy = true;
    const current = epoch;
    try {
      await fn();
    } catch (e) {
      if (current === epoch) {
        box.hidden = false;
        message.textContent = e.message;
      }
    } finally {
      if (current === epoch) busy = false;
    }
  }
  function render(data) {
    room = data;
    const key = JSON.stringify([data.code, data.config, data.self, data.starts]);
    box.hidden = false;
    if (key !== last) {
      last = key;
      setup.display(data);
      const ownSeat = data.config.seats[data.self];
      el('campaignInfo').textContent =
        'Ваша база ' +
        (data.self + 1) +
        (ownSeat.team ? ' · команда ' + ownSeat.team : ' · сам за себя');
      for (const b of el('houses').children) {
        b.disabled = true;
        b.setAttribute('aria-pressed', String(b.dataset.house === ownSeat.house));
      }
      actions.replaceChildren();
      el('start').hidden = true;
      if (!data.starts) {
        const seats = data.config.seats,
          humans = seats.map((p, i) => ({ ...p, i })).filter((p) => p.type === 'human');
        if (ticket) {
          message.textContent =
            seats[data.self].status === 3
              ? 'Вы в лобби. Ожидаем старта.'
              : 'Вам выделена база ' + (data.self + 1) + '. Примите приглашение для участия.';
          if (seats[data.self].status < 3)
            action('Принять приглашение', async () =>
              render(await accountRequest('lobbyAccept', { ticket })),
            );
        } else {
          const ready = humans.filter((p) => p.status === 3 && p.present).length;
          message.textContent = 'В лобби ' + ready + ' из ' + humans.length + ' приглашённых.';
          for (const p of humans.filter((p) => p.status < 2))
            action(
              (p.status === 1 ? 'Повторить письмо' : 'Отправить письмо') + ' · база ' + (p.i + 1),
              async () => {
                await send(p.i);
                await poll(epoch);
              },
            );
          action(
            'Начать матч',
            async () => {
              const game = createWorld();
              render(
                await accountRequest('lobbyStart', {
                  ...identity(),
                  code: room.code,
                  mode: 'skirmish',
                  raw: JSON.stringify(game),
                }),
              );
            },
            ready !== humans.length,
          );
          action('Закрыть лобби', async () => {
            await accountRequest('lobbyCancel', { ...identity(), code: room.code });
            stop();
          });
        }
      }
    }
  }
  async function send(i) {
    await accountRequest('lobbySend', { ...identity(), code: room.code, seat: i });
  }
  async function poll(current) {
    clearTimeout(timer);
    if (current !== epoch || joining) return;
    try {
      const data = await accountRequest('lobbyState', identity());
      if (current !== epoch) return;
      if (data.empty) {
        if (room) stop();
        return;
      }
      render(data);
      if (data.starts) {
        const delay = Math.max(0, data.starts - data.now);
        message.textContent = delay
          ? 'Общий старт через ' + Math.ceil(delay / 1000) + ' с'
          : 'Открываем карту…';
        if (!delay) {
          joining = true;
          const token = ticket;
          await startGame(token);
          stop();
          return;
        }
      }
    } catch (e) {
      if (current !== epoch) return;
      joining = false;
      if (e.status === 404) {
        stop();
        message.textContent = 'Лобби закрыто или приглашение заменено.';
        box.hidden = false;
        return;
      }
      box.hidden = false;
      message.textContent = e.message;
    }
    if (current === epoch) timer = setTimeout(() => poll(current), room?.starts ? 280 : 1250);
  }
  function watch(token = null) {
    stop();
    ticket = token;
    if (ticket || owner()) void poll(epoch);
  }
  async function create() {
    const current = epoch;
    const options = setup.options();
    const invalid = el('matchSetup').querySelector('input:invalid');
    if (invalid) {
      invalid.reportValidity();
      invalid.focus();
      return;
    }
    await run(async () => {
      const data = await accountRequest('lobbyCreate', {
        ...identity(),
        config: {
          width: options.size.width,
          seed: options.seed,
          landscape: options.landscape,
          seats: options.seats,
        },
      });
      if (current !== epoch) return;
      render(data);
      const failed = [];
      for (const [i, p] of data.config.seats.entries())
        if (p.type === 'human' && p.status === 0) {
          try {
            await send(i);
          } catch (e) {
            failed.push(e.message);
          }
        }
      await poll(epoch);
      if (failed.length) message.textContent = failed[0];
    });
  }
  return { watch, stop, create };
}
