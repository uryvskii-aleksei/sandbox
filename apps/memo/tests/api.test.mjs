import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const base = process.env.MEMO_TEST_URL ?? process.env.MIND_ASSISTANT_TEST_URL;
if (!base || !/^http:\/\/127\.0\.0\.1:\d+(?:\/memo|\/mind-assistant)?\/api$/.test(base)) {
  throw new Error('Тестам нужен отдельный локальный API. Запустите npm run test:memo.');
}

function client() {
  let cookie = '';
  let csrf = '';
  return async (route, method = 'GET', body, expected = 200, sendCsrf = true) => {
    const headers = {};
    if (cookie) headers.Cookie = cookie;
    if (sendCsrf) headers['X-CSRF-Token'] = csrf;
    if (body !== undefined && !(body instanceof FormData))
      headers['Content-Type'] = 'application/json';
    const response = await fetch(base + route, {
      method,
      headers,
      body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
    });
    for (const value of response.headers.getSetCookie())
      if (value.startsWith('mind_assistant=')) cookie = value.split(';')[0];
    if (route.startsWith('/media/') && response.ok)
      return Buffer.from(await response.arrayBuffer());
    const result = await response.json();
    assert.equal(response.status, expected, JSON.stringify(result));
    if (result.data?.csrfToken) csrf = result.data.csrfToken;
    assert.equal(result.ok, expected < 400);
    return result.data ?? result.error;
  };
}

const mailContainer = process.env.MEMO_TEST_MAIL_CONTAINER;

