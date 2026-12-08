import test from 'node:test';
import assert from 'node:assert/strict';
import { Progress } from '../site/progress.js';
import { createGame, createSkirmish, restore, tick } from '../site/game.js';
function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, v) => values.set(key, v),
    removeItem: (key) => values.delete(key),
  };
}
const player = { id: 21, login: 'mentat' },
  slot = 'campaign';
test('Кампания старой версии и одиночный матч имеют независимые гостевые слоты', () => {
  const local = storage(),
    p = new Progress(local);
  const old = createGame();
  delete old.mode;
  local.setItem('arrakis-campaign-v1', JSON.stringify(old));
  const solo = createSkirmish('ordos', 'atreides', 485);
  p.write('skirmish', JSON.stringify(solo));
  assert.equal(restore(p.read('campaign')).mode, 'campaign');
  assert.equal(restore(p.read('skirmish')).opponent, 'atreides');
  assert.equal(new Set(solo.objects.map((v) => v.house)).size, 2);
  assert.equal(solo.credits, 2000);
  assert.deepEqual(createSkirmish(solo.house, solo.opponent, solo.seed).cells, solo.cells);
  for (const e of solo.objects) if (e.house !== solo.house && e.w) e.hp = 0;
  tick(solo, 0.1);
  assert.equal(solo.status, 'won');
  assert.equal(solo.mode, 'skirmish');
  assert.throws(() => createSkirmish('ordos', 'ordos'));
});
test('Перенос гостевой партии убирает гостевую копию только после подтверждения записи', async () => {
  const local = storage();
  let done;
  const p = new Progress(local, () => new Promise((r) => (done = r)));
  p.write(slot, 'guest');
  p.reset({ account: player });
  p.write(slot, 'guest', true);
  assert.equal(p.guest(slot), 'guest');
  done({ rev: 1 });
  await p.flush(slot);
  assert.equal(p.guest(slot), null);
  assert.equal(p.read(slot), 'guest');
  p.reset();
  assert.equal(p.read(slot), null);
});
test('Смена версии на другом устройстве сохраняет оба варианта до выбора', async () => {
  const local = storage();
  let requests = 0;
  const p = new Progress(local, async (_, { rev }) => {
    requests++;
    if (rev === 1)
      throw Object.assign(new Error('conflict'), {
        status: 409,
        latest: { raw: 'remote', rev: 2 },
      });
    return { rev: rev + 1 };
  });
  p.reset({ account: player, slots: { campaign: { raw: 'old', rev: 1 } } });
  p.write(slot, 'local');
  await p.flush(slot);
  p.write(slot, 'local-2');
  await p.flush(slot);
  assert.equal(requests, 1);
  assert.equal(p.read(slot), 'local-2');
  assert.equal(p.cloud.campaign.raw, 'remote');
  await p.resolve(slot, true);
  assert.equal(p.cloud.campaign.raw, 'local-2');
  assert.equal(p.pending.campaign, undefined);
});
test('Закрытие страницы с недоставленным сохранением не передаёт партию другому аккаунту', async () => {
  const local = storage(),
    p = new Progress(local, async () => {
      throw new Error('offline');
    });
  p.reset({ account: player });
  p.write(slot, 'draft');
  await p.flush(slot);
  const q = new Progress(local, async () => ({ rev: 1 }));
  q.reset({ account: { id: 22, login: 'other' } });
  assert.equal(q.read(slot), null);
  q.reset({ account: player });
  assert.equal(q.read(slot), 'draft');
  await q.settle();
  assert.equal(q.pending.campaign, undefined);
});
test('Автосохранение во время отправки получает ревизию предыдущей записи', async () => {
  const sends = [];
  const p = new Progress(storage(), (a, data) => new Promise((r) => sends.push({ data, r })));
  p.reset({ account: player });
  p.write(slot, 'one');
  p.write(slot, 'two');
  assert.equal(sends.length, 1);
  sends[0].r({ rev: 1 });
  await new Promise((r) => setImmediate(r));
  assert.equal(sends[1].data.rev, 1);
  sends[1].r({ rev: 2 });
  await p.flush(slot);
  assert.equal(p.cloud.campaign.raw, 'two');
});
