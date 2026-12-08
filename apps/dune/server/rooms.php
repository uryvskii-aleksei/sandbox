<?php
declare(strict_types=1);

const ROOM_ACTIONS = ['roomInfo','roomOpen','roomSync','roomPoll','roomOrder','roomEnd'];

function roomWorld(stdClass $body): string {
    $raw=$body->raw ?? null;
    if (!is_string($raw) || strlen($raw)>MAX_SAVE) throw new GameError('Карта слишком велика.',400);
    $slot=$body->mode ?? null;
    if (!in_array($slot,['campaign','skirmish'],true)) throw new GameError('Неизвестный режим.',400);
    validateWorld($raw,$slot);
    return $raw;
}

function roomPoint(mixed $p): bool {
    return $p instanceof stdClass && (is_int($p->x ?? null) || is_float($p->x ?? null)) &&
        (is_int($p->y ?? null) || is_float($p->y ?? null)) && $p->x>=0 && $p->x<52 && $p->y>=0 && $p->y<40;
}

function roomOrderValid(mixed $c): bool {
    if (!$c instanceof stdClass) return false;
    $type=$c->type ?? '';
    if ($type==='units') {
        if (!is_array($c->ids ?? null) || !count($c->ids) || count($c->ids)>512) return false;
        foreach ($c->ids as $id) if (!is_int($id) || $id<1) return false;
        if (isset($c->target) && !is_int($c->target)) return false;
        $mode=$c->mode ?? null;
        return in_array($mode,['','move','attack','harvest','return','guard','service'],true)
            && (isset($c->point) ? roomPoint($c->point) : in_array($mode,['return','guard','service'],true));
    }
    if (!is_int($c->id ?? null) || $c->id<1) return false;
    return match ($type) {
        'produce' => is_string($c->kind ?? null) && (bool)preg_match('/^[a-z][a-zA-Z]{1,24}$/D',$c->kind),
        'place' => roomPoint($c->point ?? null) && is_int($c->point->x) && is_int($c->point->y) && is_int($c->serial ?? null),
        'rally' => property_exists($c,'point') && ($c->point===null || roomPoint($c->point)),
        'palace' => roomPoint($c->point ?? null),
        'cancel' => is_int($c->serial ?? null) && $c->serial>=0,
        'repair','deploy','destruct' => true,
        default => false
    };
}