async function captureEmailToken(send) {
  const docker = (...args) =>
    execFileSync('docker', ['exec', mailContainer, ...args], { encoding: 'utf8' });
  const files = () =>
    docker('sh', '-c', 'find /tmp/memo-mail -name "*.html" 2>/dev/null || true')
      .trim()
      .split('\n')
      .filter(Boolean);
  const before = new Set(files());
  await send();
  const created = files().filter((path) => !before.has(path));
  assert.equal(created.length, 1);
  const html = docker('cat', created[0]);
  const token = html.match(/\/email-link#token=([a-f0-9]{64})/)?.[1];
  assert.ok(token, 'В тестовом письме должна быть одноразовая ссылка.');
  return token;
}

test(
  'emails grant membership to existing and new accounts with editor rights',
  { skip: !mailContainer },
  async () => {
    const owner = client();
    const existing = client();
    const visitor = client();
    const fresh = client();
    const password = 'testing-only-pass';
    const inviteePassword = 'invitee-testing-only';
    const existingEmail = `editor-${randomUUID()}@example.test`;
    const freshEmail = `new-${randomUUID()}@example.test`;
    await owner('/session');
    await owner('/auth/register', 'POST', {
      email: `owner-${randomUUID()}@example.test`,
      password,
    });
    await existing('/session');
    const registered = await existing('/auth/register', 'POST', { email: existingEmail, password });
    await visitor('/session');
    await fresh('/session');

    const project = await owner('/projects', 'POST', { name: 'Общий проект' }, 201);
    const privateProject = await owner('/projects', 'POST', { name: 'Личный проект' }, 201);
    const route = '/projects/' + project.publicId;
    const card = await owner(route + '/cards', 'POST', { name: 'Запись для команды' }, 201);
    const privateCard = await owner(
      `/projects/${privateProject.id}/cards`,
      'POST',
      { name: 'Личная запись' },
      201,
    );
    await owner('/links', 'PUT', { source: privateCard.id, target: card.id });

    const token = await captureEmailToken(() =>
      owner(route + '/invitations', 'POST', { email: existingEmail }, 201),
    );
    assert.deepEqual(await existing('/projects'), []);
    await visitor('/auth/initial-password', 'POST', { password: inviteePassword }, 401);
    await existing('/auth/initial-password', 'POST', { password: inviteePassword }, 403);
    const accepted = await existing('/auth/redeem-email-link', 'POST', { token });
    assert.deepEqual(accepted.user, registered.user);
    assert.equal(accepted.project, project.publicId);
    assert.equal(accepted.needsPassword, false);
    await existing('/auth/initial-password', 'POST', { password: inviteePassword }, 409);
    assert.deepEqual(
      (await existing('/projects')).map(({ id, access }) => [id, access]),
      [[project.id, 'editor']],
    );
    assert.equal((await owner(route)).access, 'owner');
    assert.equal((await existing('/cards/' + card.publicId)).parent, null);
    assert.deepEqual(await existing('/links'), []);
    await existing('/cards/' + privateCard.publicId, 'GET', undefined, 404);
    await existing(route, 'PATCH', { name: 'Запрещено' }, 403);
    await existing(route, 'DELETE', undefined, 403);
    await existing(route + '/export', 'GET', undefined, 403);
    await existing(
      `/projects/${privateProject.id}/invitations`,
      'POST',
      { email: freshEmail },
      404,
    );

    const latest = await existing('/cards/' + card.publicId);
    const appearance = '/cards/' + card.publicId + '/appearance';
    const react = (account, reaction) => account(appearance, 'PATCH', { reaction });
    assert.equal(latest.lineColor, '#1f408a');
    await existing(
      '/cards/' + privateCard.publicId + '/appearance',
      'PATCH',
      { reaction: 'like' },
      404,
    );
    await existing(appearance, 'PATCH', { lineColor: 'invalid' }, 422);
    await existing(appearance, 'PATCH', { lineColor: '#ffffff', reaction: 'invalid' }, 422);
    assert.equal((await owner('/cards/' + card.id)).lineColor, latest.lineColor);
    await existing(appearance, 'PATCH', { lineColor: '#BF3070', reaction: 'like' });
    assert.deepEqual((await react(existing, 'like')).reactions, {
      like: 1,
      dislike: 0,
      mine: 'like',
    });
    assert.deepEqual((await react(owner, 'dislike')).reactions, {
      like: 1,
      dislike: 1,
      mine: 'dislike',
    });
    const [ratedCard] = await existing(route + '/cards');
    assert.equal(ratedCard.lineColor, '#bf3070');
    assert.equal(ratedCard.reactions.mine, 'like');
    assert.deepEqual((await react(existing, 'dislike')).reactions, {
      like: 0,
      dislike: 2,
      mine: 'dislike',
    });
    assert.deepEqual((await react(owner, null)).reactions, { like: 0, dislike: 1, mine: null });
    assert.equal(
      (await existing('/cards/' + card.id, 'PUT', { ...latest, name: 'Правка участника' })).name,
      'Правка участника',
    );
    const mark = await existing(
      route + '/marks',
      'POST',
      { kind: 'label', at: { x: 5, y: 6 }, text: 'Разметка участника' },
      201,
    );
    assert.equal((await owner(route + '/marks'))[0].id, mark.id);
    assert.equal(
      (await existing('/search?q=' + encodeURIComponent('Правка участника'))).cards[0].id,
      card.id,
    );
    await visitor('/auth/redeem-email-link', 'POST', { token }, 410);
    assert.equal((await visitor('/session')).user, null);

    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=',
      'base64',
    );
    const upload = async (account) => {
      const form = new FormData();
      form.set('file', new Blob([png], { type: 'image/png' }), 'point.png');
      return await account('/media', 'POST', form, 201);
    };
    const ownerMedia = await upload(owner);
    const memberMedia = await upload(existing);
    const mediaRoute = (url) => url.slice(new URL(base).pathname.length);
    await existing(mediaRoute(ownerMedia.url), 'GET', undefined, 404);
    const document = (src) => ({
      type: 'doc',
      content: [{ type: 'memoMedia', attrs: { kind: 'image', src, title: '' } }],
    });
    const unchanged = await existing('/cards/' + card.id);
    await existing(
      '/cards/' + card.id,
      'PUT',
      { ...unchanged, document: document(ownerMedia.url) },
      422,
    );
    await owner('/cards/' + card.id, 'PUT', { ...unchanged, document: document(ownerMedia.url) });
    assert.deepEqual(await existing(mediaRoute(ownerMedia.url)), png);
    const note = await existing(route + '/cards', 'POST', { name: 'Запись участника' }, 201);
    await existing('/cards/' + note.id, 'PUT', { ...note, document: document(memberMedia.url) });
    assert.deepEqual(await owner(mediaRoute(memberMedia.url)), png);
    assert.equal((await owner(route + '/export')).media.length, 2);

    const firstInvite = await captureEmailToken(() =>
      existing(route + '/invitations', 'POST', { email: freshEmail }, 201),
    );
    await existing('/auth/redeem-email-link', 'POST', { token: firstInvite }, 409);
    const joined = await fresh('/auth/redeem-email-link', 'POST', { token: firstInvite });
    assert.equal(joined.user.email, freshEmail);
    assert.equal(joined.project, project.publicId);
    assert.equal(joined.needsPassword, true);
    assert.equal((await fresh(route)).access, 'editor');

    const visitorId = randomUUID();
    const ownerId = randomUUID();
    const memberId = randomUUID();
    const cursor = { x: 110.2, y: -20 };
    assert.deepEqual(
      await existing(route + '/cursors', 'POST', { clientId: memberId, cursor }),
      [],
    );
    const observer = { clientId: ownerId, cursor: null };
    assert.deepEqual(await owner(route + '/cursors', 'POST', observer), [
      { id: memberId, user: registered.user.id, name: existingEmail.split('@')[0], point: cursor },
    ]);
    await owner(route + '/cursors', 'POST', { ...observer, folder: 1 }, 422);
    await visitor(route + '/cursors', 'POST', { clientId: visitorId, cursor }, 401);
    await existing(
      `/projects/${privateProject.id}/cursors`,
      'POST',
      { clientId: memberId, cursor },
      404,
    );
    await existing(route + '/cursors', 'POST', { clientId: memberId, cursor: null });
    assert.deepEqual(await owner(route + '/cursors', 'POST', observer), []);
    const presence = { ...observer, presence: true };
    const idleMember = {
      id: memberId,
      user: registered.user.id,
      name: existingEmail.split('@')[0],
      email: existingEmail,
      point: null,
    };
    await existing(route + '/cursors', 'POST', {
      clientId: memberId,
      presence: true,
      cursor: null,
    });
    assert.deepEqual(await owner(route + '/cursors', 'POST', presence), [idleMember]);
    await existing(route + '/cursors', 'POST', {
      clientId: memberId,
      presence: true,
      cursor,
    });
    assert.deepEqual(await owner(route + '/cursors', 'POST', presence), [
      { ...idleMember, point: cursor },
    ]);
    await existing(route + '/cursors', 'POST', { clientId: memberId, cursor: null });
    assert.deepEqual(await owner(route + '/cursors', 'POST', presence), []);
    await fresh('/auth/logout', 'POST');
    await fresh('/auth/login', 'POST', { email: freshEmail, password: inviteePassword }, 401);
    const login = await captureEmailToken(() =>
      fresh('/auth/email-link', 'POST', { email: freshEmail }),
    );
    const returned = await fresh('/auth/redeem-email-link', 'POST', { token: login });
    assert.deepEqual(returned.user, joined.user);
    assert.equal(returned.needsPassword, true);
    assert.equal((await fresh(route)).access, 'editor');
    await fresh('/auth/initial-password', 'POST', { password: inviteePassword }, 403, false);
    await fresh('/auth/initial-password', 'POST', { password: 'short' }, 422);
    await fresh('/auth/initial-password', 'POST', { password: 'x'.repeat(73) }, 422);
    await fresh('/auth/initial-password', 'POST', { password: 'testing\0only' }, 422);
    await fresh('/auth/initial-password', 'POST', { password: inviteePassword });
    await fresh('/auth/initial-password', 'POST', { password: inviteePassword });
    await fresh('/auth/initial-password', 'POST', { password }, 409);
    assert.equal(
      (await fresh('/auth/redeem-email-link', 'POST', { token: login })).needsPassword,
      false,
    );
    await fresh('/auth/logout', 'POST');
    await fresh('/auth/login', 'POST', { email: freshEmail, password }, 401);
    assert.deepEqual(
      (await fresh('/auth/login', 'POST', { email: freshEmail, password: inviteePassword })).user,
      joined.user,
    );
    assert.equal((await fresh(route)).access, 'editor');
    await owner(route, 'DELETE');
    await fresh('/cards/' + card.publicId + '?includeDeleted=1', 'GET', undefined, 404);
    await owner(route + '/restore', 'POST', {});

    await existing('/auth/logout', 'POST');
    await existing('/auth/login', 'POST', { email: existingEmail, password });
    await existing(route, 'GET', undefined, 404);
  },
);

