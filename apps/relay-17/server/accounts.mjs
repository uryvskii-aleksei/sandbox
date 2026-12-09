import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { chmodSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { installRooms } from './rooms.mjs';
import { restoreGame } from '../site/save-game.mjs';

const derive = promisify(scrypt);
const apiPrefix = (pathname) =>
  pathname.startsWith('/relay-17/api/') ? '/relay-17/api/' : '/quarantine/api/';
const cookieName = (request) => `relay17_session_${request.headers.host.split(':')[1] ?? '80'}`;
const sessionSeconds = 30 * 24 * 60 * 60;
const writerId = /^[\da-f-]{36}$/i;
const loopbackHost = /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/i;
const tokenHash = (token) => createHash('sha256').update(token).digest('hex');

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function send(response, status, body, headers = {}) {
  response
    .writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    })
    .end(JSON.stringify(body));
}

async function readJson(request, limit = 512 * 1024) {
  if (request.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new RequestError(415, 'Отправьте запрос в формате JSON.');
  }
  if (Number(request.headers['content-length']) > limit) {
    request.resume();
    throw new RequestError(413, 'Запрос слишком большой.');
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > limit) {
      request.resume();
      throw new RequestError(413, 'Запрос слишком большой.');
    }
    chunks.push(chunk);
  }
  try {
    const result = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error();
    return result;
  } catch {
    throw new RequestError(400, 'Не удалось прочитать запрос.');
  }
}

function completedTime(save) {
  try {
    const game = restoreGame(save);
    return game.phase === 'lost' ? game.elapsed : null;
  } catch {
    throw new RequestError(400, 'Сохранение повреждено или несовместимо.');
  }
}

function registrationSave(guest, now) {
  if (guest === undefined) return [null, null, null];
  const best = guest?.bestSurvival ?? null;
  if (!guest || (best !== null && (!Number.isFinite(best) || best < 0))) {
    throw new RequestError(400, 'Неверные данные гостевой смены.');
  }
  const completed = completedTime(guest.save);
  return [
    JSON.stringify(guest.save),
    now,
    completed === null ? best : Math.max(completed, best ?? 0),
  ];
}

function sessionHash(request) {
  const name = cookieName(request);
  const cookie = request.headers.cookie
    ?.split(';')
    .map((value) => value.trim())
    .find((value) => value.startsWith(name + '='));
  const token = cookie?.slice(name.length + 1);
  return token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? tokenHash(token) : '';
}

function sessionCookie(request, token, maxAge) {
  return `${cookieName(request)}=${token}; Path=${apiPrefix(request.url)}; Max-Age=${maxAge}; HttpOnly; SameSite=Strict`;
}

function accountView(row) {
  return {
    account: { id: row.id, login: row.login },
    revision: row.revision,
    savedAt: row.saved_at,
    bestSurvival: row.best_survival,
    save: row.snapshot ? JSON.parse(row.snapshot) : null,
  };
}

