<?php

declare(strict_types=1);

const API_PATH = '/quarantine/api/';
const LEGACY_API_PATH = '/relay-17/api/';
const PUBLIC_HOSTS = ['amodu.ru', 'cj999935.tw1.ru'];
const SESSION_NAME = 'relay17_web_session';
const SESSION_SECONDS = 30 * 86400;
const BODY_LIMIT = 512 * 1024;

final class RelayRequestError extends RuntimeException
{
}

function respond(array $body, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function readBody(int $limit = BODY_LIMIT): stdClass
{
    $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($type !== 'application/json') {
        throw new RelayRequestError('Отправьте запрос в формате JSON.', 415);
    }
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if ($raw === false || strlen($raw) > $limit) {
        throw new RelayRequestError('Запрос слишком большой.', 413);
    }
    $body = json_decode($raw, false, 32);
    if (!$body instanceof stdClass) {
        throw new RelayRequestError('Не удалось прочитать запрос.', 400);
    }
    return $body;
}

function openDatabase(bool $local): PDO
{
    $root = realpath($_SERVER['DOCUMENT_ROOT'] ?? '');
    if ($root === false) {
        throw new RuntimeException('Document root is unavailable');
    }
    $protected = $root . '/.relay-17-data';
    $requested = $local ? getenv('RELAY_17_PHP_DATA_DIR') : $protected;
    $directory = $requested ? realpath($requested) : false;
    if ($directory === false || !is_dir($directory)) {
        throw new RuntimeException('Private database directory is unavailable');
    }
    if ($local) {
        if ($directory === $root || str_starts_with($directory, $root . '/')) {
            throw new RuntimeException('Test database must be outside the document root');
        }
    } else {
        $deny = $protected . '/.htaccess';
        if ($directory !== $protected || is_link($protected) || (fileperms($directory) & 0777) !== 0700 ||
            !is_file($deny) || is_link($deny) || trim((string) file_get_contents($deny)) !== 'Require all denied') {
            throw new RuntimeException('Database directory is not protected from HTTP access');
        }
    }
    $file = $directory . '/accounts.sqlite3';
    if (is_link($file)) {
        throw new RuntimeException('Database file must not be a symlink');
    }
    umask(0077);
    $db = new PDO('sqlite:' . $file, null, null, [PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
    $db->exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    $db->exec('
        CREATE TABLE IF NOT EXISTS accounts (
            id INTEGER PRIMARY KEY,
            login TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 0,
            writer TEXT,
            sequence INTEGER NOT NULL DEFAULT 0,
            snapshot TEXT,
            saved_at INTEGER,
            best_survival REAL
        );
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            expires_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);
        CREATE TABLE IF NOT EXISTS auth_attempts (
            client TEXT NOT NULL,
            bucket INTEGER NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (client, bucket)
        );
    ');
    return $db;
}

function query(PDO $db, string $sql, array $values): PDOStatement
{
    $statement = $db->prepare($sql);
    $statement->execute($values);
    return $statement;
}

function sessionHash(): string
{
    $token = $_COOKIE[SESSION_NAME] ?? '';
    return is_string($token) && preg_match('/^[a-f0-9]{64}$/D', $token) ? hash('sha256', $token) : '';
}

function apiPrefix(): string
{
    return str_starts_with($_SERVER['REQUEST_URI'] ?? '', LEGACY_API_PATH) ? LEGACY_API_PATH : API_PATH;
}

function setSession(string $token, int $expiry, bool $secure): void
{
    setcookie(SESSION_NAME, $token, [
        'expires' => $expiry,
        'path' => apiPrefix(),
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
}

function accountForSession(PDO $db, int $now): array|false
{
    return query(
        $db,
        'SELECT accounts.* FROM sessions JOIN accounts ON accounts.id = sessions.account_id
         WHERE token = ? AND expires_at > ?',
        [sessionHash(), $now]
    )->fetch();
}

function saveView(array $row): array
{
    return ['revision' => $row['revision'], 'savedAt' => $row['saved_at'], 'bestSurvival' => $row['best_survival']];
}

function accountView(array|false $row): array
{
    if (!$row) {
        return ['account' => null];
    }
    return [
        'account' => ['id' => $row['id'], 'login' => $row['login']],
        'save' => $row['snapshot'] === null ? null : json_decode($row['snapshot'], false, 32, JSON_THROW_ON_ERROR),
    ] + saveView($row);
}

function completedTime(mixed $save): int|float|null
{
    $elapsed = $save->elapsed ?? null;
    if (!$save instanceof stdClass || !in_array($save->version ?? null, [1, 2], true) ||
        !in_array($save->phase ?? null, ['ready', 'playing', 'lost'], true) ||
        !(is_int($elapsed) || is_float($elapsed)) || !is_finite((float) $elapsed) || $elapsed < 0) {
        throw new RelayRequestError('Сохранение повреждено или несовместимо.', 400);
    }
    foreach (['player', 'inventory', 'equipment'] as $key) {
        if (!(($save->$key ?? null) instanceof stdClass)) {
            throw new RelayRequestError('Сохранение повреждено или несовместимо.', 400);
        }
    }
    foreach (['x', 'y', 'health', 'stamina', 'food', 'water', 'heading', 'swing', 'hit', 'bleeding'] as $key) {
        $value = $save->player->$key ?? null;
        if (!(is_int($value) || is_float($value)) || !is_finite((float) $value)) {
            throw new RelayRequestError('Сохранение повреждено или несовместимо.', 400);
        }
    }
    if (!is_array($save->player->wounds ?? null) || !property_exists($save, 'vehicle')) {
        throw new RelayRequestError('Сохранение повреждено или несовместимо.', 400);
    }
    foreach (['pickups', 'alarms', 'sounds', 'opened', 'containerItems', 'windows', 'curtains',
              'doors', 'barricades', 'vehicles', 'hordes', 'zombies', 'log'] as $key) {
        if (!is_array($save->$key ?? null)) {
            throw new RelayRequestError('Сохранение повреждено или несовместимо.', 400);
        }
    }
    return $save->phase === 'lost' && (float) $save->player->health === 0.0 ? $elapsed : null;
}

function registrationSave(stdClass $body): array
{
    if (!property_exists($body, 'guest')) {
        return [null, null, null];
    }
    $guest = $body->guest;
    $best = $guest->bestSurvival ?? null;
    if (!$guest instanceof stdClass ||
        ($best !== null && (!(is_int($best) || is_float($best)) || !is_finite((float) $best) || $best < 0))) {
        throw new RelayRequestError('Неверные данные гостевой смены.', 400);
    }
    $save = $guest->save ?? null;
    $completed = completedTime($save);
    return [
        json_encode($save, JSON_THROW_ON_ERROR),
        (int) floor(microtime(true) * 1000),
        $completed === null ? $best : max($completed, $best ?? 0),
    ];
}

function authenticate(PDO $db, stdClass $body, bool $register, bool $secure, int $now): never
{
    $login = $body->login ?? null;
    $password = $body->password ?? null;
    if (!is_string($login) || !is_string($password) || trim($login) === '' || $password === '') {
        throw new RelayRequestError('Введите логин и пароль.', 400);
    }
    $login = mb_strtolower(trim($login), 'UTF-8');
    $bucket = intdiv($now, 60);
    $client = hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    query($db, 'DELETE FROM auth_attempts WHERE bucket < ?', [$bucket - 1]);
    $attempt = query(
        $db,
        'INSERT INTO auth_attempts VALUES (?, ?, 1)
         ON CONFLICT(client, bucket) DO UPDATE SET count = count + 1 WHERE count < 30',
        [$client, $bucket]
    );
    if ($attempt->rowCount() === 0) {
        throw new RelayRequestError('Слишком много попыток. Подождите минуту.', 429);
    }

    // Хеширование входа сохраняет весь пароль перед ограничением bcrypt в 72 байта.
    $material = base64_encode(hash('sha384', "Relay 17 password\0" . $password, true));
    if ($register) {
        $initialSave = registrationSave($body);
        $created = query(
            $db,
            'INSERT INTO accounts (login, password_hash, snapshot, saved_at, best_survival)
             VALUES (?, ?, ?, ?, ?) ON CONFLICT(login) DO NOTHING',
            [$login, password_hash($material, PASSWORD_BCRYPT, ['cost' => 12]), ...$initialSave]
        );
        if ($created->rowCount() === 0) {
            throw new RelayRequestError('Такой логин уже занят.', 409);
        }
    }
    $account = query($db, 'SELECT * FROM accounts WHERE login = ?', [$login])->fetch();
    if (!$register) {
        $dummy = '$2y$12$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.';
        if (!password_verify($material, $account['password_hash'] ?? $dummy) || !$account) {
            throw new RelayRequestError('Неверный логин или пароль.', 401);
        }
    }

    $token = bin2hex(random_bytes(32));
    $expiry = $now + SESSION_SECONDS;
    query($db, 'DELETE FROM sessions WHERE expires_at <= ? OR token = ?', [$now, sessionHash()]);
    query($db, 'INSERT INTO sessions VALUES (?, ?, ?)', [hash('sha256', $token), $account['id'], $expiry]);
    setSession($token, $expiry, $secure);
    respond(accountView($account), $register ? 201 : 200);
}

function updateSave(PDO $db, array $account, stdClass $body): never
{
    $writer = $body->writer ?? null;
    $sequence = $body->sequence ?? null;
    $revision = $body->revision ?? null;
    if (!is_string($writer) || !preg_match('/^[a-f0-9-]{36}$/iD', $writer) ||
        !is_int($sequence) || $sequence < 1 || !is_int($revision) || $revision < 0) {
        throw new RelayRequestError('Неверные данные запроса сохранения.', 400);
    }
    if ($writer === $account['writer'] && $sequence <= $account['sequence']) {
        respond(saveView($account));
    }
    $save = $body->save ?? null;
    $completed = completedTime($save);
    $timestamp = (int) floor(microtime(true) * 1000);
    $updated = query(
        $db,
        'UPDATE accounts
         SET snapshot = ?, saved_at = ?, writer = ?, sequence = ?, revision = revision + 1,
             best_survival = CASE WHEN CAST(? AS REAL) > coalesce(best_survival, -1) THEN ? ELSE best_survival END
         WHERE id = ?
           AND ((writer = ? AND sequence < ?) OR (writer IS NOT ? AND revision = ?))
         RETURNING revision, saved_at, best_survival',
        [json_encode($save, JSON_THROW_ON_ERROR), $timestamp, $writer, $sequence, $completed, $completed,
         $account['id'], $writer, $sequence, $writer, $revision]
    )->fetch();
    if (!$updated) {
        if ($completed !== null) {
            query(
                $db,
                'UPDATE accounts SET best_survival = ? WHERE id = ? AND CAST(? AS REAL) > coalesce(best_survival, -1)',
                [$completed, $account['id'], $completed]
            );
        }
        throw new RelayRequestError('Другая вкладка уже сохранила новую версию смены.', 409);
    }
    respond(saveView($updated));
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

try {
    $host = $_SERVER['HTTP_HOST'] ?? '';
    $local = PHP_SAPI === 'cli-server' && preg_match('/^(127\.0\.0\.1|localhost):\d+$/D', $host);
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $origin = ($local ? 'http://' : 'https://') . $host;
    if ((!$local && !in_array($host, PUBLIC_HOSTS, true)) || ($method !== 'GET' && ($_SERVER['HTTP_ORIGIN'] ?? '') !== $origin)) {
        throw new RelayRequestError('Запрос разрешён только из игры.', 403);
    }
    $path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
    $prefix = apiPrefix();
    $action = is_string($path) && str_starts_with($path, $prefix) ? substr($path, strlen($prefix)) : '';
    $routes = [
        'session' => 'GET',
        'login' => 'POST',
        'register' => 'POST',
        'logout' => 'POST',
        'save' => 'PUT',
        'room' => 'POST',
    ];
    if (($routes[$action] ?? null) !== $method) {
        throw new RelayRequestError('Действие недоступно.', 404);
    }
    $db = openDatabase((bool) $local);
    $now = time();
    if ($action === 'register' || $action === 'login') {
        authenticate($db, readBody(), $action === 'register', !$local, $now);
    }
    $account = accountForSession($db, $now);
    if ($action === 'session') {
        respond(accountView($account));
    }
    if (in_array($action,['save', 'room'],true) && !$account) {
        throw new RelayRequestError('Войдите заново.', 401);
    }
    $logout = $action === 'logout';
    $body = readBody($logout ? 1024 : ($action === 'room' ? 2 * BODY_LIMIT : BODY_LIMIT));
    if ($account && $account['id'] !== ($body->owner ?? null)) {
        throw new RelayRequestError('Аккаунт сменился. Войдите снова.', 401);
    }
    if ($action === 'room') {
        require_once __DIR__ . '/rooms.php';
        respond(roomAction($db,$account,$body));
    }
    if ($logout) {
        query($db, 'DELETE FROM sessions WHERE token = ?', [sessionHash()]);
        setSession('', 1, !$local);
        respond(['account' => null]);
    }
    updateSave($db, $account, $body);
} catch (RelayRequestError $error) {
    respond(['error' => $error->getMessage()], $error->getCode());
} catch (Throwable) {
    respond(['error' => 'Хранилище временно недоступно.'], 500);
}