test('guest transfer is private, preserves a complete board and deduplicates retries', async () => {
  const owner = client();
  const guest = client();
  const outsider = client();
  const payload = {
    name: 'Гостевое полотно',
    requestId: randomUUID(),
    cards: [
      {
        id: 9,
        name: 'Начало',
        lineColor: '#298d8b',
        reaction: 'like',
        coordinates: { x: 50, y: 60 },
        size: { width: 280, height: 70 },
      },
      {
        id: 2,
        name: 'Первое\nНазвание',
        coordinates: { x: 71, y: 32 },
        size: { width: 230, height: 75 },
        autoHeight: false,
        document: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Черновик записи' }] }],
        },
      },
    ],
    links: [{ source: 9, target: 2, label: 'Тема' }],
    marks: [{ kind: 'square', at: { x: 1, y: 2 }, end: { x: 31, y: 32 }, text: 'Фигура' }],
  };
  await guest('/session');
  await guest('/projects/import-guest', 'POST', payload, 401);
  for (const account of [owner, outsider]) {
    await account('/session');
    await account('/auth/register', 'POST', {
      email: `guest-${randomUUID()}@example.test`,
      password: 'Synthetic-guest-board-2026',
    });
  }
  await owner('/projects/import-guest', 'POST', payload, 403, false);
  const imported = await owner('/projects/import-guest', 'POST', payload, 201);
  assert.deepEqual(await owner('/projects/import-guest', 'POST', payload, 201), imported);
  await owner('/projects/import-guest', 'POST', { ...payload, name: 'Другой запрос' }, 409);
  assert.equal((await owner('/projects')).filter(({ name }) => name === payload.name).length, 1);
  assert.deepEqual(await outsider('/projects'), []);
  await outsider('/projects/' + imported.publicId, 'GET', undefined, 404);
  const board = '/projects/' + imported.id;
  const entries = await owner(board + '/cards');
  assert.equal(entries.length, 2);
  const source = entries.find(({ id }) => id === imported.cardIds[9]);
  const target = entries.find(({ id }) => id === imported.cardIds[2]);
  assert.equal(source.name, payload.cards[0].name);
  assert.equal(source.lineColor, payload.cards[0].lineColor);
  assert.deepEqual(source.reactions, { like: 1, dislike: 0, mine: 'like' });
  assert.equal(target.name, payload.cards[1].name);
  assert.equal(target.parent, source.id);
  assert.equal(target.autoHeight, false);
  assert.deepEqual(target.size, payload.cards[1].size);
  assert.deepEqual(target.document, payload.cards[1].document);
  assert(
    (await owner('/links')).some(
      (link) => link.source === source.id && link.target === target.id && link.label === 'Тема',
    ),
  );
  assert.deepEqual(
    (await owner(board + '/marks')).map(({ id, ...mark }) => mark),
    payload.marks,
  );

  const bad = {
    ...payload,
    requestId: randomUUID(),
    name: 'Ошибочный перенос',
    marks: [{ ...payload.marks[0], folder: 100 }],
  };
  await owner('/projects/import-guest', 'POST', bad, 422);
  assert.equal(
    (await owner('/projects')).some(({ name }) => name === bad.name),
    false,
  );
  const removedShape = {
    ...payload,
    requestId: randomUUID(),
    name: 'Перенос круга',
    marks: [{ ...payload.marks[0], kind: 'circle' }],
  };
  await owner('/projects/import-guest', 'POST', removedShape, 422);
  assert.ok(!(await owner('/projects')).some(({ name }) => name === removedShape.name));
  const cycle = {
    ...bad,
    marks: [],
    links: [...payload.links, { source: 2, target: 9, label: '' }],
  };
  await owner('/projects/import-guest', 'POST', cycle, 422);
  assert.equal(
    (await owner('/projects')).some(({ name }) => name === cycle.name),
    false,
  );
});

test('projects are ordered by saved edits and retries create one project', async () => {
  const owner = client();
  await owner('/session');
  await owner('/auth/register', 'POST', {
    email: `project-order-${randomUUID()}@example.test`,
    password: 'Synthetic-password-2026',
  });
  const create = (body) => owner('/projects', 'POST', body, 201);
  const first = await create({ name: 'Первый' });
  const note = await owner(`/projects/${first.id}/cards`, 'POST', { name: 'Запись' }, 201);
  const newProject = { name: 'Второй', template: 'tasks', requestId: randomUUID() };
  const second = await create(newProject);
  assert.deepEqual(await create(newProject), second);
  const order = async () =>
    (await owner('/projects')).filter((project) => !project.inbox).map((project) => project.id);

  assert.deepEqual(await order(), [second.id, first.id]);
  await owner(`/cards/${note.id}/visit`, 'POST', {});
  assert.deepEqual(await order(), [second.id, first.id]);

  await owner(`/cards/${note.id}`, 'PUT', {
    ...note,
    name: 'Изменённая запись',
    requestId: randomUUID(),
  });
  assert.deepEqual(await order(), [first.id, second.id]);

  await owner(`/projects/${second.id}`, 'PATCH', { name: 'Изменённый проект' });
  assert.deepEqual(await order(), [second.id, first.id]);

  await owner(
    `/projects/${first.id}/marks`,
    'POST',
    { kind: 'label', text: 'Разметка на полотне', at: { x: 80, y: 80 } },
    201,
  );
  assert.deepEqual(await order(), [first.id, second.id]);
});

test('folder and legacy data writes are rejected while copying records preserves documents', async () => {
  const owner = client();
  await owner('/session');
  await owner('/auth/register', 'POST', {
    email: `structure-${randomUUID()}@example.test`,
    password: 'Synthetic-board-2026',
  });
  const project = await owner('/projects', 'POST', { name: 'Доска' }, 201);
  const board = '/projects/' + project.id;
  const capture = (data, status = 201) =>
    owner('/capture', 'POST', { project: project.id, ...data }, status);
  const record = await capture({ name: 'Запись', text: 'Первая строка\nВторая строка' });
  assert.equal(record.document.content[0].type, 'memoSection');
  assert.equal(record.document.content[0].content[0].content[1].type, 'hardBreak');
  await capture({ name: 'Папка', kind: 'folder' }, 422);
  await capture({ name: 'В папке', folder: record.id }, 422);
  await capture({ name: 'Старая запись', content: [{ name: 'Архив' }] }, 422);
  await owner(board + '/folders', 'GET', undefined, 404);
  await owner(board + '/cards?folder=' + record.id, 'GET', undefined, 422);
  await owner(board + '/cards', 'POST', { name: 'Папка', kind: 'folder' }, 422);
  await owner('/cards/' + record.id, 'PUT', { ...record, content: [{ name: 'Архив' }] }, 422);
  const coordinates = { x: 350, y: 350 };
  const copy = { requestId: randomUUID(), project: project.id, coordinates };
  const route = '/cards/' + record.id + '/copy';
  await owner('/cards/' + record.id + '/appearance', 'PATCH', {
    lineColor: '#aa3311',
    reaction: 'dislike',
  });
  await owner(route, 'POST', { ...copy, folder: record.id }, 422);
  const copied = await owner(route, 'POST', copy, 201);
  assert.notEqual(copied.id, record.id);
  assert.equal(copied.lineColor, '#aa3311');
  assert.deepEqual(copied.reactions, { like: 0, dislike: 0, mine: null });
  assert.deepEqual(copied.document, record.document);
  assert.deepEqual(copied.coordinates, coordinates);
  assert.deepEqual(await owner(route, 'POST', copy, 201), copied);
  assert.equal((await owner(board + '/cards')).length, 2);
});

