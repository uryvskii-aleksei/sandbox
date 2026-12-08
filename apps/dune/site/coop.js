import { accountRequest } from './progress.js';
import { restore, note, withPilot } from './game.js';
import { applyCommand } from './commands.js';

function world(raw) {
  const game = restore(raw, { live: true });
  if (!game) throw new Error('Не удалось прочитать общую карту.');
  return game;
}

export class CoOp {
  constructor(hooks) {
    this.hooks = hooks;
    this.room = null;
  }
  async host(owner, game) {
    const data = await accountRequest('roomOpen', {
      owner,
      mode: game.mode,
      raw: JSON.stringify(game),
    });
    this.start(
      { owner, writer: data.writer, invite: data.invite, ack: data.ack, frame: 0, online: true },
      data,
    );
  }
  async join(invite) {
    const data = await accountRequest('roomPoll', { invite });
    this.start({ invite, online: data.online }, data);
  }
  start(r, data) {
    const game = world(data.raw);
    this.room = r;
    r.rev = data.rev;
    r.outbox = [];
    this.hooks.enter(game);
    this.hooks.status();
    this.schedule(r, 0);
  }
  schedule(r, delay) {
    if (this.room !== r || r.leaving) return;
    r.timer = setTimeout(() => {
      r.flight = this.sync(r)
        .catch((err) => this.error(r, err))
        .finally(() => {
          r.flight = null;
          this.schedule(r, r.error ? 1600 : 550);
        });
    }, delay);
  }
  error(r, err) {
    if (this.room !== r) return;
    if (err.status === 404 || (r.writer && [401, 409].includes(err.status))) {
      this.room = null;
      this.hooks.exit(err.message);
    } else {
      r.error = err.message;
      this.hooks.status();
    }
  }
  async publish(r, paused) {
    const s = this.hooks.state();
    const data = await accountRequest('roomSync', {
      owner: r.owner,
      writer: r.writer,
      frame: ++r.frame,
      raw: JSON.stringify(s),
      mode: s.mode,
      ack: r.ack,
      paused,
    });
    if (this.room !== r || paused) return;
    for (const { seq, command, side } of data.orders) {
      if (seq <= r.ack) continue;
      if (!withPilot(s, side ?? s.house, () => applyCommand(s, command)))
        note(s, 'Приказ союзника устарел или недоступен.');
      r.ack = seq;
    }
  }
  async sync(r) {
    if (r.writer) {
      const paused = this.hooks.paused();
      if (!paused || !r.pausedSent) await this.publish(r, paused);
      r.pausedSent = paused;
    } else {
      if (r.outbox.length) {
        const packet = r.outbox[0];
        try {
          await accountRequest('roomOrder', { invite: r.invite, ...packet });
          r.outbox.shift();
        } catch (e) {
          if (!e.status || e.status >= 500) throw e;
          r.outbox.shift();
          this.hooks.notice(e.message);
        }
      }
      const data = await accountRequest('roomPoll', { invite: r.invite, rev: r.rev });
      if (this.room !== r) return;
      r.online = data.online;
      if (data.raw) {
        this.hooks.update(world(data.raw));
        r.rev = data.rev;
      }
    }
    if (this.room === r) {
      r.error = '';
      this.hooks.status();
    }
  }
  order(command) {
    const r = this.room;
    if (!r || r.writer) return applyCommand(this.hooks.state(), command);
    if (!r.online || r.error || r.leaving) {
      this.hooks.notice('Дождитесь связи с владельцем карты.');
      return false;
    }
    r.outbox.push({ nonce: crypto.randomUUID(), command });
    if (!r.flight) {
      clearTimeout(r.timer);
      this.schedule(r, 0);
    }
    return true;
  }
  async leave(end = false) {
    const r = this.room;
    if (!r || r.leaving) return false;
    r.leaving = true;
    clearTimeout(r.timer);
    try {
      await r.flight;
      if (this.room !== r) return false;
      if (r.writer) {
        if (end) await accountRequest('roomEnd', { owner: r.owner, writer: r.writer });
        else await this.publish(r, true);
      } else {
        while (r.outbox.length) {
          const packet = r.outbox[0];
          try {
            await accountRequest('roomOrder', { invite: r.invite, ...packet });
          } catch {
            this.hooks.notice('Связь прервалась до подтверждения приказа.');
            break;
          }
          r.outbox.shift();
        }
      }
      this.room = null;
      return true;
    } catch (e) {
      this.hooks.notice(e.message);
      this.error(r, e);
      return false;
    } finally {
      r.leaving = false;
      this.schedule(r, 650);
    }
  }
}
