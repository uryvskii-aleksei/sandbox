<?php
declare(strict_types=1);

const COOKIE = 'dune_session';
const MAX_SAVE = 1536 * 1024;
final class GameError extends RuntimeException {}

function reply(array $data, int $status = 200): never {
    http_response_code($status);
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function dbQuery(PDO $db, string $sql, array $args = []): PDOStatement {
    $q = $db->prepare($sql);
    $q->execute($args);
    return $q;
}

function database(bool $local): PDO {
    $root = realpath($_SERVER['DOCUMENT_ROOT']);
    $path = $local ? getenv('DUNE_DATA_DIR') : $root . '/.dune-data';
    $dir = $path ? realpath($path) : false;
    if (!$root || !$dir || !is_dir($dir) || !is_writable($dir)) {
        throw new RuntimeException('Private directory unavailable');
    }
    if ($local) {
        if ($dir === $root || str_starts_with($dir, $root . '/')) throw new RuntimeException('Local data path must be private');
    } else {
        $deny = $dir . '/.htaccess';
        if ($dir !== $path || is_link($path) || (fileperms($dir) & 0777) !== 0700 ||
            !is_file($deny) || is_link($deny) || trim((string)file_get_contents($deny)) !== 'Require all denied') {
            throw new RuntimeException('Data directory not protected');
        }
    }
    $file = $dir . '/.ht-game.sqlite3';
    if (is_link($file)) throw new RuntimeException('Invalid database path');
    umask(0077);
    $db = new PDO('sqlite:' . $file, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC
    ]);
    $db->exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;
        CREATE TABLE IF NOT EXISTS players(id INTEGER PRIMARY KEY, login TEXT UNIQUE NOT NULL, hash TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES players(id), expires INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS saves(owner INTEGER NOT NULL REFERENCES players(id), slot TEXT NOT NULL, rev INTEGER NOT NULL, raw TEXT NOT NULL, PRIMARY KEY(owner,slot));
        CREATE TABLE IF NOT EXISTS attempts(client TEXT NOT NULL, minute INTEGER NOT NULL, total INTEGER NOT NULL, PRIMARY KEY(client,minute));');
    return $db;
}

function input(int $limit): stdClass {
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') throw new GameError('Нужен JSON.',415);
    $data = file_get_contents('php://input', false, null, 0, $limit + 1);
    if ($data === false || strlen($data) > $limit) throw new GameError('Слишком большой запрос.',413);
    $body = json_decode($data, false, 32);
    if (!$body instanceof stdClass) throw new GameError('Некорректный запрос.',400);
    return $body;
}

function cookieId(): string {
    $token = $_COOKIE[COOKIE] ?? '';
    return is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token) ? hash('sha256', $token) : '';
}

function sessionCookie(string $token, int $expires, bool $local): void {
    setcookie(COOKIE, $token, ['expires'=>$expires,'path'=>rtrim(dirname($_SERVER['SCRIPT_NAME']),'/').'/',
        'secure'=>!$local,'httponly'=>true,'samesite'=>'Strict']);
}

function profile(PDO $db, array $user): array {
    $slots = [];
    foreach (dbQuery($db,'SELECT slot,rev,raw FROM saves WHERE owner=?',[$user['id']]) as $row) {
        $slots[$row['slot']] = ['rev'=>(int)$row['rev'],'raw'=>$row['raw']];
    }
    return ['account'=>['id'=>(int)$user['id'],'login'=>$user['login']], 'slots'=>(object)$slots];
}

function authenticate(PDO $db, string $action, bool $local): never {
    $body = input(65536);
    $login = is_string($body->login ?? null) ? strtolower(trim($body->login)) : '';
    $password = $body->password ?? null;
    if ($login==='' || !is_string($password) || $password==='') throw new GameError('Введите почту или логин и пароль.',400);
    $minute = intdiv(time(),60);
    dbQuery($db,'DELETE FROM attempts WHERE minute < ?',[$minute-1]);
    $attempt=dbQuery($db,'INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(client,minute) DO UPDATE SET total=total+1 WHERE total<30',
        [hash('sha256',$_SERVER['REMOTE_ADDR'] ?? ''),$minute]);
    if (!$attempt->rowCount()) throw new GameError('Слишком много попыток. Попробуйте через минуту.',429);
    $material=base64_encode(hash('sha384',"dune\0".$password,true));
    if ($action === 'register') {
        $created=dbQuery($db,'INSERT INTO players(login,hash) VALUES(?,?) ON CONFLICT(login) DO NOTHING',
            [$login,password_hash($material,PASSWORD_BCRYPT,['cost'=>12])]);
        if (!$created->rowCount()) throw new GameError('Этот логин уже занят.',409);
    }
    $user=dbQuery($db,'SELECT id,login,hash FROM players WHERE login=?',[$login])->fetch();
    if ($action === 'login' && (!password_verify($material,$user['hash'] ?? '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.') || !$user)) {
        throw new GameError('Неверный логин или пароль.',401);
    }
    $token=bin2hex(random_bytes(32));
    $expires=time()+30*86400;
    $db->beginTransaction();
    dbQuery($db,'DELETE FROM sessions WHERE expires<=? OR token=?',[time(),cookieId()]);
    dbQuery($db,'INSERT INTO sessions VALUES(?,?,?)',[hash('sha256',$token),$user['id'],$expires]);
    $db->commit();
    sessionCookie($token,$expires,$local);
    reply(profile($db,$user),$action==='register'?201:200);
}