test('moving cards and marks preserves their arrangement and rejects obsolete folder destinations', async () => {
  const owner = client();
  const outsider = client();
  for (const account of [owner, outsider]) {
    await account('/session');
    await account('/auth/register', 'POST', {
      email: `move-${randomUUID()}@example.test`,
      password: 'Synthetic-move-2026',
    });
  }
  const project = await owner('/projects', 'POST', { name: 'Полотно' }, 201);
  const board = '/projects/' + project.id;
  const a = await owner(
    board + '/cards',
    'POST',
    { name: 'Первая', coordinates: { x: 30, y: 80 } },
    201,
  );
  const b = await owner(
    board + '/cards',
    'POST',
    { name: 'Вторая', coordinates: { x: 300, y: 160 } },
    201,
  );
  await owner('/links', 'PUT', { source: a.id, target: b.id });
  const cards = await owner(board + '/cards');
  const mark = await owner(
    board + '/marks',
    'POST',
    { kind: 'line', at: { x: 15, y: 20 }, end: { x: 50, y: 30 } },
    201,
  );
  const move = {
    requestId: randomUUID(),
    cards: cards.map(({ id, version }) => ({ id, version })),
    marks: [mark.id],
    offset: { x: -20, y: 60 },
  };
  await outsider(board + '/move-selection', 'POST', move, 404);
  await owner(board + '/move-selection', 'POST', { ...move, destination: a.id }, 422);
  const moved = await owner(board + '/move-selection', 'POST', move);
  assert.deepEqual(await owner(board + '/move-selection', 'POST', move), moved);
  assert.deepEqual(
    moved.cards.map(({ coordinates }) => coordinates),
    [
      { x: 10, y: 140 },
      { x: 280, y: 220 },
    ],
  );
  assert.deepEqual(moved.marks[0].at, { x: -5, y: 80 });
  assert.deepEqual(moved.marks[0].end, { x: 30, y: 90 });
  assert.equal(moved.cards[1].parent, a.id);
  await owner(board + '/move-selection', 'POST', { ...move, requestId: randomUUID() }, 409);
});

test('visual documents and all types of board marks persist on the project canvas', async () => {
  const owner = client();
  const outsider = client();
  for (const signIn of [owner, outsider]) {
    await signIn('/session');
    await signIn('/auth/register', 'POST', {
      email: `board-${randomUUID()}@example.test`,
      password: 'Synthetic-password-2026',
    });
  }
  const project = await owner('/projects', 'POST', { name: 'Доска проверки' }, 201);
  const board = `/projects/${project.id}`;
  const card = await owner(
    '/capture',
    'POST',
    {
      project: project.id,
      name: 'Запись с архивом',
      text: 'Архивный маркер',
    },
    201,
  );
  const route = `/cards/${card.id}`;
  const name = 'Визуальный маркер';
  const document = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: name, marks: [{ type: 'bold' }] }] },
      {
        type: 'memoMedia',
        attrs: { kind: 'image', src: 'https://example.test/memo.png', title: 'Фото' },
      },
    ],
  };
  const edited = await owner(route, 'PUT', { ...card, document });
  assert.deepEqual(edited.document, document);
  assert.equal('content' in edited, false);
  assert.deepEqual(
    (await owner('/search?q=' + encodeURIComponent(name))).cards.map((item) => item.id),
    [card.id],
  );
  assert.deepEqual((await owner('/search?q=' + encodeURIComponent('Архивный маркер'))).cards, []);
  const invalid = structuredClone(document);
  invalid.content[1].attrs.src = 'javascript:alert(1)';
  await owner(route, 'PUT', { ...edited, document: invalid }, 422);
  const size = { width: 480, height: 256 };
  await owner(route + '/position', 'PATCH', { ...edited, size: { ...size, width: 1 } }, 422);
  const resized = await owner(route + '/position', 'PATCH', { ...edited, size });
  assert.deepEqual(resized.size, size);
  assert.deepEqual(resized.document, document);
  const at = { x: 40, y: 80 };
  const end = { x: 40, y: 600 };
  const proposal = { kind: 'label', at, text: 'Хорошо', requestId: randomUUID() };
  const label = await owner(board + '/marks', 'POST', proposal, 201);
  assert.deepEqual(await owner(board + '/marks', 'POST', proposal, 201), label);
  const line = await owner(board + '/marks', 'POST', { kind: 'line', at, end }, 201);
  await outsider(board + '/marks', 'GET', undefined, 404);
  await outsider(`/marks/${line.id}`, 'PATCH', { at }, 404);
  const labelAt = { x: -44, y: 98 };
  const newEnd = { x: 100, y: 620 };
  const updatedLabel = await owner(`/marks/${label.id}`, 'PATCH', {
    at: labelAt,
    text: 'Отлично',
    scale: 1.65,
  });
  const updatedLine = await owner(`/marks/${line.id}`, 'PATCH', { end: newEnd });
  await owner(`/marks/${line.id}`, 'PATCH', { end: at }, 422);
  await owner(`/marks/${line.id}`, 'PATCH', { text: 'Подпись линии' }, 422);
  assert.deepEqual(updatedLabel, { ...label, at: labelAt, text: 'Отлично', scale: 1.65 });
  assert.deepEqual(updatedLine, { ...line, end: newEnd });
  assert.deepEqual(await owner(board + '/marks'), [updatedLabel, updatedLine]);
  const exported = await owner(board + '/export');
  assert.deepEqual(exported.marks, [updatedLabel, updatedLine]);
  assert.deepEqual(exported.cards.find((item) => item.id === card.id).document, document);
  const sections = {
    type: 'doc',
    content: [
      {
        type: 'memoSection',
        attrs: { id: 'intro', title: 'Новый заголовок' },
        content: document.content,
      },
      { type: 'memoSection', attrs: { id: 'next', title: '' }, content: [{ type: 'paragraph' }] },
    ],
  };
  const withSections = await owner(route, 'PUT', { ...resized, document: sections });
  assert.deepEqual(withSections.document, sections);
  assert.deepEqual(
    (await owner('/search?q=' + encodeURIComponent('Новый заголовок'))).cards.map(
      (item) => item.id,
    ),
    [card.id],
  );
  const duplicate = structuredClone(sections);
  duplicate.content[1].attrs.id = 'intro';
  await owner(route, 'PUT', { ...withSections, document: duplicate }, 422);
  await owner(`/marks/${line.id}`, 'DELETE');
  assert.deepEqual(await owner(board + '/marks'), [updatedLabel]);
  const rectangle = await owner(
    board + '/marks',
    'POST',
    { kind: 'square', at, end: newEnd, text: 'Скопированная фигура' },
    201,
  );
  assert.deepEqual(rectangle.end, newEnd);
  assert.equal(rectangle.text, 'Скопированная фигура');
  await owner(`/marks/${rectangle.id}`, 'PATCH', { end }, 422);
  await owner(`/marks/${rectangle.id}`, 'DELETE');
  const figureEnd = { x: 120, y: 160 };
  await owner(board + '/marks', 'POST', { kind: 'circle', at, end: figureEnd }, 422);
  await owner(board + '/marks', 'POST', { kind: 'square', at, end }, 422);
  const figure = await owner(board + '/marks', 'POST', { kind: 'square', at, end: figureEnd }, 201);
  const figureRoute = `/marks/${figure.id}`;
  const corner = { x: -80, y: -60 };
  await owner(figureRoute, 'PATCH', { end }, 422);
  await outsider(figureRoute, 'PATCH', { text: 'Чужая фигура' }, 404);
  const named = await owner(figureRoute, 'PATCH', { text: '  Область задач  ' });
  assert.deepEqual(named, { ...figure, text: 'Область задач' });
  await owner(figureRoute, 'PATCH', { text: 'x'.repeat(129) }, 422);
  const movedFigure = { ...named, at: corner };
  assert.deepEqual(await owner(figureRoute, 'PATCH', { at: corner }), movedFigure);
  assert.deepEqual(await owner(board + '/marks'), [updatedLabel, movedFigure]);
  assert.ok(
    (await owner(board + '/export')).marks.some(
      (mark) => mark.id === figure.id && mark.text === named.text,
    ),
  );
  assert.deepEqual(await owner(figureRoute, 'PATCH', { text: '' }), { ...figure, at: corner });
  await owner(figureRoute, 'DELETE');
  const strokeBody = {
    kind: 'stroke',
    at,
    end: { x: 120, y: 160 },
    points: [
      { x: 0, y: 0 },
      { x: 0.5, y: 1 },
      { x: 1, y: 0 },
    ],
    requestId: randomUUID(),
  };
  await owner(
    board + '/marks',
    'POST',
    {
      ...strokeBody,
      requestId: randomUUID(),
      points: [
        { x: -1, y: 0 },
        { x: 1, y: 0 },
      ],
    },
    422,
  );
  const stroke = await owner(board + '/marks', 'POST', strokeBody, 201);
  assert.deepEqual(await owner(board + '/marks', 'POST', strokeBody, 201), stroke);
  assert.deepEqual(stroke.points, strokeBody.points);
  const movedStroke = await owner(`/marks/${stroke.id}`, 'PATCH', {
    at: { x: 60, y: 90 },
    end: { x: 140, y: 170 },
  });
  assert.deepEqual(movedStroke.points, stroke.points);
  assert.deepEqual(await owner(board + '/marks'), [updatedLabel, movedStroke]);
  await owner(`/marks/${stroke.id}`, 'DELETE');

  const file = new FormData();
  file.set('kind', 'file');
  const bytes = '<b>Тестовое вложение</b>';
  file.set('file', new Blob([bytes], { type: 'text/html' }), 'attachment.html');
  const { url } = await owner('/media', 'POST', file, 201);
  const attachmentRoute = url.slice(url.indexOf('/media/'));
  const typed = {
    type: 'doc',
    content: [
      { type: 'memoDate', attrs: { value: '2028-02-29' } },
      { type: 'memoLink', attrs: { href: 'https://example.test/' } },
      { type: 'memoMedia', attrs: { kind: 'file', title: 'Файл', src: url } },
    ],
  };
  const withTyped = await owner(route, 'PUT', { ...withSections, document: typed });
  assert.deepEqual((await owner(route)).document, typed);
  assert.deepEqual(await owner(attachmentRoute), Buffer.from(bytes));
  await outsider(attachmentRoute, 'GET', undefined, 404);
  const impossibleDate = structuredClone(typed);
  impossibleDate.content[0].attrs.value = '2027-02-29';
  await owner(route, 'PUT', { ...withTyped, document: impossibleDate }, 422);
  const archived = {
    type: 'doc',
    content: [{ type: 'memoPopover', attrs: { value: 'Старый поповер' } }],
  };
  await owner(route, 'PUT', { ...withTyped, document: archived }, 422);
  const group = { cards: [card.id], marks: [label.id], requestId: randomUUID() };
  await owner(board + '/trash-selection', 'POST', { ...group, marks: [999999] }, 404);
  await owner(route);
  assert.deepEqual(await owner(board + '/marks'), [updatedLabel]);
  await owner(board + '/trash-selection', 'POST', group);
  await owner(board + '/trash-selection', 'POST', group);
  await owner(route, 'GET', undefined, 404);
  assert.deepEqual(await owner(board + '/marks'), []);
});

