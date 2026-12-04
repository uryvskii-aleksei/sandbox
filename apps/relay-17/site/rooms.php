<?php
declare(strict_types=1);

function roomAction(PDO $db, array $account, stdClass $b): array
{
    $owner = (int)$account['id'];
    $op = $b->op ?? '';
    $room = $b->room ?? null;
    $token = $b->token ?? '';
    $now = time();
    $liveAfter = $now - 6;
    $db->exec('CREATE TABLE IF NOT EXISTS rooms (
        owner INTEGER PRIMARY KEY REFERENCES accounts(id), frame TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0,
        controller TEXT NOT NULL, seen INTEGER NOT NULL, playing INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS room_members (
        room INTEGER NOT NULL REFERENCES rooms(owner), member INTEGER NOT NULL REFERENCES accounts(id),
        input TEXT, seen INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(room, member))');
    if ($op === 'list') {
        return ['rooms' => query($db, 'SELECT r.owner,a.login FROM room_members m JOIN rooms r ON r.owner=m.room
            JOIN accounts a ON a.id=r.owner WHERE m.member=? ORDER BY a.login', [$owner])->fetchAll()];
    }
    if (!is_int($room) || !is_string($token) || !preg_match('/^[a-f0-9-]{36}$/iD', $token)) {
        throw new RelayRequestError('Неверные данные комнаты.', 400);
    }
    $db->exec('BEGIN IMMEDIATE');
    try {
        $state = query($db, 'SELECT * FROM rooms WHERE owner=?', [$room])->fetch();
        $result = [];
        if ($op === 'open' && $room === $owner) {
            if (!is_object($b->frame->world ?? null) || !is_object($b->frame->members ?? null))
                throw new RelayRequestError('Нет состояния карты.', 400);
            if ($state && $state['controller'] !== $token && $state['seen'] > $liveAfter)
                throw new RelayRequestError('Карта открыта в другой вкладке.', 409);
            if ($state && json_decode($state['frame'])->world->phase === 'lost') {
                query($db,'UPDATE rooms SET frame=?,revision=revision+1 WHERE owner=?',[json_encode($b->frame, JSON_THROW_ON_ERROR),$room]);
            }
            query($db, 'INSERT INTO rooms(owner,frame,controller,seen) VALUES(?,?,?,?)
                ON CONFLICT(owner) DO UPDATE SET controller=excluded.controller,seen=excluded.seen,playing=0',
                [$room,json_encode($b->frame, JSON_THROW_ON_ERROR),$token,$now]);
            $state = query($db,'SELECT frame,revision FROM rooms WHERE owner=?',[$room])->fetch();
            $result = ['frame'=>json_decode($state['frame']), 'revision'=>(int)$state['revision']];
        } elseif (!$state) {
            throw new RelayRequestError('Карта недоступна.',404);
        } elseif ($op === 'depart') {
            query($db,"UPDATE room_members SET seen=0,input=NULL WHERE room=? AND member=? AND json_extract(input,'$.token')=?",[$room,$owner,$token]);
        } elseif ($op === 'guest') {
            $seat = query($db,'SELECT * FROM room_members WHERE room=? AND member=?',[$room,$owner])->fetch();
            if (!$seat) throw new RelayRequestError('Нужно приглашение владельца.',403);
            $input = $b->input ?? null;
            if (!is_object($input) || !is_array($input->commands ?? null) || count($input->commands)>24 ||
                strlen(json_encode($input,JSON_THROW_ON_ERROR))>16000) throw new RelayRequestError('Неверные команды.',400);
            if ($seat['input'] && $seat['seen'] > $liveAfter && json_decode($seat['input'])->token !== $token)
                throw new RelayRequestError('Персонаж уже в другой вкладке.',409);
            $input->token=$token;
            query($db,'UPDATE room_members SET input=?,seen=? WHERE room=? AND member=?',
                [json_encode($input,JSON_THROW_ON_ERROR),$now,$room,$owner]);
            $result=['revision'=>(int)$state['revision'],'playing'=>(bool)($state['playing'] && $state['seen']>$liveAfter)];
            if (($b->revision ?? null)!==(int)$state['revision']) $result['frame']=json_decode($state['frame']);
        } elseif ($room !== $owner || $state['controller'] !== $token) {
            throw new RelayRequestError('Управление картой недоступно.',403);
        } elseif ($op === 'invite') {
            $login = is_string($b->login ?? null) ? mb_strtolower(trim($b->login)) : '';
            $id = query($db,'SELECT id FROM accounts WHERE login=?',[$login])->fetchColumn();
            if (!$id || (int)$id===$owner) throw new RelayRequestError('Укажите логин другого игрока.',400);
            if (!query($db,'SELECT 1 FROM room_members WHERE room=? AND member=?',[$room,$id])->fetchColumn()
                && query($db,'SELECT COUNT(*) FROM room_members WHERE room=?',[$room])->fetchColumn()>=3)
                throw new RelayRequestError('На карте уже четыре места.',409);
            query($db,'INSERT OR IGNORE INTO room_members(room,member) VALUES(?,?)',[$room,$id]);
        } elseif ($op === 'pause') {
            query($db,"UPDATE rooms SET playing=0,seen=0,controller='' WHERE owner=?",[$room]);
        } elseif ($op === 'publish' || $op === 'close') {
            if (!is_object($b->frame->world ?? null) || !is_object($b->frame->members ?? null) || !is_int($b->revision ?? null))
                throw new RelayRequestError('Неверное состояние карты.',400);
            if ($b->revision === (int)$state['revision']) {
                query($db,'UPDATE rooms SET frame=?,revision=revision+1,seen=?,playing=?,controller=? WHERE owner=?',
                    [json_encode($b->frame,JSON_THROW_ON_ERROR),$op==='close'?0:$now,(int)($op==='publish' && ($b->playing ?? null)===true),
                    $op==='close'?'':$token,$room]);
            } elseif ($b->revision !== (int)$state['revision']-1) throw new RelayRequestError('Версия карты изменилась.',409);
            $peers=query($db,'SELECT m.member AS id,a.login,m.input FROM room_members m JOIN accounts a ON a.id=m.member
                WHERE m.room=? AND m.seen>?',[$room,$liveAfter])->fetchAll();
            foreach ($peers as &$peer) $peer['input']=json_decode($peer['input']);
            $result=['revision'=>(int)query($db,'SELECT revision FROM rooms WHERE owner=?',[$room])->fetchColumn(),'peers'=>$peers];
        } else throw new RelayRequestError('Неизвестное действие.',400);
        $db->exec('COMMIT');
        return $result;
    } catch (Throwable $error) {
        $db->exec('ROLLBACK');
        throw $error;
    }
}
