import { houseOrder } from './data.js';
export const slots = [
  'campaign',
  'skirmish',
  ...houseOrder.flatMap((h) => ['campaign-' + h, 'replay-' + h]),
];
const empty = () => ({ rev: 0, raw: null });
const guestKey = (slot) => 'arrakis-' + slot + '-v1';

export async function accountRequest(action, body) {
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch('./api/index.php?action=' + action, {
      method: body ? 'POST' : 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
      ...(body
        ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
        : {}),
    });
    const data = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(data.error || 'Не удалось выполнить запрос.'), {
        status: response.status,
        latest: data.latest,
      });
    return data;
  } catch (e) {
    if (e.status) throw e;
    throw new Error('Нет связи с аккаунтом. Проверьте подключение и повторите.');
  } finally {
    clearTimeout(timer);
  }
}

// Локальный черновик хранит ревизию, с которой началась запись. Сервер сравнивает её отдельно для каждого режима.
export class Progress {
  constructor(storage, request = accountRequest, changed = () => {}) {
    this.storage = storage;
    this.request = request;
    this.changed = changed;
    this.reset();
  }
  reset(data = {}) {
    this.account = data.account || null;
    this.cloud = {};
    this.pending = {};
    this.conflicts = {};
    this.flights = {};
    this.error = '';
    for (const slot of slots) {
      this.cloud[slot] = data.slots?.[slot] || empty();
      if (!this.account) continue;
      let draft;
      try {
        draft = JSON.parse(this.get(this.key(slot)));
      } catch {}
      if (!draft?.raw || !Number.isInteger(draft.rev)) continue;
      this.pending[slot] = draft;
      if (draft.raw === this.cloud[slot].raw) this.ack(slot, draft);
      else if (draft.rev !== this.cloud[slot].rev) this.conflicts[slot] = true;
    }
    this.changed();
  }
  key(slot) {
    return 'arrakis-player-' + this.account.id + '-' + slot;
  }
  get(key) {
    try {
      return this.storage.getItem(key);
    } catch {
      return null;
    }
  }
  guest(slot) {
    return this.get(guestKey(slot));
  }
  read(slot) {
    return this.account ? (this.pending[slot]?.raw ?? this.cloud[slot].raw) : this.guest(slot);
  }
  write(slot, raw, claim = false) {
    if (!this.account) {
      this.storage.setItem(guestKey(slot), raw);
      return;
    }
    if (this.pending[slot]?.raw === raw && !claim) {
      void this.flush(slot);
      return;
    }
    if (!this.pending[slot] && this.cloud[slot].raw === raw) {
      if (claim && this.guest(slot) === raw) this.storage.removeItem(guestKey(slot));
      return;
    }
    const draft = {
      raw,
      rev: this.pending[slot]?.rev ?? this.cloud[slot].rev,
      claim: claim || false,
    };
    this.pending[slot] = draft;
    try {
      this.storage.setItem(this.key(slot), JSON.stringify(draft));
    } finally {
      this.changed();
      void this.flush(slot);
    }
  }
  ack(slot, draft) {
    if (draft.claim && this.guest(slot) === draft.raw) this.storage.removeItem(guestKey(slot));
    if (this.get(this.key(slot)) === JSON.stringify(draft)) this.storage.removeItem(this.key(slot));
    if (this.pending[slot] === draft) delete this.pending[slot];
  }
  flush(slot) {
    if (this.flights[slot]) return this.flights[slot];
    if (!this.account || !this.pending[slot] || this.conflicts[slot]) return Promise.resolve();
    const account = this.account;
    const run = async () => {
      while (this.account === account && this.pending[slot] && !this.conflicts[slot]) {
        const draft = this.pending[slot];
        try {
          const result = await this.request('save', {
            owner: account.id,
            slot,
            raw: draft.raw,
            rev: draft.rev,
          });
          if (this.account !== account) return;
          this.cloud[slot] = { raw: draft.raw, rev: result.rev };
          this.error = '';
          this.ack(slot, draft);
          const next = this.pending[slot];
          if (next) {
            const prev = JSON.stringify(next);
            next.rev = result.rev;
            if (this.get(this.key(slot)) === prev)
              this.storage.setItem(this.key(slot), JSON.stringify(next));
          }
        } catch (e) {
          if (this.account !== account) return;
          if (e.status === 409 && e.latest) {
            this.cloud[slot] = e.latest;
            this.conflicts[slot] = true;
          }
          this.error = e.message;
          break;
        }
      }
    };
    this.flights[slot] = run().finally(() => {
      if (this.account === account) {
        delete this.flights[slot];
        this.changed();
      }
    });
    return this.flights[slot];
  }
  async settle() {
    await Promise.all(slots.map((slot) => this.flush(slot)));
  }
  async resolve(slot, local) {
    const draft = this.pending[slot];
    if (!draft) return;
    delete this.conflicts[slot];
    this.error = '';
    if (local) {
      draft.rev = this.cloud[slot].rev;
      this.storage.setItem(this.key(slot), JSON.stringify(draft));
      await this.flush(slot);
    } else {
      // При выборе серверной партии не присваиваем оставшуюся гостевую копию.
      this.ack(slot, { ...draft, claim: false });
      if (this.get(this.key(slot)) === JSON.stringify(draft))
        this.storage.removeItem(this.key(slot));
      delete this.pending[slot];
    }
    this.changed();
  }
}
