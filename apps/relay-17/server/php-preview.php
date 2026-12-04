<?php

declare(strict_types=1);

$path = parse_url($_SERVER['REQUEST_URI'] ?? '', PHP_URL_PATH);
if (is_string($path) && (str_starts_with($path, '/quarantine/api/') || str_starts_with($path, '/relay-17/api/'))) {
    require __DIR__ . '/../dist/api.php';
    return;
}

http_response_code(404);
