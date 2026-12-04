<?php
declare(strict_types=1);
namespace Memo;

ini_set('display_errors', '0');
require_once __DIR__ . '/bootstrap.php';
require_once __DIR__ . '/access.php';
require_once __DIR__ . '/invitations.php';
require_once __DIR__ . '/media.php';
require_once __DIR__ . '/presence.php';
require_once __DIR__ . '/cards.php';
require_once __DIR__ . '/workspace.php';
require_once __DIR__ . '/guest.php';
require_once __DIR__ . '/preview.php';

function resolvePublicPath(string $path, int $owner): string
{
    if (!preg_match('~^/(projects|cards)/(m[a-f0-9]{32})(/.*)?$~D', $path, $match)) return $path;
    [, $entity, $publicId] = $match;
    if ($entity === 'projects') {
        $id = query('SELECT p.id FROM projects p WHERE p.public_id=? AND ' . projectAccess('p'), [$publicId, $owner, memberAccount($owner)])->fetchColumn();
        if ($id === false) fail(404, 'Проект не найден.');
    } else {
        $id = query('SELECT c.id FROM cards c JOIN projects p ON p.id=c.project_id WHERE c.public_id=? AND ' . projectAccess('p'), [$publicId, $owner, memberAccount($owner)])->fetchColumn();
        if ($id === false) fail(404, 'Карточка не найдена.');
    }
    return "/$entity/$id" . ($match[3] ?? '');
}

