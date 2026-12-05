<?php

declare(strict_types=1);

require_once __DIR__ . '/catalog-feeds.php';

final class RequestError extends RuntimeException
{
}

const PASSWORD_HASH_PREFIX = 'bcrypt-sha384:';

function respond(array $body, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($body, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}

function database(): PDO
{
    $root = realpath($_SERVER['DOCUMENT_ROOT']);
    if ($root === false) {
        throw new RuntimeException('Document root not found');
    }
    $protected = $root . '/.wave-data';
    $default = is_dir($protected) ? $protected : dirname($root) . '/wave-data';
    $requested = getenv('WAVE_DB_PATH') ?: $default . '/wave.sqlite3';
    $directory = realpath(dirname($requested));
    if ($directory === false) {
        throw new RuntimeException('Private database directory not configured');
    }

    $inWebRoot = $directory === $root ||
        str_starts_with($directory, rtrim($root, DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR);
    if ($inWebRoot || dirname($requested) === $protected) {
        $denyFile = $protected . '/.htaccess';
        if (
            $directory !== $protected || is_link($protected) ||
            basename($requested) !== 'wave.sqlite3' ||
            (fileperms($directory) & 0777) !== 0700 ||
            !is_file($denyFile) || is_link($denyFile) ||
            trim((string) file_get_contents($denyFile)) !== 'Require all denied'
        ) {
            throw new RuntimeException('Wave storage must be protected from HTTP access');
        }
    }
    $path = $directory . DIRECTORY_SEPARATOR . basename($requested);
    if (is_link($path)) {
        throw new RuntimeException('Database file must not be a symlink');
    }
    umask(0077);
    $db = new PDO('sqlite:' . $path);
    $db->exec('PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;');
    $db->exec(
        'CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY,
            username TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS shared_waves (
            user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            slug TEXT NOT NULL UNIQUE
        );
        CREATE TABLE IF NOT EXISTS wave_subscriptions (
            subscriber_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            wave_id INTEGER NOT NULL REFERENCES shared_waves(user_id) ON DELETE CASCADE,
            CHECK (subscriber_id <> wave_id),
            PRIMARY KEY (subscriber_id, wave_id)
        );
        CREATE TABLE IF NOT EXISTS ratings (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            clip_id TEXT NOT NULL,
            value INTEGER NOT NULL CHECK (value IN (-1, 1)),
            PRIMARY KEY (user_id, clip_id)
        );
        CREATE TABLE IF NOT EXISTS watch_later (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            clip_id TEXT NOT NULL,
            value INTEGER NOT NULL DEFAULT 1 CHECK (value = 1),
            PRIMARY KEY (user_id, clip_id)
        );
        CREATE TABLE IF NOT EXISTS playback_preferences (
            user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            clip_id TEXT NOT NULL,
            value INTEGER NOT NULL CHECK (value IN (-1, 1)),
            PRIMARY KEY (user_id, clip_id)
        );
        CREATE TABLE IF NOT EXISTS auth_attempts (
            client TEXT NOT NULL,
            bucket INTEGER NOT NULL,
            count INTEGER NOT NULL,
            PRIMARY KEY (client, bucket)
        );
        CREATE TABLE IF NOT EXISTS catalog_cache (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            clips TEXT NOT NULL,
            next_refresh INTEGER NOT NULL
        );'
    );
    return $db;
}

function allClips(PDO $db): array
{
    $base = json_decode(file_get_contents(__DIR__ . '/catalog.json'), true, 512, JSON_THROW_ON_ERROR);
    return array_values(array_column($base, null, 'id') + array_column(cachedClips($db), null, 'id'));
}

function knownClips(PDO $db): array
{
    return array_column(allClips($db), 'id');
}

function throttleAuth(PDO $db): void
{
    $bucket = intdiv(time(), 900);
    $client = hash('sha256', (string) ($_SERVER['REMOTE_ADDR'] ?? ''));
    $db->prepare('DELETE FROM auth_attempts WHERE bucket < ?')->execute([$bucket - 1]);
    $attempt = $db->prepare(
        'INSERT INTO auth_attempts (client, bucket, count) VALUES (?, ?, 1)
         ON CONFLICT (client, bucket) DO UPDATE SET count = count + 1 WHERE count < 12'
    );
    $attempt->execute([$client, $bucket]);
    if ($attempt->rowCount() === 0) {
        throw new RequestError('Слишком много попыток. Попробуйте через 15 минут.', 429);
    }
}

function readBody(): array
{
    $type = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($type !== 'application/json') {
        throw new RequestError('Ожидается запрос JSON.', 415);
    }
    $limit = 131072;
    $raw = file_get_contents('php://input', false, null, 0, $limit + 1);
    if (strlen($raw) > $limit) {
        throw new RequestError('Запрос слишком большой.', 413);
    }
    try {
        $body = json_decode($raw, true, 8, JSON_THROW_ON_ERROR);
    } catch (JsonException) {
        throw new RequestError('Некорректный запрос.', 400);
    }
    if (!is_array($body)) {
        throw new RequestError('Некорректный запрос.', 400);
    }
    return $body;
}

function isRutubeClipId(mixed $id): bool
{
    return is_string($id) && preg_match('/^rutube-[a-f0-9]{32}$/D', $id) === 1;
}

function preferences(PDO $db, int $userId, string $table): array
{
    $query = $db->prepare("SELECT clip_id, value FROM $table WHERE user_id = ?");
    $query->execute([$userId]);
    return array_filter($query->fetchAll(PDO::FETCH_KEY_PAIR), 'isRutubeClipId', ARRAY_FILTER_USE_KEY);
}

function waveSlug(PDO $db, int $userId): string
{
    $query = $db->prepare('SELECT slug FROM shared_waves WHERE user_id = ?');
    $query->execute([$userId]);
    $slug = $query->fetchColumn();
    if ($slug !== false) {
        return $slug;
    }
    $db->prepare('INSERT OR IGNORE INTO shared_waves (user_id, slug) VALUES (?, ?)')->execute([
        $userId, bin2hex(random_bytes(16)),
    ]);
    $query->execute([$userId]);
    $slug = $query->fetchColumn();
    if ($slug === false) {
        throw new RuntimeException('Could not assign a wave link');
    }
    return $slug;
}

function sharedWaveOwner(PDO $db, mixed $slug): int
{
    if (!is_string($slug) || !preg_match('/^[a-f0-9]{32}$/D', $slug)) {
        throw new RequestError('Волна не найдена.', 404);
    }
    $query = $db->prepare('SELECT user_id FROM shared_waves WHERE slug = ?');
    $query->execute([$slug]);
    $id = $query->fetchColumn();
    if ($id === false) {
        throw new RequestError('Волна не найдена.', 404);
    }
    return (int) $id;
}

function publicWave(PDO $db, mixed $slug): array
{
    $id = sharedWaveOwner($db, $slug);
    $ratings = preferences($db, $id, 'ratings');
    $playback = preferences($db, $id, 'playback_preferences');
    $genres = ['pop', 'rock', 'metal', 'indie', 'hip-hop', 'electronic', 'folk', 'jazz', 'blues', 'classical', 'chanson', 'country', 'reggae', 'rnb', 'latin'];
    $weights = [];
    foreach (allClips($db) as $clip) {
        $rating = $ratings[$clip['id']] ?? 0;
        $signal = $rating * 3 ?: ($playback[$clip['id']] ?? 0);
        if (!$signal) {
            continue;
        }
        $genre = current(array_intersect($clip['tags'], $genres));
        if ($genre !== false) {
            $weights[$genre] = ($weights[$genre] ?? 0) + $signal;
        }
    }
    arsort($weights);
    return ['genres' => array_keys(array_slice(array_filter($weights, static fn(int $weight): bool => $weight > 0), 0, 3, true))];
}

function setSubscription(PDO $db, array $body): void
{
    $subscriber = $_SESSION['user_id'];
    $wave = sharedWaveOwner($db, $body['wave'] ?? null);
    $following = $body['following'] ?? null;
    if ($subscriber === $wave || !is_bool($following)) {
        throw new RequestError('Некорректная подписка на волну.', 400);
    }
    $sql = $following
        ? 'INSERT INTO wave_subscriptions (subscriber_id, wave_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
        : 'DELETE FROM wave_subscriptions WHERE subscriber_id = ? AND wave_id = ?';
    $db->prepare($sql)->execute([$subscriber, $wave]);
}

function sessionState(?PDO $db = null): array
{
    $ratings = [];
    $playback = [];
    $wave = null;
    $subscriptions = [];
    $bookmarks = [];
    if (isset($_SESSION['user_id'])) {
        $db ??= database();
        $id = $_SESSION['user_id'];
        $ratings = preferences($db, $id, 'ratings');
        $playback = preferences($db, $id, 'playback_preferences');
        $bookmarks = preferences($db, $id, 'watch_later');
        $wave = waveSlug($db, $id);
        $query = $db->prepare(
            'SELECT slug FROM wave_subscriptions JOIN shared_waves ON user_id = wave_id
             WHERE subscriber_id = ? ORDER BY wave_subscriptions.rowid DESC'
        );
        $query->execute([$id]);
        $subscriptions = $query->fetchAll(PDO::FETCH_COLUMN);
    }
    return [
        'username' => $_SESSION['username'] ?? null,
        'ratings' => (object) $ratings,
        'playback' => (object) $playback,
        'bookmarks' => (object) $bookmarks,
        'wave' => $wave,
        'subscriptions' => $subscriptions,
        'csrf' => $_SESSION['csrf'],
    ];
}

function rotateSession(array $state): void
{
    if (!session_regenerate_id(true)) {
        throw new RuntimeException('Could not rotate session');
    }
    $_SESSION = $state + ['csrf' => bin2hex(random_bytes(32))];
}

function passwordMaterial(string $password): string
{
    // SHA-384 в Base64 укладывается в 72 байта bcrypt с учётом всего пароля.
    return base64_encode(hash('sha384', "Wave password\0" . $password, true));
}

function verifyPassword(string $password, string $hash): bool
{
    if (str_starts_with($hash, PASSWORD_HASH_PREFIX)) {
        return password_verify(passwordMaterial($password), substr($hash, strlen(PASSWORD_HASH_PREFIX)));
    }
    // Ограничения старого формата не дают bcrypt принять обрезанный пароль.
    return strlen($password) <= 72 && !str_contains($password, "\0") && password_verify($password, $hash);
}

function authenticate(PDO $db, array $body, bool $register): void
{
    $login = $body['login'] ?? null;
    $password = $body['password'] ?? null;
    $loginError = $register ? 'Укажите корректный email.' : 'Укажите email или имя пользователя.';
    if (!is_string($login) || !is_string($password)) {
        throw new RequestError('Укажите логин и пароль.', 400);
    }
    $login = strtolower(trim($login));
    $isEmail = strlen($login) <= 254 && filter_var($login, FILTER_VALIDATE_EMAIL) !== false;
    if (!$isEmail && ($register || !preg_match('/^[a-z0-9_]{3,24}$/D', $login))) {
        throw new RequestError($loginError, 400);
    }
    if ($password === '') {
        throw new RequestError('Введите пароль.', 400);
    }

    throttleAuth($db);
    if (!$register) {
        $query = $db->prepare('SELECT id, password_hash FROM users WHERE username = ?');
        $query->execute([$login]);
        $user = $query->fetch(PDO::FETCH_ASSOC);
        if (!$user || !verifyPassword($password, $user['password_hash'])) {
            throw new RequestError('Логин или пароль не совпадают.', 401);
        }
    }

    $hash = $register
        ? PASSWORD_HASH_PREFIX . password_hash(passwordMaterial($password), PASSWORD_BCRYPT, ['cost' => 12])
        : null;
    $db->beginTransaction();
    try {
        if ($register) {
            $query = $db->prepare('INSERT INTO users (username, password_hash) VALUES (?, ?) ON CONFLICT (username) DO NOTHING');
            $query->execute([$login, $hash]);
            if ($query->rowCount() === 0) {
                throw new RequestError('Этот email уже зарегистрирован.', 409);
            }
        }
        $id = $register ? (int) $db->lastInsertId() : (int) $user['id'];
        $known = null;
        foreach (['ratings' => 'ratings', 'playback' => 'playback_preferences', 'bookmarks' => 'watch_later'] as $field => $table) {
            $signals = $body[$field] ?? [];
            if (!is_array($signals) || $signals === []) {
                continue;
            }
            $insert = $db->prepare(
                "INSERT INTO $table (user_id, clip_id, value) VALUES (?, ?, ?)
                 ON CONFLICT (user_id, clip_id) DO NOTHING"
            );
            $known ??= knownClips($db);
            foreach ($known as $clip) {
                if (in_array($signals[$clip] ?? null, $field === 'bookmarks' ? [1] : [-1, 1], true)) {
                    $insert->execute([$id, $clip, $signals[$clip]]);
                }
            }
        }
        $db->commit();
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
    rotateSession(['user_id' => $id, 'username' => $login]);
}

function recordPlayback(PDO $db, array $body): void
{
    $clip = $body['id'] ?? null;
    $value = $body['value'] ?? null;
    if (!in_array($clip, knownClips($db), true) || !in_array($value, [-1, 1], true)) {
        throw new RequestError('Некорректный результат просмотра.', 400);
    }
    $db->prepare(
        'INSERT INTO playback_preferences (user_id, clip_id, value) VALUES (?, ?, ?)
         ON CONFLICT (user_id, clip_id) DO UPDATE SET value = excluded.value'
    )->execute([$_SESSION['user_id'], $clip, $value]);
}

function rate(PDO $db, array $body, bool $automatic): void
{
    $clip = $body['id'] ?? null;
    $value = $automatic ? 1 : ($body['value'] ?? null);
    if (
        !isRutubeClipId($clip) ||
        !in_array($value, [-1, 0, 1], true) ||
        ($value !== 0 && !in_array($clip, knownClips($db), true))
    ) {
        throw new RequestError('Некорректная оценка клипа.', 400);
    }
    $id = $_SESSION['user_id'];
    if ($value === 0) {
        $db->prepare('DELETE FROM ratings WHERE user_id = ? AND clip_id = ?')->execute([$id, $clip]);
    } else {
        $conflict = $automatic ? 'DO NOTHING' : 'DO UPDATE SET value = excluded.value';
        $db->prepare(
            "INSERT INTO ratings (user_id, clip_id, value) VALUES (?, ?, ?)
             ON CONFLICT (user_id, clip_id) $conflict"
        )->execute([$id, $clip, $value]);
    }
}

function setBookmark(PDO $db, array $body): void
{
    $clip = $body['id'] ?? null;
    $saved = $body['saved'] ?? null;
    if (!isRutubeClipId($clip) || !is_bool($saved) || ($saved && !in_array($clip, knownClips($db), true))) {
        throw new RequestError('Некорректный клип для списка.', 400);
    }
    $sql = $saved
        ? 'INSERT INTO watch_later (user_id, clip_id) VALUES (?, ?) ON CONFLICT DO NOTHING'
        : 'DELETE FROM watch_later WHERE user_id = ? AND clip_id = ?';
    $db->prepare($sql)->execute([$_SESSION['user_id'], $clip]);
}

function resetReactions(PDO $db, int $userId): void
{
    $db->beginTransaction();
    try {
        $db->prepare('DELETE FROM ratings WHERE user_id = ?')->execute([$userId]);
        $db->prepare('DELETE FROM playback_preferences WHERE user_id = ?')->execute([$userId]);
        $db->commit();
    } catch (Throwable $error) {
        $db->rollBack();
        throw $error;
    }
}

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

try {
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if (!in_array($method, ['GET', 'POST'], true)) {
        header('Allow: GET, POST');
        throw new RequestError('Метод недоступен.', 405);
    }

    if ($method === 'GET' && ($_GET['catalog'] ?? null) === '1') {
        respond(['clips' => cachedClips(database(), true)]);
    }

    if ($method === 'GET' && array_key_exists('wave', $_GET)) {
        respond(publicWave(database(), $_GET['wave']));
    }

    session_name('wave_session');
    session_start([
        'use_only_cookies' => true,
        'use_strict_mode' => true,
        'cookie_httponly' => true,
        'cookie_secure' => PHP_SAPI !== 'cli-server',
        'cookie_samesite' => 'Strict',
        'cookie_path' => '/wave/',
    ]);
    $_SESSION['csrf'] ??= bin2hex(random_bytes(32));

    if ($method === 'GET') {
        respond(sessionState());
    }

    $body = readBody();
    $csrf = $body['csrf'] ?? null;
    if (!is_string($csrf) || !hash_equals($_SESSION['csrf'], $csrf)) {
        throw new RequestError('Сессия обновилась. Попробуйте ещё раз.', 403);
    }
    $action = $body['action'] ?? null;
    switch ($action) {
        case 'login':
        case 'register':
            $db = database();
            authenticate($db, $body, $action === 'register');
            respond(sessionState($db));
        case 'logout':
            rotateSession([]);
            respond(sessionState());
        case 'rate':
        case 'like-replay':
            if (!isset($_SESSION['user_id'])) {
                throw new RequestError('Войдите, чтобы сохранить оценку в аккаунте.', 401);
            }
            $db = database();
            rate($db, $body, $action === 'like-replay');
            respond(sessionState($db));
        case 'bookmark':
            if (!isset($_SESSION['user_id'])) {
                throw new RequestError('Войдите, чтобы сохранить клип в аккаунте.', 401);
            }
            $db = database();
            setBookmark($db, $body);
            respond(sessionState($db));
        case 'reset-reactions':
            if (!isset($_SESSION['user_id'])) {
                throw new RequestError('Войдите, чтобы сбросить историю реакций.', 401);
            }
            $db = database();
            resetReactions($db, $_SESSION['user_id']);
            respond(sessionState($db));
        case 'subscription':
            if (!isset($_SESSION['user_id'])) {
                throw new RequestError('Войдите, чтобы подписаться на волну.', 401);
            }
            $db = database();
            setSubscription($db, $body);
            respond(sessionState($db));
        case 'playback':
            if (!isset($_SESSION['user_id'])) {
                throw new RequestError('Войдите, чтобы сохранить предпочтения в аккаунте.', 401);
            }
            recordPlayback(database(), $body);
            respond(['saved' => true]);
        default:
            throw new RequestError('Неизвестное действие.', 400);
    }
} catch (RequestError $error) {
    respond(['error' => $error->getMessage()], $error->getCode());
} catch (Throwable $error) {
    error_log('Wave API: ' . get_class($error));
    respond(['error' => 'Аккаунт временно недоступен. Попробуйте позже.'], 503);
}
