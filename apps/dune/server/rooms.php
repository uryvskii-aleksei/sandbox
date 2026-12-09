<?php
declare(strict_types=1);

require_once __DIR__.'/lobby.php';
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
        (is_int($p->y ?? null) || is_float($p->y ?? null)) && $p->x>=0 && $p->x<144 && $p->y>=0 && $p->y<108;
}

function roomOrderValid(mixed $c): bool {
    if (!$c instanceof stdClass) return false;
    $type=$c->type ?? '';
    if ($type==='units') {
        if (!is_array($c->ids ?? null) || !count($c->ids) || count($c->ids)>512) return false;
        foreach ($c->ids as $id) if (!is_int($id) || $id<1) return false;
        if (isset($c->target) && !is_int($c->target)) return false;
        $mode=$c->mode ?? null;
        return in_array($mode,['','move','attack','harvest','return','guard','service','scout'],true)
            && (isset($c->point) ? roomPoint($c->point) : in_array($mode,['return','guard','service','scout'],true));
    }
    if (!is_int($c->id ?? null) || $c->id<1) return false;
    return match ($type) {
        'produce' => is_string($c->kind ?? null) && (bool)preg_match('/^[a-z][a-zA-Z]{1,24}$/D',$c->kind),
        'place' => roomPoint($c->point ?? null) && is_int($c->point->x) && is_int($c->point->y) && is_int($c->serial ?? null),
        'rally' => property_exists($c,'point') && ($c->point===null || roomPoint($c->point)),
        'palace' => roomPoint($c->point ?? null),
        'cancel' => is_int($c->serial ?? null) && $c->serial>=0,
        'repair','sell','deploy','destruct' => true,
        default => false
    };
}