function validateWorld(string $raw, string $slot): void {
    $s=json_decode($raw,false,32);
    if (!$s instanceof stdClass || ($s->version ?? null)!==1 || ($s->mode ?? 'campaign')!==$slot ||
        !in_array($s->house ?? null,['atreides','ordos','harkonnen','corrino','ecaz','vernius'],true) ||
        !in_array($s->status ?? null,['playing','won','lost'],true) ||
        !is_int($s->level ?? null) || $s->level<1 || $s->level>9 ||
        !is_array($s->objects ?? null) || !isset($s->clock,$s->camera,$s->credits)) throw new GameError('Несовместимое сохранение.',400);
    $width=$s->width ?? 34;
    $height=$s->height ?? 28;
    if (!in_array([$width,$height],[[34,28],[52,40],[72,56],[96,72],[112,84],[128,96],[144,108]], true) || ($slot==='campaign' && $width>52)) throw new GameError('Неверный размер карты.',400);
    foreach (['cells','seen','slabs','spice'] as $field) {
        if (!is_array($s->$field ?? null) || count($s->$field)!==$width*$height) throw new GameError('Неверный размер карты.',400);
    }
}

function saveGame(PDO $db, int $owner, stdClass $body): never {
    $slot=$body->slot ?? null;
    $raw=$body->raw ?? null;
    $rev=$body->rev ?? null;
    $campaign=is_string($slot) && preg_match('/^(?:campaign|replay)-(atreides|ordos|harkonnen|corrino|ecaz|vernius)$/D',$slot,$match);
    if ((!$campaign && !in_array($slot,['campaign','skirmish'],true)) || !is_int($rev) || $rev<0 ||
        !is_string($raw) || strlen($raw)>MAX_SAVE) throw new GameError('Неверное сохранение.',400);
    validateWorld($raw,$campaign?'campaign':$slot);
    if ($campaign && json_decode($raw)->house!==$match[1]) throw new GameError('Сохранение принадлежит другому дому.',400);
    $changed = $rev===0
        ? dbQuery($db,'INSERT INTO saves(owner,slot,rev,raw) VALUES(?,?,1,?) ON CONFLICT(owner,slot) DO NOTHING',[$owner,$slot,$raw])
        : dbQuery($db,'UPDATE saves SET raw=?,rev=rev+1 WHERE owner=? AND slot=? AND rev=?',[$raw,$owner,$slot,$rev]);
    if ($changed->rowCount()) reply(['rev'=>$rev+1]);
    $latest=dbQuery($db,'SELECT rev,raw FROM saves WHERE owner=? AND slot=?',[$owner,$slot])->fetch();
    if ($latest && $latest['raw']===$raw) reply(['rev'=>(int)$latest['rev']]);
    reply(['error'=>'Партия изменилась на другом устройстве.','latest'=>$latest],409);
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');

try {
    $host=$_SERVER['HTTP_HOST'] ?? '';
    $local=PHP_SAPI==='cli-server' && (bool)preg_match('/^(localhost|127\.0\.0\.1)(:\d+)?$/D',$host);
    if (!$local && !in_array($host,['amodu.ru','cj999935.tw1.ru'],true)) throw new GameError('Неизвестный адрес игры.',403);
    $action=$_GET['action'] ?? 'session';
    $method=$_SERVER['REQUEST_METHOD'];
    $methods=['session'=>'GET','register'=>'POST','login'=>'POST','logout'=>'POST','save'=>'POST'];
    require_once __DIR__.'/rooms.php';
    foreach (LOBBY_ACTIONS as $name) $methods[$name]='POST';
    foreach (ROOM_ACTIONS as $name) $methods[$name]='POST';
    if (!is_string($action) || ($methods[$action] ?? null)!==$method) throw new GameError('Действие недоступно.',405);
    if ($method!=='GET' && ($_SERVER['HTTP_ORIGIN'] ?? '')!==($local?'http://':'https://').$host) throw new GameError('Откройте игру на её сайте.',403);
    $db=database($local);
    if ($action==='register' || $action==='login') authenticate($db,$action,$local);
    $user=dbQuery($db,'SELECT p.id,p.login FROM players p JOIN sessions s ON s.owner=p.id WHERE s.token=? AND s.expires>?',[cookieId(),time()])->fetch();
    if ($action==='session') reply($user?profile($db,$user):['account'=>null]);
    if (in_array($action,LOBBY_ACTIONS,true)) lobbyRequest($db,$action,$user ?: null,$local);
    if (in_array($action, ROOM_ACTIONS, true)) roomRequest($db,$action,$user ?: null);
    $body=input($action==='save'?2*MAX_SAVE+1024:1024);
    if (!$user || ($body->owner ?? null)!==(int)$user['id']) throw new GameError('Сессия изменилась. Войдите снова.',401);
    if ($action==='save') saveGame($db,(int)$user['id'],$body);
    dbQuery($db,'DELETE FROM sessions WHERE token=?',[cookieId()]);
    sessionCookie('',1,$local);
    reply(['account'=>null]);
} catch (GameError $e) {
    reply(['error'=>$e->getMessage()],$e->getCode());
} catch (Throwable $e) {
    reply(['error'=>'Хранилище аккаунтов временно недоступно.'],503);
}