test('accounts isolate projects, cards and media, persist nested edits and reject stale/invalid writes', async () => {
  const a = client();
  const b = client();
  const anonymous = client();
  await anonymous('/session');
  await anonymous('/projects', 'GET', undefined, 401);
  await a('/session');
  await b('/session');
  const email = `a-${randomUUID()}@example.test`;
  const password = 'Synthetic-password-2026';
  await a('/auth/register', 'POST', { email, password }, 403, false);
  await a('/auth/register', 'POST', { email, password }, 200);
  await b('/auth/register', 'POST', { email: `b-${randomUUID()}@example.test`, password });
  const project = await a('/projects', 'POST', { name: 'Проверка идей' }, 201);
  await b(`/projects/${project.id}/cards`, 'GET', undefined, 404);
  await b(`/projects/${project.id}`, 'DELETE', undefined, 404);
  await a(`/projects/${project.id}`, 'PATCH', { name: 'Сохранённый проект' });
  let card = await a(
    `/projects/${project.id}/cards`,
    'POST',
    { name: 'Корень', coordinates: { x: 100, y: 200 } },
    201,
  );
  const child = await a(
    `/projects/${project.id}/cards`,
    'POST',
    { name: 'Потомок', parent: card.id },
    201,
  );
  const other = await b('/projects', 'POST', { name: 'Чужой проект' }, 201);
  const foreign = await b(`/projects/${other.id}/cards`, 'POST', { name: 'Чужая карточка' }, 201);
  await a(`/cards/${card.id}`, 'PUT', { ...card, parent: foreign.id }, 422);
  await a(`/cards/${card.id}`, 'PUT', { ...card, parent: child.id }, 422);
  await b(`/cards/${card.id}`, 'PUT', card, 404);
  const materials = {
    type: 'memoSection',
    attrs: { id: 'materials', title: 'Материалы' },
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Текст записи' }] },
      { type: 'memoLink', attrs: { href: 'https://example.com/' } },
      { type: 'memoDate', attrs: { value: '2028-02-29' } },
      {
        type: 'memoMedia',
        attrs: { kind: 'image', src: 'https://example.com/image.png', title: '' },
      },
    ],
  };
  const notes = {
    type: 'memoSection',
    attrs: { id: 'notes', title: 'Ещё блок' },
    content: [{ type: 'paragraph' }],
  };
  const document = { type: 'doc', content: [materials, notes] };
  card = await a(`/cards/${card.id}`, 'PUT', { ...card, name: 'Содержание', document });
  assert.deepEqual(card.document, document);
  const old = structuredClone(card);
  card = await a(`/cards/${card.id}/position`, 'PATCH', {
    version: card.version,
    coordinates: { x: -20.5, y: 350 },
  });
  await a(`/cards/${card.id}`, 'PUT', old, 409);
  assert.equal(card.coordinates.x, -20.5);
  const corrupt = structuredClone(card);
  corrupt.name = 'Не должно сохраниться';
  corrupt.document.content[1].attrs.id = 'materials';
  await a(`/cards/${card.id}`, 'PUT', corrupt, 422);
  let saved = (await a(`/projects/${project.id}/cards`)).find((item) => item.id === card.id);
  assert.equal(saved.name, card.name);
  assert.equal(saved.version, card.version);
  const reordered = {
    ...saved,
    document: { ...document, content: [...document.content].reverse() },
  };
  card = await a(`/cards/${card.id}`, 'PUT', reordered);
  assert.deepEqual(card.document, reordered.document);
  const invalid = structuredClone(card);
  invalid.document.content[1].content[1].attrs.href = 'javascript:alert(1)';
  await a(`/cards/${card.id}`, 'PUT', invalid, 422);
  for (const url of [
    'http://127.0.0.1/',
    'http://169.254.169.254/',
    'file:///etc/passwd',
    'http://localhost/',
    'http://example.com:8080/',
  ]) {
    await a('/preview', 'POST', { url }, 422);
  }
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=',
    'base64',
  );
  const form = new FormData();
  form.set('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
  const media = await a('/media', 'POST', form, 201);
  const mediaRoute = media.url.slice(new URL(base).pathname.length);
  assert.deepEqual(await a(mediaRoute), png);
  await b(mediaRoute, 'GET', undefined, 404);
  const wrong = new FormData();
  wrong.set('file', new Blob(['<?php echo 1;']), 'x.php');
  await a('/media', 'POST', wrong, 422);
  await a('/auth/logout', 'POST', {});
  await a('/projects', 'GET', undefined, 401);
  await a('/auth/login', 'POST', { email, password: 'Wrong-password' }, 401);
  await a('/auth/login', 'POST', { email, password });
  saved = (await a(`/projects/${project.id}/cards`)).find((item) => item.id === card.id);
  assert.deepEqual(saved, card);
  await a(`/cards/${card.id}`, 'DELETE');
  const remaining = await a(`/projects/${project.id}/cards`);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].parent, null);
  await a(`/projects/${project.id}`, 'DELETE');
  assert.deepEqual(await a('/projects'), []);
  await a(`/cards/${child.id}`, 'DELETE', undefined, 404);
});