export function createAccountApi(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(filename);
  if (filename !== ':memory:') chmodSync(filename, 0o600);
  database.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY,
      login TEXT NOT NULL UNIQUE,
      salt BLOB NOT NULL,
      digest BLOB NOT NULL,
      revision INTEGER NOT NULL DEFAULT 0,
      writer TEXT,
      sequence INTEGER NOT NULL DEFAULT 0,
      snapshot TEXT,
      saved_at INTEGER,
      best_survival REAL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    ) STRICT;
  `);
  database.exec('BEGIN IMMEDIATE');
  if (
    !database
      .prepare('PRAGMA table_info(accounts)')
      .all()
      .some(({ name }) => name === 'best_survival')
  ) {
    database.exec(`
      ALTER TABLE accounts ADD COLUMN best_survival REAL;
      UPDATE accounts SET best_survival = json_extract(snapshot, '$.elapsed')
      WHERE json_extract(snapshot, '$.phase') = 'lost';
    `);
  }
  database.exec('COMMIT');
  const byLogin = database.prepare('SELECT * FROM accounts WHERE login = ?');
  const insertAccount = database.prepare(
    `INSERT INTO accounts (login, salt, digest, snapshot, saved_at, best_survival)
     VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(login) DO NOTHING`,
  );
  const insertSession = database.prepare('INSERT INTO sessions VALUES (?, ?, ?)');
  const deleteSession = database.prepare('DELETE FROM sessions WHERE token = ?');
  const deleteExpired = database.prepare('DELETE FROM sessions WHERE expires_at <= ?');
  const sessionAccount = database.prepare(`
    SELECT accounts.* FROM sessions
    JOIN accounts ON accounts.id = sessions.account_id
    WHERE sessions.token = ? AND sessions.expires_at > ?
  `);
  const updateSave = database.prepare(`
    UPDATE accounts
    SET snapshot = ?, saved_at = ?, writer = ?, sequence = ?, revision = revision + 1,
        best_survival = CASE WHEN ? > coalesce(best_survival, -1) THEN ? ELSE best_survival END
    WHERE id = ?
      AND ((writer = ? AND sequence < ?) OR (writer IS NOT ? AND revision = ?))
    RETURNING revision, saved_at, best_survival
  `);
  const improveRecord = database.prepare(`
    UPDATE accounts SET best_survival = ?
    WHERE id = ? AND ? > coalesce(best_survival, -1)
  `);
  const dummySalt = randomBytes(16);
  const dummyDigest = randomBytes(64);
  let attemptWindow = 0;
  let attempts = 0;

  async function authenticate(request, response, register) {
    const now = Date.now();
    if (now - attemptWindow >= 60_000) {
      attemptWindow = now;
      attempts = 0;
    }
    if (++attempts > 30) throw new RequestError(429, 'Слишком много попыток. Подождите минуту.');
    const input = await readJson(request);
    const login = typeof input.login === 'string' ? input.login.trim().toLowerCase() : '';
    const { password } = input;
    if (!login || typeof password !== 'string' || !password) {
      throw new RequestError(400, 'Введите логин и пароль.');
    }

    let row;
    if (register) {
      const initialSave = registrationSave(input.guest, now);
      const salt = randomBytes(16);
      const digest = await derive(password, salt, 64);
      if (!insertAccount.run(login, salt, digest, ...initialSave).changes) {
        throw new RequestError(409, 'Такой логин уже занят.');
      }
      row = byLogin.get(login);
    } else {
      row = byLogin.get(login);
      const digest = await derive(password, row?.salt ?? dummySalt, 64);
      if (!timingSafeEqual(digest, row?.digest ?? dummyDigest) || !row) {
        throw new RequestError(401, 'Неверный логин или пароль.');
      }
    }

    const token = randomBytes(32).toString('base64url');
    deleteExpired.run(now);
    insertSession.run(tokenHash(token), row.id, now + sessionSeconds * 1000);
    deleteSession.run(sessionHash(request));
    send(response, register ? 201 : 200, accountView(row), {
      'Set-Cookie': sessionCookie(request, token, sessionSeconds),
    });
  }

  const rooms = installRooms(database, RequestError);

  async function route(request, response, name) {
    const { host, origin } = request.headers;
    if (
      !loopbackHost.test(host ?? '') ||
      (request.method !== 'GET' && origin !== `http://${host}`)
    ) {
      throw new RequestError(403, 'Запрос разрешён только из локальной игры.');
    }
    if (name === 'room' && request.method === 'POST') {
      const account = sessionAccount.get(sessionHash(request), Date.now());
      if (!account) throw new RequestError(401, 'Войдите заново.');
      send(response, 200, rooms(account, await readJson(request, 1024 * 1024)));
    } else if (name === 'session' && request.method === 'GET') {
      const row = sessionAccount.get(sessionHash(request), Date.now());
      send(response, 200, row ? accountView(row) : { account: null });
    } else if (name === 'register' && request.method === 'POST') {
      await authenticate(request, response, true);
    } else if (name === 'login' && request.method === 'POST') {
      await authenticate(request, response, false);
    } else if (name === 'logout' && request.method === 'POST') {
      const token = sessionHash(request);
      const { owner } = await readJson(request, 1024);
      const account = sessionAccount.get(token, Date.now());
      if (account && account.id !== owner)
        throw new RequestError(401, 'Аккаунт сменился. Войдите снова.');
      deleteSession.run(token);
      send(response, 200, { account: null }, { 'Set-Cookie': sessionCookie(request, '', 0) });
    } else if (name === 'save' && request.method === 'PUT') {
      const token = sessionHash(request);
      if (!sessionAccount.get(token, Date.now())) throw new RequestError(401, 'Войдите заново.');
      const { owner, revision, writer, sequence, save } = await readJson(request);
      if (
        !Number.isSafeInteger(revision) ||
        revision < 0 ||
        !Number.isSafeInteger(sequence) ||
        sequence < 1 ||
        typeof writer !== 'string' ||
        !writerId.test(writer)
      ) {
        throw new RequestError(400, 'Неверные данные запроса сохранения.');
      }
      const account = sessionAccount.get(token, Date.now());
      if (!account || account.id !== owner)
        throw new RequestError(401, 'Аккаунт сменился. Войдите снова.');
      if (account.writer === writer && account.sequence >= sequence) {
        send(response, 200, {
          revision: account.revision,
          savedAt: account.saved_at,
          bestSurvival: account.best_survival,
        });
        return;
      }
      const completed = completedTime(save);
      const result = updateSave.get(
        JSON.stringify(save),
        Date.now(),
        writer,
        sequence,
        completed,
        completed,
        account.id,
        writer,
        sequence,
        writer,
        revision,
      );
      if (!result) {
        if (completed !== null) improveRecord.run(completed, account.id, completed);
        throw new RequestError(409, 'Другая вкладка уже сохранила новую версию смены.');
      }
      send(response, 200, {
        revision: result.revision,
        savedAt: result.saved_at,
        bestSurvival: result.best_survival,
      });
    } else {
      throw new RequestError(404, 'Действие недоступно.');
    }
  }

  return {
    handle(request, response, pathname) {
      const prefix = apiPrefix(pathname);
      if (!pathname.startsWith(prefix)) return false;
      route(request, response, pathname.slice(prefix.length)).catch((error) => {
        if (response.headersSent || response.destroyed) return;
        if (error instanceof RequestError) send(response, error.status, { error: error.message });
        else send(response, 500, { error: 'Локальное хранилище временно недоступно.' });
      });
      return true;
    },
    close: () => database.close(),
  };
}
