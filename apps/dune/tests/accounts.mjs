import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, cp, rm, readdir, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { assignSides, houseOrder } from '../site/data.js';
import { mapSizes } from '../site/map.js';
import { createGame, createSkirmish, configureMatch, restore } from '../site/game.js';
test('Реальный PHP API: регистрация, две партии, повтор записи, вход с другого устройства и выход', async (t) => {
  let base = process.env.DUNE_TEST_URL,
    mailDir = process.env.DUNE_TEST_MAIL_DIR;
  if (!base) {
    const dir = await mkdtemp(join(tmpdir(), 'dune-api-'));
    const pub = join(dir, 'site');
    mailDir = join(dir, 'data', 'mail');
    await mkdir(join(pub, 'api'), { recursive: true });
    await mkdir(join(dir, 'data'));
    await cp(new URL('../server/', import.meta.url), join(pub, 'api'), { recursive: true });
    const portServer = createServer();
    portServer.listen(0, '127.0.0.1');
    await once(portServer, 'listening');
    const { port } = portServer.address();
    await new Promise((r) => portServer.close(r));
    const child = spawn('php', ['-S', '127.0.0.1:' + port, '-t', pub], {
      env: { ...process.env, DUNE_DATA_DIR: join(dir, 'data') },
      stdio: 'ignore',
    });
    await once(child, 'spawn');
    t.after(async () => {
      const exit = once(child, 'exit');
      child.kill();
      await exit;
      await rm(dir, { recursive: true, force: true });
    });
    base = 'http://127.0.0.1:' + port + '/';
  }
  assert.equal(new URL(base).hostname, '127.0.0.1');
  const api = async (action, body, cookie) => {
    const res = await fetch(new URL('api/index.php?action=' + action, base), {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': 'application/json',
        Origin: new URL(base).origin,
        ...(cookie ? { Cookie: cookie } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    return {
      data: await res.json(),
      status: res.status,
      cookie: res.headers.get('set-cookie')?.split(';')[0],
    };
  };
  let anon;
  for (let i = 0; i < 30; i++) {
    try {
      anon = await api('session');
      break;
    } catch {
      await wait(100);
    }
  }
  assert.equal(anon?.status, 200);
  assert.equal(anon.data.account, null);
  const credentials = { login: 'qa_' + randomUUID().slice(0, 8), password: randomUUID() };
  const reg = await api('register', credentials);
  assert.equal(reg.status, 201);
  const id = reg.data.account.id;
  assert.equal((await api('register', credentials)).status, 409);
  const email = 'qa+' + randomUUID() + '@example.test';
  const mail = await api('register', { login: email, password: 'ю' });
  assert.equal(mail.status, 201);
  assert.equal(
    (await api('login', { login: ' ' + email.toUpperCase() + ' ', password: 'ю' })).data.account.id,
    mail.data.account.id,
  );
  assert.equal((await api('register', { login: email, password: '' })).status, 400);
  assert.equal((await api('register', { login: '  ', password: 'ю' })).status, 400);
  const raw = JSON.stringify(createGame()),
    args = { owner: id, slot: 'campaign', rev: 0, raw };
  assert.equal((await api('save', args, reg.cookie)).data.rev, 1);
  assert.equal((await api('save', args, reg.cookie)).data.rev, 1);
  const replay = JSON.stringify({ ...createGame(), clock: 27 });
  assert.equal(
    (await api('save', { ...args, slot: 'replay-atreides', raw: replay }, reg.cookie)).data.rev,
    1,
  );
  assert.equal(
    (await api('save', { ...args, slot: 'replay-ordos', raw: replay }, reg.cookie)).status,
    400,
  );
  const rivals = assignSides(
    'ecaz',
    Array.from({ length: 11 }, (_, i) => houseOrder[i % 6]),
  );
  const solo = JSON.stringify(createSkirmish('ecaz', rivals, 41, mapSizes[2], 'basin'));
  assert.equal(
    (await api('save', { ...args, slot: 'skirmish', raw: solo }, reg.cookie)).data.rev,
    1,
  );
  assert.equal(
    (await api('login', { ...credentials, password: 'incorrect-password' })).status,
    401,
  );
  const login = await api('login', credentials);
  assert.equal(login.data.slots.campaign.raw, raw);
  assert.equal(login.data.slots['replay-atreides'].raw, replay);
  assert.equal(login.data.slots.skirmish.raw, solo);
  const newer = JSON.stringify({ ...JSON.parse(raw), clock: 42 });
  assert.equal((await api('save', { ...args, rev: 1, raw: newer }, login.cookie)).data.rev, 2);
  const conflict = await api('save', { ...args, rev: 1 }, reg.cookie);
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.latest.raw, newer);
  const other = await api('register', { ...credentials, login: credentials.login + 'x' });
  assert.deepEqual(other.data.slots, {});
  assert.equal((await api('save', args, other.cookie)).status, 401);

  await t.test(
    'Общая карта, вход по ссылке, очередь приказов, переподключение и закрытие',
    async () => {
      const owner = { owner: id };
      assert.equal((await api('roomOpen', { ...owner, mode: 'campaign', raw })).status, 401);
      const opened = await api('roomOpen', { ...owner, mode: 'campaign', raw }, reg.cookie);
      assert.equal(opened.status, 200);
      const { invite, writer } = opened.data;
      assert.equal((await api('roomPoll', { invite })).data.raw, raw);
      assert.equal((await api('roomPoll', { invite, rev: 1 })).data.raw, undefined);
      const command = { type: 'rally', id: 1, point: { x: 49.5, y: 37.5 } },
        nonce = randomUUID();
      const first = await api('roomOrder', { invite, command, nonce });
      assert.equal(first.status, 200);
      assert.equal((await api('roomOrder', { invite, command, nonce })).data.seq, first.data.seq);
      const sell = { type: 'sell', id: 1 };
      const sale = await api('roomOrder', { invite, command: sell, nonce: randomUUID() });
      assert.equal(sale.status, 200);
      assert.equal(
        (await api('roomOrder', { invite, command: { type: 'unknown' }, nonce: randomUUID() }))
          .status,
        400,
      );
      const sync = {
        ...owner,
        writer,
        frame: 1,
        ack: 0,
        paused: false,
        mode: 'campaign',
        raw: newer,
      };
      assert.equal((await api('roomSync', sync, other.cookie)).status, 401);
      assert.deepEqual((await api('roomSync', sync, reg.cookie)).data.orders, [
        { seq: first.data.seq, command },
        { seq: sale.data.seq, command: sell },
      ]);
      assert.equal((await api('roomPoll', { invite })).data.raw, newer);
      assert.equal(
        (await api('roomSync', { ...sync, frame: 2, ack: sale.data.seq, paused: true }, reg.cookie))
          .data.orders.length,
        0,
      );
      assert.equal((await api('roomPoll', { invite })).data.online, false);
      assert.equal((await api('roomOrder', { invite, command, nonce: randomUUID() })).status, 409);
      const again = await api('roomOpen', { ...owner, mode: 'campaign', raw }, login.cookie);
      assert.equal(again.data.raw, newer);
      assert.equal(again.data.invite, invite);
      assert.equal(again.data.ack, sale.data.seq);
      assert.notEqual(again.data.writer, writer);
      assert.equal((await api('roomSync', sync, reg.cookie)).status, 409);
      assert.equal(
        (await api('roomEnd', { ...owner, writer: again.data.writer }, login.cookie)).status,
        200,
      );
      assert.equal((await api('roomPoll', { invite })).status, 404);
      assert.equal((await api('session', null, login.cookie)).data.slots.campaign.rev, 2);
    },
  );
  await t.test(
    'Большую карту с 12 базами можно открыть и передать союзнику приказ у дальнего края',
    async () => {
      const opened = await api('roomOpen', { owner: id, mode: 'skirmish', raw: solo }, reg.cookie);
      assert.equal(opened.status, 200);
      const { invite, writer } = opened.data;
      assert.equal((await api('roomPoll', { invite })).data.raw, solo);
      const rally = (x) =>
        api('roomOrder', {
          invite,
          nonce: randomUUID(),
          command: { type: 'rally', id: 1, point: { x, y: 71 } },
        });
      assert.equal((await rally(94)).status, 200);
      assert.equal((await rally(144)).status, 400);
      assert.equal((await api('roomEnd', { owner: id, writer }, reg.cookie)).status, 200);
    },
  );
  await t.test('Письмо, принятие, общий старт и принадлежность приказа участнику', async (t) => {
    if (!mailDir) return t.skip('Укажите каталог локального почтового ящика DUNE_TEST_MAIL_DIR');
    const to = 'guest-' + randomUUID() + '@example.test';
    const seats = [
      ['ecaz', 'ecaz', 'host', 1],
      ['ecaz', 'ecaz-2', 'human', 1],
      ['vernius', 'vernius', 'ai', 2],
    ].map(([house, side, type, team]) => ({
      house,
      side,
      type,
      team,
      difficulty: 'hard',
      email: type === 'human' ? to : '',
    }));
    const config = { width: 144, landscape: 'belt', seed: 739, seats },
      owner = { owner: id };
    const peaceful = { ...config, seats: seats.map((seat) => ({ ...seat, team: 1 })) };
    const shared = await api('lobbyCreate', { ...owner, config: peaceful }, reg.cookie);
    assert.equal(shared.status, 200);
    assert.equal(
      (await api('lobbyCancel', { ...owner, code: shared.data.code }, reg.cookie)).status,
      200,
    );
    const created = await api('lobbyCreate', { ...owner, config }, reg.cookie);
    assert.equal(created.status, 200);
    const args = { ...owner, code: created.data.code };
    const world = configureMatch(
      createSkirmish('ecaz', ['ecaz-2', 'vernius'], 739, mapSizes[5], 'belt'),
      seats,
    );
    const factory = world.objects.find((e) => e.house === 'ecaz' && e.kind === 'barracks');
    factory.kind = 'light';
    factory.job = { kind: 'trike', paid: 150, progress: 0.5 };
    const start = { ...args, mode: 'skirmish', raw: JSON.stringify(world) };
    assert.equal((await api('lobbyStart', start, reg.cookie)).status, 409);
    assert.equal((await api('lobbySend', { ...args, seat: 1 }, reg.cookie)).status, 200);
    assert.equal((await api('lobbySend', { ...args, seat: 1 }, reg.cookie)).status, 429);
    const mails = await Promise.all(
      (await readdir(mailDir)).map(async (f) =>
        JSON.parse(await readFile(join(mailDir, f), 'utf8')),
      ),
    );
    const ticket = new URLSearchParams(
      new URL(mails.find((m) => m.to === to).url).hash.slice(1),
    ).get('seat');
    const opened = (await api('lobbyState', { ticket })).data;
    assert.equal(opened.config.seats[1].status, 2);
    assert.equal(opened.config.seats[1].email, undefined);
    assert.equal((await api('lobbyAccept', { ticket })).data.config.seats[1].status, 3);
    assert.equal((await api('lobbyState', { ticket })).data.config.seats[1].status, 3);
    const started = await api('lobbyStart', start, reg.cookie);
    assert.equal(started.status, 200);
    assert.ok(started.data.starts > started.data.now);
    assert.equal((await api('lobbyStart', start, reg.cookie)).data.starts, started.data.starts);
    const view = restore((await api('roomPoll', { invite: ticket })).data.raw, { live: true });
    assert.equal(view.house, 'ecaz-2');
    assert.ok(view.objects.some((e) => e.kind === 'yard' && e.house === 'ecaz'));
    assert.ok(!view.objects.some((e) => e.house === 'vernius'));
    assert.ok(!view.pilots);
    const visibleFactory = view.objects.find((e) => e.id === factory.id);
    assert.equal(visibleFactory.working, true);
    assert.equal(visibleFactory.job, null);
    assert.deepEqual(visibleFactory.queue, []);
    const host = (await api('roomOpen', start, reg.cookie)).data;
    const cmd = { type: 'rally', id: 1, point: { x: 142, y: 104 } };
    assert.equal(
      (await api('roomOrder', { invite: ticket, nonce: randomUUID(), command: cmd })).status,
      409,
    );
    await wait(Math.max(0, started.data.starts - Date.now() + 80));
    assert.equal(
      (await api('roomOrder', { invite: ticket, nonce: randomUUID(), command: cmd })).status,
      200,
    );
    const packet = (
      await api(
        'roomSync',
        { ...start, writer: host.writer, frame: 1, ack: 0, paused: false },
        reg.cookie,
      )
    ).data.orders[0];
    assert.equal(packet.side, 'ecaz-2');
    assert.deepEqual(packet.command, cmd);
    await api('roomEnd', { ...owner, writer: host.writer }, reg.cookie);
    assert.equal((await api('lobbyState', { ticket })).status, 404);
  });
  await api('logout', { owner: id }, login.cookie);
  assert.equal((await api('session', null, login.cookie)).data.account, null);
  assert.equal((await api('session', null, reg.cookie)).data.account.id, id);
});