function roomRequest(PDO $db, string $action, ?array $user): never {
    $db->exec('CREATE TABLE IF NOT EXISTS dune_rooms(
        owner INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
        invite TEXT NOT NULL UNIQUE, writer TEXT NOT NULL, raw TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1, frame INTEGER NOT NULL DEFAULT 0, ack INTEGER NOT NULL DEFAULT 0,
        touched INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS dune_orders(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, room INTEGER NOT NULL REFERENCES dune_rooms(owner) ON DELETE CASCADE,
        nonce TEXT NOT NULL, command TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(room,nonce));
        CREATE INDEX IF NOT EXISTS dune_orders_room ON dune_orders(room,seq);');
    $body=input(in_array($action,['roomOpen','roomSync'],true)?2*MAX_SAVE+2048:8192);
    if (in_array($action,['roomInfo','roomOpen','roomSync','roomEnd'],true)) {
        if (!$user || ($body->owner ?? null)!==(int)$user['id']) throw new GameError('Войдите в аккаунт владельца карты.',401);
        $owner=(int)$user['id'];
        if ($action==='roomInfo') reply(['exists'=>(bool)dbQuery($db,'SELECT 1 FROM dune_rooms WHERE owner=?',[$owner])->fetchColumn()]);
        // Блокировка писателя связывает снимок мира с последним выполненным приказом.
        $db->exec('BEGIN IMMEDIATE');
        $room=dbQuery($db,'SELECT * FROM dune_rooms WHERE owner=?',[$owner])->fetch();
        if ($action==='roomOpen') {
            $writer=bin2hex(random_bytes(24));
            if (!$room) {
                $raw=roomWorld($body);
                dbQuery($db,'INSERT INTO dune_rooms(owner,invite,writer,raw,touched) VALUES(?,?,?,?,?)',
                    [$owner,bin2hex(random_bytes(24)),$writer,$raw,time()]);
            } else {
                dbQuery($db,'UPDATE dune_rooms SET writer=?,frame=0,touched=?,paused=0 WHERE owner=?',[$writer,time(),$owner]);
            }
            $row=dbQuery($db,'SELECT raw,rev,ack,invite FROM dune_rooms WHERE owner=?',[$owner])->fetch();
            $db->exec('COMMIT');
            reply($row+['writer'=>$writer]);
        }
        if (!$room || !is_string($body->writer ?? null) || !hash_equals($room['writer'],$body->writer))
            throw new GameError('Управление картой перешло в другую вкладку.',409);
        if ($action==='roomEnd') {
            dbQuery($db,'DELETE FROM dune_rooms WHERE owner=?',[$owner]);
            $db->exec('COMMIT');
            reply(['closed'=>true]);
        }
        if (!is_int($body->frame ?? null) || !is_int($body->ack ?? null) || !is_bool($body->paused ?? null))
            throw new GameError('Некорректная версия карты.',400);
        if ($body->frame>(int)$room['frame']) {
            $raw=roomWorld($body);
            dbQuery($db,'UPDATE dune_rooms SET raw=?,rev=rev+1,frame=?,ack=MAX(ack,?),touched=?,paused=? WHERE owner=?',
                [$raw,$body->frame,$body->ack,time(),(int)$body->paused,$owner]);
            dbQuery($db,'DELETE FROM dune_orders WHERE room=? AND seq<=? AND created<?',[$owner,$body->ack,time()-3600]);
        }
        $orders=dbQuery($db,'SELECT seq,command FROM dune_orders WHERE room=? AND seq>? ORDER BY seq LIMIT 48',
            [$owner,max((int)$room['ack'],$body->ack)])->fetchAll();
        $db->exec('COMMIT');
        reply(['orders'=>array_map(fn($v)=>['seq'=>(int)$v['seq'],'command'=>json_decode($v['command'])],$orders)]);
    }
    $invite=$body->invite ?? '';
    if (!is_string($invite) || !preg_match('/^[a-f0-9]{48}$/D',$invite)) throw new GameError('Некорректная ссылка приглашения.',400);
    if ($action==='roomOrder') $db->exec('BEGIN IMMEDIATE');
    $room=dbQuery($db,'SELECT owner,rev,ack,touched,paused FROM dune_rooms WHERE invite=?',[$invite])->fetch();
    if (!$room) throw new GameError('Эта общая карта закрыта.',404);
    $online=(int)$room['touched']>=time()-10 && !(int)$room['paused'];
    if ($action==='roomPoll') {
        $reply=['rev'=>(int)$room['rev'],'online'=>$online,'ack'=>(int)$room['ack']];
        if (($body->rev ?? null)!==$reply['rev']) {
            // Снимок и его номер читаются одной операцией при параллельном обновлении.
            $row=dbQuery($db,'SELECT rev,raw,ack FROM dune_rooms WHERE invite=?',[$invite])->fetch();
            if (!$row) throw new GameError('Эта общая карта закрыта.',404);
            $reply=array_merge($reply,$row);
        }
        reply($reply);
    }
    $nonce=$body->nonce ?? '';
    if (!is_string($nonce) || !preg_match('/^[a-f0-9-]{36}$/D',$nonce) || !roomOrderValid($body->command ?? null))
        throw new GameError('Некорректный приказ.',400);
    $prior=dbQuery($db,'SELECT seq FROM dune_orders WHERE room=? AND nonce=?',[$room['owner'],$nonce])->fetchColumn();
    if ($prior===false) {
        if (!$online) throw new GameError('Приказы будут доступны, когда владелец вернётся к карте.',409);
        $pending=dbQuery($db,'SELECT COUNT(*) FROM dune_orders WHERE room=? AND seq>?',[$room['owner'],$room['ack']])->fetchColumn();
        if ((int)$pending>=128) throw new GameError('Дождитесь выполнения предыдущих приказов.',429);
        dbQuery($db,'INSERT INTO dune_orders(room,nonce,command,created) VALUES(?,?,?,?)',
            [$room['owner'],$nonce,json_encode($body->command,JSON_THROW_ON_ERROR),time()]);
        $prior=$db->lastInsertId();
    }
    $db->exec('COMMIT');
    reply(['seq'=>(int)$prior]);
}