test('Memo graphs preserve multiple parents, reject cycles and isolate cross-project links', async () => {
  const a = client();
  const b = client();
  for (const request of [a, b]) {
    await request('/session');
    await request('/auth/register', 'POST', {
      email: `graph-${randomUUID()}@example.test`,
      password: 'Synthetic-password-2026',
    });
  }
  const project = await a('/projects', 'POST', { name: 'Семья', template: 'family' }, 201);
  const cards = await a(`/projects/${project.id}/cards`);
  assert.equal(cards.length, 3);
  const [p1, p2, child] = cards;
  let links = await a('/links');
  assert.equal(links.filter((link) => link.target === child.id).length, 2);
  const relation = { source: p1.id, target: child.id, label: 'Родитель' };
  const beforeLink = await a(`/cards/${child.id}`);
  await a('/links', 'PUT', relation);
  await a(`/cards/${child.id}`, 'PUT', beforeLink, 409);
  await a('/links', 'PUT', relation);
  assert.equal((await a('/links')).length, 2, 'retry must not duplicate an edge');
  await a('/links', 'PUT', { source: child.id, target: p1.id }, 422);
  await a('/links', 'PUT', { source: p1.id, target: p1.id }, 422);
  await a('/links', 'PUT', {
    source: p1.id,
    target: p2.id,
    label: 'Родство',
  });
  const other = await a('/projects', 'POST', { name: 'Конспект', template: 'outline' }, 201);
  const otherCards = await a(`/projects/${other.id}/cards`);
  await a('/links', 'PUT', {
    source: child.id,
    target: otherCards[0].id,
    label: 'Продолжение',
  });
  const foreignProject = await b('/projects', 'POST', { name: 'Чужое' }, 201);
  const foreign = await b(
    `/projects/${foreignProject.id}/cards`,
    'POST',
    { name: 'Чужая запись' },
    201,
  );
  await a('/links', 'PUT', { source: p1.id, target: foreign.id }, 404);
  await b('/links', 'DELETE', relation, 404);
  assert.deepEqual(await b('/links'), []);
  await b(`/cards/${p1.id}`, 'GET', undefined, 404);
  await b(`/projects/${project.id}/export`, 'GET', undefined, 404);
  await a(`/cards/${child.id}`, 'DELETE');
  await b(`/cards/${child.id}?includeDeleted=1`, 'GET', undefined, 404);
  assert.equal((await a(`/cards/${child.id}?includeDeleted=1`)).id, child.id);
  links = await a('/links');
  assert.ok(links.every((link) => link.source !== child.id && link.target !== child.id));
  await a(
    '/links',
    'PUT',
    { source: otherCards[0].id, target: p1.id },
    422,
    'cycle through trash is still a cycle',
  );
  await b(`/cards/${child.id}/restore`, 'POST', {}, 404);
  await a(`/cards/${child.id}/restore`, 'POST', {});
  assert.equal((await a('/links')).filter((link) => link.target === child.id).length, 2);
  await a('/links', 'DELETE', relation);
  assert.equal((await a(`/cards/${child.id}`)).parent, p2.id);
  await a('/links', 'DELETE', relation);
  const stale = await a(`/cards/${child.id}`);
  const moved = await a(`/cards/${child.id}/move`, 'POST', {
    project: other.id,
    version: stale.version,
  });
  assert.equal(moved.project, other.id);
  const descendant = await a(
    '/capture',
    'POST',
    {
      requestId: randomUUID(),
      project: other.id,
      parent: child.id,
      name: 'После переноса',
      text: 'Потомок карточки с межпроектными предками',
    },
    201,
  );
  assert.ok(
    (await a('/links')).some((link) => link.source === child.id && link.target === descendant.id),
  );
  await a(
    `/projects/${other.id}/cards`,
    'POST',
    { name: 'Совместимый потомок', parent: child.id },
    201,
  );
  await a(`/cards/${child.id}/move`, 'POST', { project: project.id, version: stale.version }, 409);
  assert.ok((await a('/links')).some((link) => link.source === p2.id && link.target === child.id));
  await a(`/projects/${project.id}`, 'DELETE');
  await a(`/cards/${p1.id}`, 'GET', undefined, 404);
  await a('/links', 'PUT', { source: p1.id, target: child.id }, 404);
  await b(`/projects/${project.id}/restore`, 'POST', {}, 404);
  await a(`/projects/${project.id}/restore`, 'POST', {});
  assert.ok((await a('/links')).some((link) => link.source === p2.id && link.target === child.id));
});

