<?php
declare(strict_types=1);

const LOBBY_ACTIONS=['lobbyCreate','lobbyState','lobbyAccept','lobbySend','lobbyStart','lobbyCancel'];
function lobbyTables(PDO $db): void {
    $db->exec('CREATE TABLE IF NOT EXISTS dune_lobbies(owner INTEGER PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
        code TEXT UNIQUE NOT NULL, config TEXT NOT NULL, starts INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE IF NOT EXISTS dune_seats(owner INTEGER NOT NULL REFERENCES dune_lobbies(owner) ON DELETE CASCADE,
        seat INTEGER NOT NULL, side TEXT NOT NULL, email TEXT NOT NULL, token TEXT UNIQUE, status INTEGER NOT NULL DEFAULT 0,
        touched INTEGER NOT NULL DEFAULT 0, mailed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,seat));
        CREATE TABLE IF NOT EXISTS dune_mail_limits(bucket TEXT NOT NULL, day INTEGER NOT NULL, total INTEGER NOT NULL,PRIMARY KEY(bucket,day));');
}
function matchConfig(mixed $c): array {
    $houses=['atreides','ordos','harkonnen','corrino','ecaz','vernius'];
    if(!$c instanceof stdClass || !in_array($c->width??0,[52,72,96,112,128,144],true) ||
        !in_array($c->landscape??'',['classic','ridges','basin','islands','belt','passes'],true) ||
        !is_int($c->seed??null) || $c->seed<0 || $c->seed>2147483647 ||
        !is_array($c->seats??null) || count($c->seats)<2 || count($c->seats)>12)throw new GameError('Проверьте настройки карты.',400);
    $counts=[];$seats=[];$emails=[];
    foreach($c->seats as $i=>$p){
        if(!$p instanceof stdClass || !in_array($p->house??null,$houses,true) ||
            !in_array($p->type??null,$i?['ai','human']:['host'],true) ||
            !is_int($p->team??null)||$p->team<0||$p->team>6||
            !in_array($p->difficulty??null,['easy','normal','hard'],true))throw new GameError('Проверьте состав участников.',400);
        $n=$counts[$p->house]=($counts[$p->house]??0)+1;
        $seats[]=['side'=>$p->house.($n>1?"-$n":''),'house'=>$p->house,'type'=>$p->type,'team'=>$p->team,'difficulty'=>$p->difficulty];
        if($p->type==='human'){
            $email=is_string($p->email??null)?strtolower(trim($p->email)):'';
            if(strlen($email)>254 || !filter_var($email,FILTER_VALIDATE_EMAIL) || in_array($email,$emails,true))throw new GameError('Укажите разные действующие адреса для приглашений.',400);
            $emails[$i]=$email;
        }
    }
    if(count(array_unique(array_map(fn($i)=>$seats[$i]['team']?:'seat-'.$i,array_keys($seats))))<2)throw new GameError('Для схватки нужны две противостоящие стороны.',400);
    return [['width'=>$c->width,'landscape'=>$c->landscape,'seed'=>$c->seed,'seats'=>$seats],$emails];
}
function seatByToken(PDO $db,mixed $token): ?array {
    if(!is_string($token)||!preg_match('/^[a-f0-9]{48}$/D',$token))return null;
    return dbQuery($db,'SELECT * FROM dune_seats WHERE token=?',[hash('sha256',$token)])->fetch()?:null;
}
function lobbyResult(PDO $db,array $l,int $self): array{
    $c=json_decode($l['config'],true);
    foreach(dbQuery($db,'SELECT seat,status,touched,email FROM dune_seats WHERE owner=?',[$l['owner']]) as $r){
        $i=(int)$r['seat'];$c['seats'][$i]['status']=(int)$r['status'];$c['seats'][$i]['present']=(int)$r['touched']>=time()-25;
        if($self===0)$c['seats'][$i]['email']=$r['email'];
    }
    return ['code'=>$l['code'],'config'=>$c,'self'=>$self,'starts'=>(int)$l['starts'],'now'=>(int)floor(microtime(true)*1000)];
}
function sendSeatMail(PDO $db,array $l,int $i,bool $local): never{
    $owner=(int)$l['owner'];
    $r=dbQuery($db,'SELECT * FROM dune_seats WHERE owner=? AND seat=?',[$owner,$i])->fetch();
    if(!$r || $l['starts'])throw new GameError('Место недоступно.',409);
    if((int)$r['status']>=2)throw new GameError('Игрок уже открыл приглашение.',409);
    if((int)$r['mailed']>time()-60)throw new GameError('Повторная отправка доступна через минуту.',429);
    $day=intdiv(time(),86400);
    dbQuery($db,'DELETE FROM dune_mail_limits WHERE day<?',[$day-1]);
    foreach([['owner:'.$owner,40],['ip:'.($_SERVER['REMOTE_ADDR']??''),60],['email:'.$r['email'],6]] as [$bucket,$limit]){
        if(!dbQuery($db,'INSERT INTO dune_mail_limits VALUES(?,?,1) ON CONFLICT(bucket,day) DO UPDATE SET total=total+1 WHERE total<?',
            [hash('sha256',$bucket),$day,$limit])->rowCount())throw new GameError('Лимит писем исчерпан. Попробуйте завтра.',429);
    }
    $token=bin2hex(random_bytes(24));$hash=hash('sha256',$token);
    dbQuery($db,'UPDATE dune_seats SET token=?,mailed=?,status=0 WHERE owner=? AND seat=?',[$hash,time(),$owner,$i]);
    $db->exec('COMMIT');
    $base=$local?'http://'.$_SERVER['HTTP_HOST'].'/':'https://amodu.ru/dune/';
    $url=$base.'#seat='.$token;
    $body="Вас пригласили командовать отдельной базой в Dune. Откройте лобби и нажмите «Принять приглашение». Когда владелец начнёт матч, вы окажетесь на карте вместе.\n\n".$url;
    if($local){
        $dir=getenv('DUNE_DATA_DIR').'/mail';if(!is_dir($dir)&&!mkdir($dir,0700,true)&&!is_dir($dir))throw new RuntimeException('Mail capture');
        $ok=file_put_contents($dir.'/'.$hash.'.json',json_encode(['to'=>$r['email'],'url'=>$url],JSON_THROW_ON_ERROR))!==false;
    }else{
        $ok=mail($r['email'],'=?UTF-8?B?'.base64_encode('Приглашение в Dune').'?=',$body,"MIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8");
    }
    if(!$ok)throw new GameError('Почтовый сервер не принял письмо. Можно повторить отправку через минуту.',503);
    dbQuery($db,'UPDATE dune_seats SET status=MAX(status,1) WHERE token=?',[$hash]);
    reply(['sent'=>true]);
}
function lobbyRequest(PDO $db,string $action,?array $user,bool $local): never {
    roomTables($db);lobbyTables($db);
    $b=input($action==='lobbyStart'?2*MAX_SAVE+4096:12288);
    $owner=(int)($user['id']??0);$self=0;
    $db->exec('BEGIN IMMEDIATE');
    if(isset($b->ticket)){
        $seat=seatByToken($db,$b->ticket);
        if(!$seat || !in_array($action,['lobbyState','lobbyAccept'],true))throw new GameError('Приглашение недоступно.',404);
        $owner=(int)$seat['owner'];$self=(int)$seat['seat'];
        dbQuery($db,'UPDATE dune_seats SET status=MAX(status,CAST(? AS INTEGER)),touched=? WHERE owner=? AND seat=?',
            [$action==='lobbyAccept'?3:2,time(),$owner,$self]);
    }elseif(!$owner || ($b->owner??null)!==$owner || $action==='lobbyAccept')throw new GameError('Войдите в аккаунт владельца.',401);
    $l=dbQuery($db,'SELECT * FROM dune_lobbies WHERE owner=?',[$owner])->fetch();
    if($action==='lobbyCreate' && $l){
        [$config,$emails]=matchConfig($b->config??null);
        $saved=dbQuery($db,'SELECT seat,email FROM dune_seats WHERE owner=? ORDER BY seat',[$owner])->fetchAll(PDO::FETCH_KEY_PAIR);
        if(json_decode($l['config'],true)!==$config || $saved!=$emails || $l['starts'])throw new GameError('Уже открыто другое лобби. Вернитесь в сетевую игру.',409);
    }
    if($action==='lobbyCreate'&&!$l){
        if(dbQuery($db,'SELECT 1 FROM dune_rooms WHERE owner=?',[$owner])->fetchColumn())throw new GameError('Сначала завершите открытую общую карту.',409);
        [$config,$emails]=matchConfig($b->config??null);
        $code=bin2hex(random_bytes(12));dbQuery($db,'INSERT INTO dune_lobbies(owner,code,config) VALUES(?,?,?)',[$owner,$code,json_encode($config,JSON_THROW_ON_ERROR)]);
        foreach($emails as $i=>$email)dbQuery($db,'INSERT INTO dune_seats(owner,seat,side,email) VALUES(?,?,?,?)',[$owner,$i,$config['seats'][$i]['side'],$email]);
        $l=dbQuery($db,'SELECT * FROM dune_lobbies WHERE owner=?',[$owner])->fetch();
    }
    if(!$l){$db->exec('COMMIT');if($action==='lobbyState'&&!$self)reply(['empty'=>true]);throw new GameError('Лобби закрыто.',404);}
    if(!in_array($action,['lobbyCreate','lobbyState','lobbyAccept'],true) && ($b->code??'')!==$l['code'])throw new GameError('Открыто другое лобби.',409);
    if($action==='lobbyCancel'){
        if($l['starts'])throw new GameError('Матч уже начался.',409);
        dbQuery($db,'DELETE FROM dune_lobbies WHERE owner=?',[$owner]);$db->exec('COMMIT');reply(['empty'=>true]);
    }
    if($action==='lobbySend')sendSeatMail($db,$l,is_int($b->seat??null)?$b->seat:-1,$local);
    if($action==='lobbyStart' && !$l['starts']){
        if(dbQuery($db,'SELECT 1 FROM dune_seats WHERE owner=? AND (status<3 OR touched<?)',[$owner,time()-25])->fetchColumn())throw new GameError('Дождитесь всех приглашённых в лобби.',409);
        $raw=roomWorld($b);$world=json_decode($raw);$c=json_decode($l['config']);
        $sides=array_column($c->seats,'side');$pilots=array_values(array_map(fn($p)=>$p->side,array_filter($c->seats,fn($p)=>$p->type==='human')));
        if($world->mode!=='skirmish'||$world->width!==$c->width||$world->seed!==$c->seed||$world->landscape!==$c->landscape||
            array_merge([$world->house],$world->opponents)!==$sides || array_keys((array)($world->pilots??[]))!==$pilots)throw new GameError('Мир не соответствует лобби.',400);
        $l['starts']=(int)floor(microtime(true)*1000)+3500;
        dbQuery($db,'INSERT INTO dune_rooms(owner,invite,writer,raw,touched,paused) VALUES(?,?,?,?,?,1)',[$owner,bin2hex(random_bytes(24)),bin2hex(random_bytes(24)),$raw,time()]);
        dbQuery($db,'UPDATE dune_lobbies SET starts=? WHERE owner=?',[$l['starts'],$owner]);
    }
    $result=lobbyResult($db,$l,$self);$db->exec('COMMIT');reply($result);
}
