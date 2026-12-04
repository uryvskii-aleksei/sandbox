<?php
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$source = dirname(__DIR__) . '/src/bootstrap.php';
require_once is_file($source) ? $source : dirname(__DIR__) . '/backend/bootstrap.php';
$backend = is_file($source) ? dirname($source) : dirname(__DIR__) . '/backend';
require_once $backend . '/cards.php';
require_once $backend . '/media.php';
$schema = file_get_contents(__DIR__ . '/schema.sql');
\Memo\database()->exec($schema);
$pdo = \Memo\database();
$markKind = $pdo->query("SHOW COLUMNS FROM board_marks WHERE Field = 'kind'")->fetch();
$supportedMarkKinds = "enum('label','line','square','stroke')";
if ($markKind['Type'] !== $supportedMarkKinds) {
    if (str_contains($markKind['Type'], "'circle'") &&
        $pdo->query("SELECT 1 FROM board_marks WHERE kind='circle' LIMIT 1")->fetchColumn()) {
        throw new RuntimeException('В базе есть сохранённые круги. Изменение схемы разметки остановлено.');
    }
    // В строгом режиме параллельно добавленный круг останавливает ALTER TABLE.
    $sqlMode = $pdo->query('SELECT @@SESSION.sql_mode')->fetchColumn();
    $pdo->exec("SET SESSION sql_mode=CONCAT_WS(',', NULLIF(@@SESSION.sql_mode, ''), 'STRICT_ALL_TABLES')");
    try {
        $pdo->exec("ALTER TABLE board_marks MODIFY COLUMN kind $supportedMarkKinds NOT NULL");
    } finally {
        \Memo\query('SET SESSION sql_mode=?', [$sqlMode]);
    }
}
$passwordHash = $pdo->query("SHOW COLUMNS FROM users WHERE Field = 'password_hash'")->fetch();
if ($passwordHash && $passwordHash['Null'] === 'NO') {
    $pdo->exec('ALTER TABLE users MODIFY COLUMN password_hash VARCHAR(255) NULL');
}
if (!$pdo->query("SHOW COLUMNS FROM users WHERE Field = 'password_from_verified_email'")->fetch()) {
    $pdo->exec('ALTER TABLE users ADD COLUMN password_from_verified_email BOOLEAN NOT NULL DEFAULT FALSE');
}
$oldCursorBoard = $pdo->query("SHOW COLUMNS FROM board_cursors WHERE Field = 'folder_id'")->fetch();
if ($oldCursorBoard && $oldCursorBoard['Default'] === null) {
    $pdo->exec('ALTER TABLE board_cursors ALTER COLUMN folder_id SET DEFAULT 0');
}
foreach (['width' => 188, 'height' => 94] as $column => $default) {
    $definition = $pdo->query("SHOW COLUMNS FROM cards WHERE Field = '$column'")->fetch();
    if (!$definition) {
        $pdo->exec("ALTER TABLE cards ADD COLUMN $column SMALLINT UNSIGNED NOT NULL DEFAULT $default");
    } elseif ((int) $definition['Default'] !== $default) {
        $pdo->exec("ALTER TABLE cards ALTER COLUMN $column SET DEFAULT $default");
    }
}
if (!$pdo->query("SHOW COLUMNS FROM cards WHERE Field = 'auto_height'")->fetch()) {
    $pdo->exec('ALTER TABLE cards ADD COLUMN auto_height TINYINT(1) NOT NULL DEFAULT 1');
}
if (!$pdo->query("SHOW COLUMNS FROM cards WHERE Field = 'line_color'")->fetch()) {
    $pdo->exec("ALTER TABLE cards ADD COLUMN line_color CHAR(7) NOT NULL DEFAULT '#1f408a'");
}
if (!$pdo->query("SHOW COLUMNS FROM board_cursors WHERE Field = 'has_cursor'")->fetch()) {
    $pdo->exec('ALTER TABLE board_cursors ADD COLUMN has_cursor BOOLEAN NOT NULL DEFAULT TRUE');
}
if (!$pdo->query("SHOW COLUMNS FROM board_marks WHERE Field = 'stroke_points'")->fetch()) {
    $pdo->exec('ALTER TABLE board_marks ADD COLUMN stroke_points JSON NULL');
}
if (!$pdo->query("SHOW COLUMNS FROM board_marks WHERE Field = 'label_scale'")->fetch()) {
    $pdo->exec('ALTER TABLE board_marks ADD COLUMN label_scale DOUBLE NOT NULL DEFAULT 1');
}
if (!$pdo->query("SHOW COLUMNS FROM projects WHERE Field = 'updated_at'")->fetch()) {
    $pdo->exec('ALTER TABLE projects ADD COLUMN updated_at DATETIME(6) NULL');
}
foreach (['projects', 'cards'] as $table) {
    if (!$pdo->query("SHOW COLUMNS FROM $table WHERE Field = 'public_id'")->fetch()) {
        $pdo->exec("ALTER TABLE $table ADD COLUMN public_id CHAR(33) CHARACTER SET ascii COLLATE ascii_bin NULL UNIQUE");
    }
    while ($rows = $pdo->query("SELECT id,public_id FROM $table WHERE public_id IS NULL ORDER BY id LIMIT 500")->fetchAll()) {
        foreach ($rows as $row) \Memo\ensurePublicId($table, $row);
    }
}
$pdo->beginTransaction();
try {
    $marker = $pdo->prepare('INSERT IGNORE INTO schema_migrations(name) VALUES(?)');
    $marker->execute(['compact-card-height-v1']);
    if ($marker->rowCount() === 1) {
        $pdo->exec('UPDATE cards SET height=70,version=version+1 WHERE height=190');
    }
    $marker->execute(['growing-card-title-v1']);
    if ($marker->rowCount() === 1) {
        $pdo->exec('UPDATE cards SET auto_height=0 WHERE height<>70 AND NOT (width=188 AND height IN (94,188))');
    }
    $marker->execute(['default-card-height-94-v1']);
    if ($marker->rowCount() === 1) {
        $pdo->exec('UPDATE cards SET height=94,version=version+1 WHERE auto_height=1 AND width=188 AND height<>94');
    }
    $marker->execute(['card-links-v1']);
    if ($marker->rowCount() === 1) {
        $pdo->exec("INSERT IGNORE INTO card_links(source_id,target_id) SELECT parent_id,id FROM cards WHERE parent_id IS NOT NULL");
    }
    $marker->execute(['project-activity-v1']);
    if ($marker->rowCount() === 1) {
        // У старых проектов используем сохранённые правки карточек. Первое открытие старой карточки могло создать обе даты сразу.
        $pdo->exec('UPDATE projects p JOIN (
            SELECT c.project_id, MAX(GREATEST(d.updated_at, COALESCE(d.deleted_at, d.updated_at))) AS last_edit
            FROM cards c JOIN card_details d ON d.card_id=c.id
            WHERE d.opened_at IS NULL OR d.opened_at<>d.updated_at OR d.deleted_at IS NOT NULL
            GROUP BY c.project_id
        ) activity ON activity.project_id=p.id
        SET p.updated_at=activity.last_edit WHERE p.updated_at IS NULL AND activity.last_edit>p.created_at');
    }
    $marker->execute(['card-media-v1']);
    if ($marker->rowCount() === 1) \Memo\migrateCardMedia();
    $pdo->commit();
} catch (\Throwable $error) {
    if ($pdo->inTransaction()) $pdo->rollBack();
    throw $error;
}
echo "Схема Memo готова.\n";
