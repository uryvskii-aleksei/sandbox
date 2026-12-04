import { api } from './account-ui.mjs';
import { captureGame } from './save-game.mjs';
import { hostWorld, guestWorld, targetRef } from './coop-world.mjs';

const byId = (id) => document.getElementById(id);
export function installCoop({ account, getGame, replace, saveSolo, canPlay, movement }) {
  const dialog = byId('coop-dialog'),
    status = byId('coop-status'),
    notice = byId('coop-notice');
  let room = null,
    timer,
    listing = 0;
  const show = (text) => {
    if (status.textContent !== text) status.textContent = text;
    if (notice.textContent !== text) notice.textContent = text;
  };
  const request = (owner, data) =>
    api('room', { method: 'POST', body: JSON.stringify({ owner, ...data }) });
  const payload = (session, data) => ({ room: session.id, token: session.token, ...data });
  const roomRequest = (session, data) => request(session.user.id, payload(session, data));
  function controls() {
    byId('coop-create').hidden = Boolean(room);
    byId('coop-invite').hidden = room?.mode !== 'host';
    byId('coop-leave').hidden = !room;
    byId('coop-rooms').hidden = Boolean(room);
    byId('coop-button').textContent = room ? 'Общая карта' : 'Совместная игра';
    notice.hidden = !room;
  }
  async function list() {
    const user = account();
    if (!user || room || !dialog.open) return;
    const current = ++listing;
    try {
      const data = await request(user.id, { op: 'list' });
      if (current !== listing || user !== account() || room || !dialog.open) return;
      const buttons = data.rooms.map((entry) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'secondary';
        b.textContent = 'Войти на карту · ' + entry.login;
        b.onclick = () => enter('guest', Number(entry.owner), entry.login);
        return b;
      });
      byId('coop-rooms').replaceChildren(...buttons);
      status.textContent = buttons.length ? 'Доступные приглашения' : 'Приглашений пока нет.';
    } catch (e) {
      if (!room) status.textContent = e.message;
    }
  }
  function queue(session, command) {
    if (!session.playing || session.queue.length >= 24) return;
    const { target, point, ...args } = command;
    session.queue.push({
      ...args,
      point: point ? { x: point.x, y: point.y } : null,
      ref: targetRef(target),
      seq: ++session.sequence,
    });
  }
  function guestFrame(session, data) {
    session.playing = data.playing;
    const member = data.frame?.members[session.user.id];
    if (member?.token === session.token) {
      const state = guestWorld(data.frame, session.user.id, session.login);
      if (state) {
        session.queue = session.queue.filter((cmd) => cmd.seq > member.ack);
        state.sendCommand = (command) => queue(session, command);
        if (session.ready) {
          const old = getGame();
          state.sounds = state.sounds.map(
            (s) =>
              old.sounds.find(
                (p) => p.kind === s.kind && p.x === s.x && p.y === s.y && p.until === s.until,
              ) ?? s,
          );
          const actors = [
            [state.player, old.player],
            ...state.companions.map((peer) => [
              peer.player,
              old.companions.find((prev) => prev.login === peer.login)?.player,
            ]),
            ...state.zombies.map((z, i) => [z, old.zombies[i]]),
          ];
          session.tweens = [];
          for (const [actor, prev] of actors) {
            if (
              !prev ||
              !Number.isFinite(prev.x) ||
              Math.hypot(prev.x - actor.x, prev.y - actor.y) > 3 ||
              (prev.x === actor.x && prev.y === actor.y)
            )
              continue;
            session.tweens.push({
              actor,
              x: prev.x,
              y: prev.y,
              dx: actor.x - prev.x,
              dy: actor.y - prev.y,
            });
          }
          session.received = performance.now();
        }
        replace(state);
        session.ready = true;
      }
    }
    session.revision = data.revision;
    if (!data.playing) session.queue = [];
    show(
      data.playing
        ? session.ready
          ? 'На карте · ' + session.login
          : 'Подключение персонажа…'
        : 'Карта на паузе · ждём владельца',
    );
  }
  async function poll(session) {
    if (session !== room || session.leaving) return;
    try {
      if (session.mode === 'host') {
        const playing = canPlay() && !document.hidden;
        const data = await roomRequest(session, {
          op: 'publish',
          revision: session.revision,
          frame: session.host.snapshot(),
          playing,
        });
        if (session !== room) return;
        session.revision = data.revision;
        session.host.exchange(data.peers, playing);
        show('Ваша карта · игроков ' + (1 + data.peers.length));
      } else {
        let keys = { x: 0, y: 0 };
        if (canPlay() && session.playing) {
          const current = movement();
          keys =
            current.x || current.y
              ? current
              : { ...(session.lastMotion ?? current), look: current.look };
        }
        session.lastMotion = null;
        const data = await roomRequest(session, {
          op: 'guest',
          revision: session.revision,
          input: { ...keys, commands: session.queue },
        });
        if (session !== room) return;
        guestFrame(session, data);
      }
      session.contact = performance.now();
    } catch (e) {
      if (session !== room) return;
      show(e.message);
      if ([401, 403, 409].includes(e.status)) {
        restoreSolo(session, e.message);
        return;
      }
      session.playing = false;
    } finally {
      if (session === room && !session.leaving) timer = setTimeout(() => schedule(session), 400);
    }
  }
  function schedule(session) {
    session.pending = poll(session);
  }
  function restoreSolo(session, text = '') {
    clearTimeout(timer);
    room = null;
    replace(session.solo);
    controls();
    show(text);
    notice.hidden = true;
  }
  async function enter(mode, id, login) {
    if (room || !account()) return;
    const user = account(),
      solo = getGame();
    const session = {
      mode,
      id,
      login,
      user,
      solo,
      token: crypto.randomUUID(),
      revision: -1,
      sequence: 0,
      queue: [],
      ready: false,
      playing: false,
      contact: 0,
      leaving: true,
    };
    room = session;
    controls();
    show('Подключение…');
    try {
      if (!(await saveSolo())) throw Error('Сначала сохраните личную смену.');
      if (session !== room || user !== account()) return;
      if (mode === 'host') {
        const world = captureGame(solo);
        if (world.phase === 'lost') throw Error('Начните новую смену перед созданием карты.');
        world.phase = 'playing';
        world.sleep = null;
        const data = await roomRequest(session, { op: 'open', frame: { world, members: {} } });
        if (session !== room) return;
        session.host = hostWorld(data.frame);
        session.revision = data.revision;
        session.ready = true;
        replace(session.host.game);
      } else {
        const data = await roomRequest(session, {
          op: 'guest',
          revision: -1,
          input: { x: 0, y: 0, commands: [] },
        });
        if (session !== room) return;
        guestFrame(session, data);
      }
      session.contact = performance.now();
      session.leaving = false;
      dialog.close();
      schedule(session);
    } catch (e) {
      if (session === room) restoreSolo(session, e.message);
    }
  }
  async function leave() {
    const session = room;
    if (!session || session.leaving) return;
    session.leaving = true;
    clearTimeout(timer);
    await session.pending;
    try {
      if (session.host)
        await roomRequest(session, {
          op: 'close',
          revision: session.revision,
          frame: session.host.snapshot(),
        });
      else await roomRequest(session, { op: 'depart' });
      if (room === session) {
        restoreSolo(session);
        dialog.close();
      }
    } catch (e) {
      if (room === session) {
        show(e.message);
        session.leaving = false;
        schedule(session);
      }
    }
  }
  function suspend() {
    if (room && !room.leaving) {
      const data = payload(room, { owner: room.user.id, op: room.host ? 'pause' : 'depart' });
      fetch('./api/room', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
        keepalive: true,
      }).catch(() => {});
    }
  }
  byId('coop-button').onclick = () => {
    controls();
    dialog.showModal();
    void list();
  };
  byId('coop-done').onclick = () => dialog.close();
  byId('coop-create').onclick = () => enter('host', account().id, account().login);
  byId('coop-leave').onclick = leave;
  byId('coop-invite').onsubmit = async (event) => {
    event.preventDefault();
    if (!room?.host) return;
    const login = byId('coop-login').value.trim();
    if (!login) return;
    try {
      await roomRequest(room, { op: 'invite', login });
      byId('coop-login').value = '';
      byId('invite-feedback').textContent = 'Приглашение отправлено · ' + login;
    } catch (e) {
      byId('invite-feedback').textContent = e.message;
    }
  };
  window.setInterval(() => {
    if (dialog.open && !room) void list();
  }, 4000);
  window.addEventListener('pagehide', suspend);
  return {
    get solo() {
      return room?.solo;
    },
    get active() {
      return Boolean(room);
    },
    get host() {
      return room?.mode === 'host';
    },
    get ready() {
      return (
        !room ||
        (room.ready &&
          !room.leaving &&
          performance.now() - room.contact < 5000 &&
          (room.host || room.playing))
      );
    },
    advance(delta, keys) {
      if (room?.host) room.host.advance(delta, keys);
      else if (room) {
        if (keys.x || keys.y) room.lastMotion = keys;
        const game = getGame();
        if (Number.isInteger(keys.look) && !game.vehicle && !game.sleep && !game.player.climb)
          game.player.heading = keys.look;
        const progress = Math.min(1, (performance.now() - room.received) / 400);
        for (const { actor, x, y, dx, dy } of room.tweens ?? []) {
          actor.x = x + dx * progress;
          actor.y = y + dy * progress;
        }
      }
    },
    leave,
    reset() {
      if (room) {
        suspend();
        clearTimeout(timer);
        room = null;
        controls();
      }
      if (dialog.open) dialog.close();
    },
  };
}
