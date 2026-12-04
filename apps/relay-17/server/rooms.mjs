const lease = 6;
const uuid = (s) => typeof s === 'string' && /^[a-f\d-]{36}$/i.test(s);
export function installRooms(db, ErrorType) {
  db.exec(`CREATE TABLE IF NOT EXISTS rooms (
    owner INTEGER PRIMARY KEY REFERENCES accounts(id), frame TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
    controller TEXT NOT NULL, seen INTEGER NOT NULL, playing INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS room_members (
    room INTEGER NOT NULL REFERENCES rooms(owner), member INTEGER NOT NULL REFERENCES accounts(id),
    input TEXT, seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room,member));`);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const fail = (code, text) => {
    throw new ErrorType(code, text);
  };
  return (account, body) => {
    const { owner, op, room, token, revision, frame, input } = body;
    if (owner !== account.id) fail(401, 'Аккаунт сменился.');
    const now = Math.floor(Date.now() / 1000);
    if (op === 'list')
      return {
        rooms: all(
          'SELECT r.owner,a.login FROM room_members m JOIN rooms r ON r.owner=m.room JOIN accounts a ON a.id=r.owner WHERE m.member=? ORDER BY a.login',
          owner,
        ),
      };
    if (!Number.isSafeInteger(room) || !uuid(token)) fail(400, 'Неверные данные комнаты.');
    db.exec('BEGIN IMMEDIATE');
    try {
      let state = get('SELECT * FROM rooms WHERE owner=?', room);
      let result = {};
      if (op === 'open' && room === owner) {
        if (!frame?.world || !frame.members) fail(400, 'Нет состояния карты.');
        if (state && state.controller !== token && state.seen > now - lease)
          fail(409, 'Карта открыта в другой вкладке.');
        if (state && JSON.parse(state.frame).world.phase === 'lost')
          run(
            'UPDATE rooms SET frame=?,revision=revision+1 WHERE owner=?',
            JSON.stringify(frame),
            owner,
          );
        run(
          `INSERT INTO rooms(owner,frame,controller,seen) VALUES(?,?,?,?)
          ON CONFLICT(owner) DO UPDATE SET controller=excluded.controller,seen=excluded.seen,playing=0`,
          owner,
          JSON.stringify(frame),
          token,
          now,
        );
        state = get('SELECT frame,revision FROM rooms WHERE owner=?', owner);
        result = { frame: JSON.parse(state.frame), revision: state.revision };
      } else if (!state) fail(404, 'Карта недоступна.');
      else if (op === 'depart') {
        run(
          "UPDATE room_members SET seen=0,input=NULL WHERE room=? AND member=? AND json_extract(input,'$.token')=?",
          room,
          owner,
          token,
        );
      } else if (op === 'guest') {
        const seat = get('SELECT * FROM room_members WHERE room=? AND member=?', room, owner);
        if (!seat) fail(403, 'Нужно приглашение владельца.');
        if (
          !input ||
          !Array.isArray(input.commands) ||
          input.commands.length > 24 ||
          JSON.stringify(input).length > 16000
        )
          fail(400, 'Неверные команды.');
        if (seat.input && seat.seen > now - lease && JSON.parse(seat.input).token !== token)
          fail(409, 'Персонаж уже в другой вкладке.');
        run(
          'UPDATE room_members SET input=?,seen=? WHERE room=? AND member=?',
          JSON.stringify({ ...input, token }),
          now,
          room,
          owner,
        );
        result = {
          revision: state.revision,
          playing: Boolean(state.playing && state.seen > now - lease),
        };
        if (revision !== state.revision) result.frame = JSON.parse(state.frame);
      } else if (room !== owner || state.controller !== token)
        fail(403, 'Управление картой недоступно.');
      else if (op === 'invite') {
        const invitee =
          typeof body.login === 'string' &&
          get('SELECT id FROM accounts WHERE login=?', body.login.trim().toLowerCase());
        if (!invitee || invitee.id === owner) fail(400, 'Укажите логин другого игрока.');
        if (
          !get('SELECT 1 FROM room_members WHERE room=? AND member=?', room, invitee.id) &&
          get('SELECT COUNT(*) AS n FROM room_members WHERE room=?', room).n >= 3
        )
          fail(409, 'На карте уже четыре места.');
        run('INSERT OR IGNORE INTO room_members(room,member) VALUES(?,?)', room, invitee.id);
      } else if (op === 'pause') {
        run("UPDATE rooms SET playing=0,seen=0,controller='' WHERE owner=?", owner);
      } else if (op === 'publish' || op === 'close') {
        if (!frame?.world || !frame.members || !Number.isSafeInteger(revision))
          fail(400, 'Неверное состояние карты.');
        if (revision === state.revision)
          run(
            'UPDATE rooms SET frame=?,revision=revision+1,seen=?,playing=?,controller=? WHERE owner=?',
            JSON.stringify(frame),
            op === 'close' ? 0 : now,
            Number(op === 'publish' && body.playing === true),
            op === 'close' ? '' : token,
            room,
          );
        else if (revision !== state.revision - 1) fail(409, 'Версия карты изменилась.');
        result = {
          revision: get('SELECT revision FROM rooms WHERE owner=?', room).revision,
          peers: all(
            'SELECT m.member AS id,a.login,m.input FROM room_members m JOIN accounts a ON a.id=m.member WHERE m.room=? AND m.seen>?',
            room,
            now - lease,
          ).map((p) => ({ ...p, input: JSON.parse(p.input) })),
        };
      } else fail(400, 'Неизвестное действие.');
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
}