test('link rewiring is atomic, preserves labels and deduplicates a lost response', async () => {
  const a = client();
  const b = client();
  for (const request of [a, b]) {
    await request('/session');
    await request('/auth/register', 'POST', {
      email: `rewire-${randomUUID()}@example.test`,
      password: 'Synthetic-password-2026',
    });
  }
  const project = await a('/projects', 'POST', { name: 'Переназначение связей' }, 201);
  const other = await a('/projects', 'POST', { name: 'Другой собственный проект' }, 201);
  const cards = [];
  for (const name of ['Источник', 'Прежняя цель', 'Новая цель', 'Потомок', 'Предок', 'В корзине']) {
    cards.push(await a(`/projects/${project.id}/cards`, 'POST', { name }, 201));
  }
  const [source, target, nextTarget, descendant, ancestor, deleted] = cards;
  const nextSource = await a(
    `/projects/${other.id}/cards`,
    'POST',
    { name: 'Новый источник' },
    201,
  );
  const foreignProject = await b('/projects', 'POST', { name: 'Чужие связи' }, 201);
  const foreignSource = await b(
    `/projects/${foreignProject.id}/cards`,
    'POST',
    { name: 'Чужой источник' },
    201,
  );
  const foreignTarget = await b(
    `/projects/${foreignProject.id}/cards`,
    'POST',
    { name: 'Чужая цель' },
    201,
  );
  await b('/links', 'PUT', {
    source: foreignSource.id,
    target: foreignTarget.id,
    label: 'Чужая подпись',
  });
  await a('/links', 'PUT', { source: source.id, target: target.id, label: 'Сохранённая подпись' });
  await a('/links', 'PUT', { source: nextTarget.id, target: descendant.id });
  await a('/links', 'PUT', { source: ancestor.id, target: nextSource.id });
  await a(`/cards/${deleted.id}`, 'DELETE');
  const state = async () => ({
    links: await a('/links'),
    cards: await Promise.all(
      [...cards, nextSource].map((card) => a(`/cards/${card.id}?includeDeleted=1`)),
    ),
    foreign: await b('/links'),
  });
  const targetAttempt = {
    requestId: randomUUID(),
    source: source.id,
    target: target.id,
    newSource: source.id,
    newTarget: nextTarget.id,
  };
  const beforeTarget = await a(`/cards/${target.id}`);
  const rewiredTarget = await a('/links', 'PATCH', targetAttempt);
  assert.equal(rewiredTarget.label, 'Сохранённая подпись');
  assert.equal(rewiredTarget.source, source.id);
  assert.equal(rewiredTarget.target, nextTarget.id);
  const targetState = await state();
  assert.equal((await a(`/cards/${target.id}`)).parent, null);
  assert.equal((await a(`/cards/${nextTarget.id}`)).parent, source.id);
  await a(`/cards/${target.id}`, 'PUT', beforeTarget, 409);
  assert.deepEqual(await a('/links', 'PATCH', targetAttempt), rewiredTarget);
  assert.deepEqual(await state(), targetState, 'retry must not alter card versions or graph');
  await a('/links', 'PATCH', { ...targetAttempt, newTarget: descendant.id }, 409);

  const sourceAttempt = {
    requestId: randomUUID(),
    source: source.id,
    target: nextTarget.id,
    newSource: nextSource.id,
    newTarget: nextTarget.id,
  };
  const rewiredSource = await a('/links', 'PATCH', sourceAttempt);
  assert.equal(rewiredSource.label, 'Сохранённая подпись');
  assert.equal(rewiredSource.sourceProject, other.id);
  assert.equal(rewiredSource.targetProject, project.id);
  assert.equal((await a(`/cards/${nextTarget.id}`)).parent, nextSource.id);
  const sourceState = await state();
  assert.deepEqual(await a('/links', 'PATCH', sourceAttempt), rewiredSource);
  assert.deepEqual(await a('/links', 'PATCH', targetAttempt), rewiredTarget);
  assert.deepEqual(await state(), sourceState, 'an older receipt must not move the edge back');

  const current = { source: nextSource.id, target: nextTarget.id };
  const valid = { ...current, newSource: nextSource.id, newTarget: nextTarget.id };
  await a('/links', 'PUT', { source: source.id, target: nextTarget.id, label: 'Другая подпись' });
  const duplicate = { ...valid, requestId: randomUUID(), newSource: source.id };
  const failures = [
    [{ ...valid }, 422],
    [{ ...valid, requestId: 'short' }, 422],
    [{ ...valid, requestId: randomUUID(), newTarget: nextSource.id }, 422],
    [{ ...valid, requestId: randomUUID(), newSource: descendant.id }, 422],
    [{ ...valid, requestId: randomUUID(), newTarget: ancestor.id }, 422],
    [{ ...valid, requestId: randomUUID(), newSource: foreignSource.id }, 404],
    [{ ...valid, requestId: randomUUID(), newTarget: foreignTarget.id }, 404],
    [{ ...valid, requestId: randomUUID(), newTarget: deleted.id }, 404],
    [{ ...valid, requestId: randomUUID(), source: source.id, target: target.id }, 404],
    [
      { ...valid, requestId: randomUUID(), source: foreignSource.id, target: foreignTarget.id },
      404,
    ],
    [duplicate, 409],
  ];
  for (const [body, status] of failures) {
    const before = await state();
    await a('/links', 'PATCH', body, status);
    assert.deepEqual(
      await state(),
      before,
      `failed HTTP ${status} must retain both pairs and cards`,
    );
  }
  await a('/links', 'DELETE', { source: source.id, target: nextTarget.id });
  const afterConflict = await a('/links', 'PATCH', duplicate);
  assert.equal(
    afterConflict.label,
    'Сохранённая подпись',
    'a failed conflict must not leave a receipt',
  );
  assert.equal(afterConflict.source, source.id);
  const reversed = await a('/links', 'PATCH', {
    requestId: randomUUID(),
    source: source.id,
    target: nextTarget.id,
    newSource: nextTarget.id,
    newTarget: source.id,
  });
  assert.equal(reversed.label, 'Сохранённая подпись');
  assert.equal(reversed.source, nextTarget.id);
  assert.equal(reversed.target, source.id, 'cycle validation must remove the old pair first');
});