function route(): never
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    startSession();
    $method = $_SERVER['REQUEST_METHOD'];
    $path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '';
    $path = preg_replace('~^.*?/api(?:/|$)~', '/', $path);
    if (!in_array($method, ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'], true)) fail(405, 'Метод не поддерживается.');
    if ($method !== 'GET') checkCsrf();
    if ($method === 'GET' && $path === '/health') { query('SELECT 1'); respond(['status' => 'ready']); }
    if ($method === 'GET' && $path === '/session') respond(['user' => currentUser(), 'csrfToken' => $_SESSION['csrf']]);

    if ($method === 'POST' && in_array($path, ['/auth/register', '/auth/login'], true)) {
        $body = jsonBody();
        $email = strtolower(text($body['email'] ?? '', 254));
        if (!filter_var($email, FILTER_VALIDATE_EMAIL)) fail(422, 'Укажите действительный email.');
        $password = passwordInput($body['password'] ?? null);
        $emailVerified = false;
        $attempts = (int) ($_SESSION['login_attempts'] ?? 0);
        if (($_SESSION['login_since'] ?? 0) < time() - 900) { $attempts = 0; $_SESSION['login_since'] = time(); }
        if ($attempts >= 15) fail(429, 'Слишком много попыток. Попробуйте через 15 минут.');
        $_SESSION['login_attempts'] = $attempts + 1;
        if ($path === '/auth/register') {
            if (query('SELECT id FROM users WHERE email=?', [$email])->fetch()) fail(409, 'Такой email уже зарегистрирован.');
            try { query('INSERT INTO users(email,password_hash) VALUES(?,?)', [$email, password_hash($password, PASSWORD_DEFAULT)]); }
            catch (\PDOException $error) { if ($error->getCode() === '23000') fail(409, 'Такой email уже зарегистрирован.'); throw $error; }
            $id = (int) database()->lastInsertId();
        } else {
            $user = query('SELECT * FROM users WHERE email=?', [$email])->fetch();
            if (!$user || $user['password_hash'] === null || !password_verify($password, $user['password_hash'])) fail(401, 'Неверный email или пароль.');
            $id = (int) $user['id'];
            $emailVerified = (bool) $user['password_from_verified_email'];
        }
        respond(startUserSession($id, $emailVerified));
    }
    if ($method === 'POST' && $path === '/auth/email-link') {
        requestEmailLogin(jsonBody()['email'] ?? '');
        respond(null);
    }
    if ($method === 'POST' && $path === '/auth/redeem-email-link') {
        respond(redeemEmailLink(jsonBody()['token'] ?? null));
    }
    if ($method === 'POST' && $path === '/auth/logout') {
        $_SESSION = ['csrf' => bin2hex(random_bytes(32))]; session_regenerate_id(true);
        respond(['user' => null, 'csrfToken' => $_SESSION['csrf']]);
    }
    $user = requireUser(); $owner = $user['id'];
    if ($method === 'POST' && $path === '/auth/initial-password') {
        setInitialPassword($owner, passwordInput(jsonBody()['password'] ?? null));
        respond(null);
    }
    $path = resolvePublicPath($path, $owner);
    if ($path === '/search' && $method === 'GET') respond(searchCards($owner));
    if ($path === '/trash' && $method === 'GET') respond(trashContents($owner));
    if ($path === '/capture' && $method === 'POST') respond(captureCard($owner, jsonBody()), 201);
    if ($path === '/links') {
        if ($method === 'GET') respond(linkRows($owner));
        if ($method === 'PUT') {
            $body = jsonBody(); respond(ownedTransaction($owner, static fn(): array => putLink($owner, $body)));
        }
        if ($method === 'PATCH') respond(rewireLink($owner, jsonBody()));
        if ($method === 'DELETE') {
            $body = jsonBody(); ownedTransaction($owner, static fn() => deleteLink($owner, $body)); respond(null);
        }
    }
    if ($path === '/projects' && $method === 'GET') {
        respond(projectList($owner));
    }
    if ($path === '/projects/import-guest' && $method === 'POST') respond(importGuestProject($owner, jsonBody()), 201);
    if ($path === '/projects' && $method === 'POST') {
        respond(templateProject($owner, jsonBody()), 201);
    }
    if ($method === 'POST' && preg_match('~^/projects/(\d+)/invitations$~', $path, $match)) {
        inviteToProject(positiveId($match[1]), $user, jsonBody());
        respond(null, 201);
    }
    if ($method === 'POST' && preg_match('~^/projects/(\d+)/cursors$~', $path, $match)) {
        respond(boardCursors(positiveId($match[1]), $owner, jsonBody()));
    }
    if (preg_match('~^/projects/(\d+)/(restore|export)$~', $path, $match)) {
        $id = positiveId($match[1]);
        if ($match[2] === 'export' && $method === 'GET') respond(exportProject($id, $owner));
        if ($match[2] === 'restore' && $method === 'POST') {
            respond(ownedTransaction($owner, static function () use ($id, $owner): array {
                if (!query('SELECT id FROM projects WHERE id=? AND owner_id=?', [$id, $owner])->fetch()) fail(404, 'Проект не найден.');
                query('UPDATE project_details SET deleted_at=NULL WHERE project_id=?', [$id]);
                return project($id, $owner);
            }));
        }
    }
    if (preg_match('~^/projects/(\d+)$~', $path, $match)) {
        $id = positiveId($match[1]); project($id, $owner);
        if ($method === 'PATCH') {
            $name = text(jsonBody()['name'] ?? '');
            respond(ownedTransaction($owner, static function () use ($id, $owner, $name): array {
                $current = project($id, $owner);
                requireProjectOwner($current);
                if ($current['name'] === $name) return $current;
                query('UPDATE projects SET name=?,updated_at=CURRENT_TIMESTAMP(6) WHERE id=? AND owner_id=?', [$name, $id, $owner]);
                return project($id, $owner);
            }));
        }
        if ($method === 'DELETE') {
            ownedTransaction($owner, static function () use ($id, $owner): void {
                $current = project($id, $owner);
                requireProjectOwner($current);
                if ($current['inbox']) fail(422, 'Входящие нельзя удалить. Переместите или удалите отдельные записи.');
                query('INSERT INTO project_details(project_id,deleted_at) VALUES(?,CURRENT_TIMESTAMP) ON DUPLICATE KEY UPDATE deleted_at=CURRENT_TIMESTAMP', [$id]);
            }); respond(null);
        }
        if ($method === 'GET') respond(project($id, $owner));
    }
    if (preg_match('~^/projects/(\d+)/marks$~', $path, $match)) {
        $id = positiveId($match[1]); project($id, $owner);
        if ($method === 'POST') respond(createBoardMark($id, $owner, jsonBody()), 201);
        if ($method === 'GET') {
            requireProjectBoard($_GET['folder'] ?? null);
            respond(array_map(__NAMESPACE__ . '\\boardMarkOutput', query('SELECT * FROM board_marks WHERE project_id=? ORDER BY id', [$id])->fetchAll()));
        }
    }
    if ($method === 'POST' && preg_match('~^/projects/(\d+)/trash-selection$~', $path, $match)) {
        trashBoardSelection(positiveId($match[1]), $owner, jsonBody());
        respond(null);
    }
    if ($method === 'POST' && preg_match('~^/projects/(\d+)/move-selection$~', $path, $match)) {
        respond(moveBoardSelection(positiveId($match[1]), $owner, jsonBody()));
    }
    if (preg_match('~^/marks/(\d+)$~', $path, $match) && in_array($method, ['PATCH', 'DELETE'], true)) {
        respond(changeBoardMark(positiveId($match[1]), $owner, $method === 'PATCH' ? jsonBody() : null));
    }
    if (preg_match('~^/projects/(\d+)/cards$~', $path, $match)) {
        $id = positiveId($match[1]); project($id, $owner);
        if ($method === 'GET') {
            requireProjectBoard($_GET['folder'] ?? null);
            respond(array_map(static fn(array $row): array => cardOutput($row, $owner), query('SELECT c.* FROM cards c LEFT JOIN card_details d ON d.card_id=c.id WHERE c.project_id=? AND d.deleted_at IS NULL ORDER BY c.id', [$id])->fetchAll()));
        }
        if ($method === 'POST') {
            $body = jsonBody(); $point = coordinates($body['coordinates'] ?? ['x' => 80, 'y' => 80]);
            requireProjectBoard($body['folder'] ?? null);
            if (($body['kind'] ?? 'record') !== 'record') fail(422, 'Можно создать только запись.');
            $parent = empty($body['parent']) ? null : positiveId($body['parent']);
            $created = ownedTransaction($owner, static function () use ($id, $owner, $parent, $point, $body): array {
                project($id, $owner, true); validateParent($parent, $id, null);
                query('INSERT INTO cards(public_id,project_id,parent_id,name,x,y) VALUES(?,?,?,?,?,?)', [newPublicId(), $id, $parent, text($body['name'] ?? 'Без имени'), $point['x'], $point['y']]);
                $cardId = (int) database()->lastInsertId();
                if (!empty($body['content'])) fail(422, 'Используйте блоки записи.');
                saveDocument($cardId, $body['document'] ?? noteDocument(''));
                syncCardMedia($cardId, $owner);
                if ($parent !== null) putLink($owner, ['source' => $parent, 'target' => $cardId]);
                touchCard($cardId);
                return cardOutput(cardRow($cardId, $owner), $owner);
            });
            respond($created, 201);
        }
    }
    if ($method === 'POST' && preg_match('~^/cards/(\d+)/copy$~', $path, $match)) {
        respond(copyBoardCard(positiveId($match[1]), $owner, jsonBody()), 201);
    }
    if ($method === 'PATCH' && preg_match('~^/cards/(\d+)/appearance$~', $path, $match)) {
        $id = positiveId($match[1]);
        $body = jsonBody();
        respond(ownedTransaction($owner, static function () use ($id, $owner, $body): array {
            $row = cardRow($id, $owner);
            if (!$body || array_diff(array_keys($body), ['lineColor', 'reaction'])) fail(422, 'Укажите цвет или реакцию.');
            if (array_key_exists('lineColor', $body)) {
                $row['line_color'] = cardLineColor($body['lineColor']);
                query('UPDATE cards SET line_color=? WHERE id=?', [$row['line_color'], $id]);
            }
            if (array_key_exists('reaction', $body)) setCardReaction($id, $owner, $body['reaction']);
            return cardOutput($row, $owner);
        }));
    }
    if (preg_match('~^/cards/(\d+)/(restore|metadata|visit|move)$~', $path, $match)) {
        $id = positiveId($match[1]); $operation = $match[2];
        if ($method === 'POST') {
            $body = jsonBody();
            respond(ownedTransaction($owner, static function () use ($id, $owner, $operation, $body): array {
                $row = cardRow($id, $owner, $operation === 'restore');
                $project = project((int) $row['project_id'], $owner);
                if ($operation === 'restore') {
                    $restored = query('UPDATE card_details SET deleted_at=NULL WHERE card_id=? AND deleted_at IS NOT NULL', [$id]);
                    if ($restored->rowCount()) touchProject((int) $row['project_id']);
                }
                if ($operation === 'metadata') {
                    requireProjectOwner($project);
                    if (!is_bool($body['pinned'] ?? null)) fail(422, 'Укажите состояние закрепления.');
                    query('INSERT INTO card_details(card_id,pinned) VALUES(?,?) ON DUPLICATE KEY UPDATE pinned=VALUES(pinned)', [$id, (int) $body['pinned']]);
                }
                if ($operation === 'visit' && $project['access'] === 'owner') query('INSERT INTO card_details(card_id,opened_at) VALUES(?,CURRENT_TIMESTAMP(6)) ON DUPLICATE KEY UPDATE opened_at=CURRENT_TIMESTAMP(6)', [$id]);
                if ($operation === 'move') moveCardToBoard($row, $owner, $body);
                return cardOutput(cardRow($id, $owner), $owner);
            }));
        }
    }
    if (preg_match('~^/cards/(\d+)(/position)?$~', $path, $match)) {
        $id = positiveId($match[1]);
        $includeDeleted = $method === 'GET' && empty($match[2]) && ($_GET['includeDeleted'] ?? '') === '1';
        $row = cardRow($id, $owner, $includeDeleted);
        if ($method === 'GET' && empty($match[2])) respond(cardOutput($row, $owner));
        if ($method === 'PUT' && empty($match[2])) respond(saveCard($id, $owner, jsonBody()));
        if ($method === 'PATCH' && !empty($match[2])) respond(saveCard($id, $owner, jsonBody(), true));
        if ($method === 'DELETE' && empty($match[2])) {
            ownedTransaction($owner, static function () use ($id, $owner): void {
                $card = cardRow($id, $owner);
                trashCard($card);
            }); respond(null);
        }
    }
    if ($method === 'POST' && $path === '/preview') respond(preview(text(jsonBody()['url'] ?? '', 2048)));
    if ($method === 'POST' && $path === '/media') {
        $file = $_FILES['file'] ?? null;
        if (!$file || $file['error'] !== UPLOAD_ERR_OK || $file['size'] > 5 * 1024 * 1024) fail(422, 'Выберите файл до 5 МБ.');
        $mime = (new \finfo(FILEINFO_MIME_TYPE))->file($file['tmp_name']);
        $kind = $_POST['kind'] ?? null;
        if ($kind === 'file') $mime = 'application/octet-stream';
        elseif ($kind === 'image' && !in_array($mime, ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], true)) fail(422, 'Выберите изображение JPEG, PNG, WebP или GIF.');
        elseif (!in_array($mime, ['image/jpeg','image/png','image/webp','image/gif','audio/mpeg','audio/ogg','audio/wav','audio/x-wav','audio/mp4','video/mp4','video/webm'], true)) fail(422, 'Этот тип файла не поддерживается.');
        $id = bin2hex(random_bytes(16));
        query('INSERT INTO media(id,owner_id,filename,mime,content) VALUES(?,?,?,?,?)', [$id, $owner, text(basename($file['name']), 255), $mime, file_get_contents($file['tmp_name'])]);
        $prefix = strstr(parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH), '/api/', true) ?: '';
        respond(['url' => $prefix . '/api/media/' . $id], 201);
    }
    if ($method === 'GET' && preg_match('~^/media/([a-f0-9]{32})$~', $path, $match)) {
        $file = accessibleMedia($match[1], $owner);
        if (!$file) fail(404, 'Файл не найден.');
        header('Content-Type: ' . $file['mime']); header('Content-Length: ' . strlen($file['content']));
        if ($file['mime'] === 'application/octet-stream') {
            header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($file['filename']));
        } else header('Content-Disposition: inline');
        echo $file['content']; exit;
    }
    fail(404, 'Маршрут не найден.');
}

try { route(); }
catch (\Throwable $error) {
    $status = $error instanceof HttpError ? $error->status : 500;
    http_response_code($status);
    if ($status === 500) error_log('Memo request failed: ' . get_class($error));
    echo json_encode(['ok' => false, 'error' => $error instanceof HttpError ? $error->getMessage() : 'Не удалось выполнить запрос.'], JSON_UNESCAPED_UNICODE | JSON_INVALID_UTF8_SUBSTITUTE);
}
