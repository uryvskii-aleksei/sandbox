<?php
declare(strict_types=1);
namespace Memo;

function guestList(mixed $value): array
{
    if (!is_array($value) || !array_is_list($value)) fail(422, 'Некорректное гостевое полотно.');
    foreach ($value as $item) {
        if (!is_array($item)) fail(422, 'Некорректный элемент гостевого полотна.');
    }
    return $value;
}

function requireGuestDag(array $incoming, array $outgoing, string $message): void
{
    $ready = array_keys($incoming, 0, true);
    $visited = 0;
    while ($ready) {
        $source = array_pop($ready);
        $visited++;
        foreach ($outgoing[$source] ?? [] as $target) {
            if (--$incoming[$target] === 0) $ready[] = $target;
        }
    }
    if ($visited !== count($incoming)) fail(422, $message);
}

function importGuestProject(int $owner, array $body): array
{
    if (!isset($body['requestId'])) fail(422, 'Укажите идентификатор переноса.');
    return receipted($owner, 'import-guest', $body, static function () use ($owner, $body): array {
        $name = text($body['name'] ?? '');
        $cards = [];
        foreach (guestList($body['cards'] ?? null) as $card) {
            $id = positiveId($card['id'] ?? null);
            requireProjectBoard($card['folder'] ?? null);
            if (isset($cards[$id]) || ($card['kind'] ?? 'record') !== 'record') fail(422, 'Некорректная карточка.');
            $cards[$id] = [
                'name' => text($card['name'] ?? ''),
                'point' => coordinates($card['coordinates'] ?? null),
                'size' => cardSize($card['size'] ?? null),
                'autoHeight' => cardAutoHeight($card['autoHeight'] ?? true),
                'lineColor' => cardLineColor($card['lineColor'] ?? '#1f408a'),
                'reaction' => $card['reaction'] ?? null,
                'document' => $card['document'] ?? noteDocument(''),
            ];
        }
        $incoming = array_fill_keys(array_keys($cards), 0);
        $links = [];
        $outgoing = [];
        foreach (guestList($body['links'] ?? null) as $link) {
            $source = positiveId($link['source'] ?? null);
            $target = positiveId($link['target'] ?? null);
            if (!isset($cards[$source], $cards[$target]) || isset($links[$source][$target])) fail(422, 'Некорректная связь гостевого полотна.');
            $links[$source][$target] = text($link['label'] ?? '', 128, true);
            $outgoing[$source][] = $target;
            $incoming[$target]++;
        }
        requireGuestDag($incoming, $outgoing, 'Гостевые связи образуют цикл.');

        query('INSERT INTO projects(public_id,owner_id,name) VALUES(?,?,?)', [newPublicId(), $owner, $name]);
        $projectId = (int) database()->lastInsertId();
        $map = [];
        foreach ($cards as $id => $card) {
            query('INSERT INTO cards(public_id,project_id,name,x,y,width,height,auto_height,line_color) VALUES(?,?,?,?,?,?,?,?,?)',
                [newPublicId(),$projectId,$card['name'],$card['point']['x'],$card['point']['y'],
                    $card['size']['width'],$card['size']['height'],(int) $card['autoHeight'],$card['lineColor']]);
            $map[$id] = (int) database()->lastInsertId();
            if ($card['reaction'] !== null) setCardReaction($map[$id], $owner, $card['reaction']);
            saveDocument($map[$id], $card['document']);
            syncCardMedia($map[$id], $owner);
        }
        foreach ($links as $source => $targets) {
            foreach ($targets as $target => $label) {
                query('INSERT INTO card_links(source_id,target_id,label) VALUES(?,?,?)', [$map[$source], $map[$target], $label]);
                query('UPDATE cards SET parent_id=COALESCE(parent_id,?) WHERE id=?', [$map[$source], $map[$target]]);
            }
        }
        foreach (guestList($body['marks'] ?? null) as $mark) {
            requireProjectBoard($mark['folder'] ?? null);
            storeBoardMark($projectId, $mark);
        }
        $project = project($projectId, $owner);
        if ($map) $project['cardIds'] = $map;
        return $project;
    });
}