test('capture and autosave deduplicate a lost response, retain trash, search content and export media', async () => {
  const a = client();
  await a('/session');
  await a('/auth/register', 'POST', {
    email: `capture-${randomUUID()}@example.test`,
    password: 'Synthetic-password-2026',
  });
  const capture = {
    requestId: randomUUID(),
    text: 'Очень важная мысль\nСинтетический уникальный фрагмент 100%_!',
  };
  const first = await a('/capture', 'POST', capture, 201);
  assert.deepEqual(await a('/capture', 'POST', capture, 201), first);
  await a('/capture', 'POST', { ...capture, text: 'Другое содержимое' }, 409);
  const second = await a('/capture', 'POST', { requestId: randomUUID(), text: 'Ещё мысль' }, 201);
  assert.equal(second.project, first.project, 'all captures use one inbox');
  const inbox = (await a('/projects')).find((item) => item.inbox);
  assert.equal(inbox.cards, 2);
  await a(`/projects/${inbox.id}`, 'DELETE', undefined, 422);
  let search = await a(`/search?q=${encodeURIComponent('100%_!')}`);
  assert.deepEqual(
    search.cards.map((item) => item.id),
    [first.id],
  );
  assert.equal(search.hasMore, false);
  const attempt = {
    ...first,
    requestId: randomUUID(),
    document: {
      type: 'doc',
      content: [
        {
          type: 'memoSection',
          attrs: { id: 'note', title: 'Блок' },
          content: [
            { type: 'paragraph', content: [{ type: 'text', text: 'Результат автосохранения' }] },
          ],
        },
      ],
    },
  };
  const { publicId, ...legacyAttempt } = attempt;
  const saved = await a(`/cards/${first.id}`, 'PUT', legacyAttempt);
  assert.equal(saved.publicId, publicId);
  assert.deepEqual(await a(`/cards/${publicId}`, 'PUT', attempt), saved);
  await a(`/cards/${first.id}`, 'PUT', { ...attempt, name: 'Другой запрос' }, 409);
  await a(`/cards/${first.id}`, 'PUT', { ...first, requestId: randomUUID() }, 409);
  const invalid = {
    ...saved,
    requestId: randomUUID(),
    name: 'Откат транзакции',
    document: { type: 'doc', content: [{ type: 'memoDate', attrs: { value: 'не дата' } }] },
  };
  await a(`/cards/${first.id}`, 'PUT', invalid, 422);
  assert.equal((await a(`/cards/${first.id}`)).name, saved.name);
  const retried = await a(`/cards/${first.id}`, 'PUT', { ...invalid, document: saved.document });
  await a(`/cards/${first.id}`, 'PUT', attempt, 409);
  assert.equal(retried.name, 'Откат транзакции', 'rolled back operations must not leave a receipt');
  await a(`/cards/${first.id}/metadata`, 'POST', { pinned: true });
  assert.equal((await a('/search?filter=pinned')).cards[0].id, first.id);
  await a(`/cards/${first.id}/visit`, 'POST', {});
  assert.equal((await a('/search?filter=recent')).cards[0].id, first.id);
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1sAAAAASUVORK5CYII=',
    'base64',
  );
  const form = new FormData();
  form.set('file', new Blob([png], { type: 'image/png' }), 'pixel.png');
  const media = await a('/media', 'POST', form, 201);
  const current = await a(`/cards/${first.id}`);
  await a(`/cards/${first.id}`, 'PUT', {
    ...current,
    document: {
      type: 'doc',
      content: [
        ...current.document.content,
        {
          type: 'memoSection',
          attrs: { id: 'media', title: '' },
          content: [{ type: 'memoMedia', attrs: { kind: 'image', src: media.url, title: '' } }],
        },
      ],
    },
  });
  const exported = await a(`/projects/${inbox.id}/export`);
  assert.equal(exported.format, 'memo-project');
  assert.equal(exported.version, 1);
  assert.equal(exported.cards.length, 2);
  assert.deepEqual(Buffer.from(exported.media[0].base64, 'base64'), png);
  await a(`/cards/${first.id}`, 'DELETE');
  assert.equal((await a('/search?filter=pinned')).cards.length, 0);
  assert.equal((await a('/trash')).cards[0].id, first.id);
  assert.equal((await a(`/projects/${inbox.id}/export`)).cards.length, 1);
  await a(`/cards/${first.id}/restore`, 'POST', {});
  const restored = await a(`/cards/${first.id}`);
  assert.equal(restored.pinned, true);
  assert.equal(restored.document.content.length, 2);
  const retro = await a('/projects', 'POST', { name: 'Ретро', template: 'retro' }, 201);
  const retroCards = await a(`/projects/${retro.id}/cards`);
  const frames = await a(`/projects/${retro.id}/marks`);
  assert.deepEqual(
    frames.map(({ kind, text }) => [kind, text]),
    [
      ['square', 'Ретро'],
      ['square', 'Плохо'],
      ['square', 'Хорошо'],
      ['square', 'Что будем делать?'],
    ],
  );
  const [frame, left, right, actions] = frames;
  const contains = (outer, at, end) =>
    at.x >= outer.at.x && at.y >= outer.at.y && end.x <= outer.end.x && end.y <= outer.end.y;
  assert.ok([left, right, actions].every((section) => contains(frame, section.at, section.end)));
  assert.equal(left.at.y, right.at.y);
  assert.ok(left.end.x < right.at.x && actions.at.y > Math.max(left.end.y, right.end.y));
  assert.equal(actions.at.x, left.at.x);
  assert.equal(actions.end.x, right.end.x);
  assert.equal(retroCards.length, 4);
  for (const [section, expected] of [
    [left, 1],
    [right, 2],
    [actions, 1],
  ]) {
    assert.equal(
      retroCards.filter(({ coordinates, size }) =>
        contains(section, coordinates, {
          x: coordinates.x + size.width,
          y: coordinates.y + size.height,
        }),
      ).length,
      expected,
    );
  }
  const tasks = await a('/projects', 'POST', { name: 'Задачи', template: 'tasks' }, 201);
  assert.equal((await a(`/projects/${tasks.id}/cards`)).length, 3);
  const taskMarks = await a(`/projects/${tasks.id}/marks`);
  assert.deepEqual(
    taskMarks.filter((mark) => mark.kind === 'label').map((mark) => mark.text),
    ['Сделать', 'В работе', 'Готово'],
  );
  assert.equal(
    taskMarks.filter((mark) => mark.kind === 'line' && mark.at.x === mark.end.x).length,
    2,
  );
  await a('/projects', 'POST', { name: 'Некорректно', template: 'missing' }, 422);
  const layout = await a('/projects', 'POST', { name: 'Расстояния между записями' }, 201);
  const captureNext = () =>
    a('/capture', 'POST', { project: layout.id, requestId: randomUUID(), text: 'Запись' }, 201);
  const firstInLayout = await captureNext();
  assert.deepEqual(firstInLayout.size, { width: 188, height: 94 });
  const secondInLayout = await captureNext();
  await captureNext();
  const nextRow = await captureNext();
  assert.equal(
    secondInLayout.coordinates.x - firstInLayout.coordinates.x - firstInLayout.size.width,
    198,
  );
  assert.equal(nextRow.coordinates.x, firstInLayout.coordinates.x);
  assert.equal(
    nextRow.coordinates.y - firstInLayout.coordinates.y - firstInLayout.size.height,
    291,
  );
  await a(
    '/capture',
    'POST',
    { requestId: randomUUID(), text: 'У границы', coordinates: { x: 99920, y: 80 } },
    201,
  );
  const afterBoundary = await a(
    '/capture',
    'POST',
    { requestId: randomUUID(), text: 'Свободная позиция' },
    201,
  );
  assert.ok(
    Math.abs(afterBoundary.coordinates.x) <= 100000 &&
      Math.abs(afterBoundary.coordinates.y) <= 100000,
  );
});