function roomTables(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS dune_rooms(
        owner INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
        invite TEXT NOT NULL UNIQUE, writer TEXT NOT NULL, raw TEXT NOT NULL,
        rev INTEGER NOT NULL DEFAULT 1, frame INTEGER NOT NULL DEFAULT 0, ack INTEGER NOT NULL DEFAULT 0,
        touched INTEGER NOT NULL, paused INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS dune_orders(
        seq INTEGER PRIMARY KEY AUTOINCREMENT, room INTEGER NOT NULL REFERENCES dune_rooms(owner) ON DELETE CASCADE,
        nonce TEXT NOT NULL, command TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(room,nonce));
        CREATE INDEX IF NOT EXISTS dune_orders_room ON dune_orders(room,seq);');
}

function seatWorld(string $raw,string $side): string{
    $s=json_decode($raw);$p=$s->pilots->$side??null;if(!$p)throw new GameError('Место недоступно.',409);
    $host=$s->house;
    $s->opponents=array_values(array_filter(array_merge([$host],$s->opponents),fn($v)=>$v!==$side));$s->opponent=$s->opponents[0];
    $s->status=$s->status==='playing'?'playing':(array_filter($s->winners??[],fn($h)=>$side===$h || (!empty($s->teams->$side)&&$s->teams->$side===($s->teams->$h??null)))?'won':'lost');
    foreach(['house','credits','reserve','earned','home','seen','log'] as $key)$s->$key=$p->$key;
    $s->camera=$p->home;$s->groups=(object)[];$s->rivalCredits=(object)array_fill_keys($s->opponents,0);$s->enemyCredits=0;
    $visible=fn($x,$y)=>!empty($s->seen[(int)floor($y)*$s->width+(int)floor($x)]);
    $s->objects=array_values(array_filter($s->objects,fn($e)=>$e->house===$side||$visible($e->x+$e->w/2,$e->y+$e->h/2)));
    foreach($s->objects as $e){
        if($e->house===$side)continue;
        if(in_array($e->kind,['light','heavy','airfield'],true) && !empty($e->job))$e->working=true;
        $e->path=[];$e->job=null;$e->queue=[];unset($e->completed,$e->rally,$e->dest);
    }
    foreach($s->seen as $i=>$seen)if(!$seen){$s->cells[$i]='sand';$s->spice[$i]=0;$s->slabs[$i]=false;}
    $s->deliveries=array_values(array_filter($s->deliveries,fn($d)=>$d->house===$side));
    $s->effects=array_values(array_filter($s->effects,fn($f)=>$visible($f->a->x,$f->a->y)&&$visible($f->b->x,$f->b->y)));
    if($s->worm && !$visible($s->worm->x,$s->worm->y))$s->worm=null;
    unset($s->pilots,$s->ai,$s->enemySites);return json_encode($s,JSON_THROW_ON_ERROR);
}

function roomRequest(PDO $db, string $action, ?array $user): never {
    roomTables($db);lobbyTables($db);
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
                if(dbQuery($db,'SELECT 1 FROM dune_lobbies WHERE owner=?',[$owner])->fetchColumn())throw new GameError('Сначала начните матч в лобби.',409);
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
            dbQuery($db,'DELETE FROM dune_lobbies WHERE owner=?',[$owner]);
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
        reply(['orders'=>array_map(function($v){$c=json_decode($v['command']);return isset($c->actor,$c->order)?['seq'=>(int)$v['seq'],'side'=>$c->actor,'command'=>$c->order]:['seq'=>(int)$v['seq'],'command'=>$c];},$orders)]);
    }
    $invite=$body->invite ?? '';
    if (!is_string($invite) || !preg_match('/^[a-f0-9]{48}$/D',$invite)) throw new GameError('Некорректная ссылка приглашения.',400);
    if ($action==='roomOrder') $db->exec('BEGIN IMMEDIATE');
    $room=dbQuery($db,'SELECT owner,rev,ack,touched,paused FROM dune_rooms WHERE invite=?',[$invite])->fetch();
    $seat=null;
    if(!$room){
        $seat=seatByToken($db,$invite);
        if($seat && (int)$seat['status']===3)$room=dbQuery($db,'SELECT owner,rev,ack,touched,paused FROM dune_rooms WHERE owner=?',[$seat['owner']])->fetch();
    }
    if (!$room) throw new GameError('Эта общая карта закрыта.',404);
    $online=(int)$room['touched']>=time()-10 && !(int)$room['paused'];
    if($seat){
        $start=dbQuery($db,'SELECT starts FROM dune_lobbies WHERE owner=?',[$room['owner']])->fetchColumn();
        $online=$online && (int)$start<=(int)floor(microtime(true)*1000);
    }
    if ($action==='roomPoll') {
        $reply=['rev'=>(int)$room['rev'],'online'=>$online,'ack'=>(int)$room['ack']];
        if (($body->rev ?? null)!==$reply['rev']) {
            // Снимок и его номер читаются одной операцией при параллельном обновлении.
            $row=dbQuery($db,'SELECT rev,raw,ack FROM dune_rooms WHERE owner=?',[$room['owner']])->fetch();
            if (!$row) throw new GameError('Эта общая карта закрыта.',404);
            if($seat)$row['raw']=seatWorld($row['raw'],$seat['side']);
            $reply=array_merge($reply,$row);
        }
        reply($reply);
    }
    $nonce=$body->nonce ?? '';
    if (!is_string($nonce) || !preg_match('/^[a-f0-9-]{36}$/D',$nonce) || !roomOrderValid($body->command ?? null))
        throw new GameError('Некорректный приказ.',400);
    $nonce=($seat?$seat['side'].':':'').$nonce;
    $prior=dbQuery($db,'SELECT seq FROM dune_orders WHERE room=? AND nonce=?',[$room['owner'],$nonce])->fetchColumn();
    if ($prior===false) {
        if (!$online) throw new GameError('Приказы будут доступны, когда владелец вернётся к карте.',409);
        $pending=dbQuery($db,'SELECT COUNT(*) FROM dune_orders WHERE room=? AND seq>?',[$room['owner'],$room['ack']])->fetchColumn();
        if ((int)$pending>=128) throw new GameError('Дождитесь выполнения предыдущих приказов.',429);
        dbQuery($db,'INSERT INTO dune_orders(room,nonce,command,created) VALUES(?,?,?,?)',
            [$room['owner'],$nonce,json_encode($seat?['actor'=>$seat['side'],'order'=>$body->command]:(object)array_diff_key((array)$body->command,['actor'=>1,'order'=>1]),JSON_THROW_ON_ERROR),time()]);
        $prior=$db->lastInsertId();
    }
    $db->exec('COMMIT');
    reply(['seq'=>(int)$prior]);
}
