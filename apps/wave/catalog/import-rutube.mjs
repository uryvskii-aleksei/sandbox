import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { normalizeName } from '../site/selection.mjs';
import { artists, channels } from './rutube-sources.mjs';

const curl = promisify(execFile);
const api = 'https://rutube.ru/api/';
const videoId = /^[0-9a-f]{32}$/;
const ancillary =
  /тизер|сниппет|трейлер|б[эе]кстейдж|интервью|реакция|съ[её]мки клипа|урок|сборник|караоке|\b(?:backstage|making of|reaction|karaoke|cover|tutorial|teaser|trailer|lyrics?|official audio|audio only|visuali[sz]er|shorts)\b/iu;
const audio =
  /премьера (?:трека|песни)|аудиозапись|обложка|слова песни|перевод песни|под гитару|накопительная|полный альбом|\b(?:full album|instrumental cover|ai cover|slowed|sped up|nightcore)\b/iu;
const qualityMarks =
  /(?:клип|официальное видео|music video|official video|remaster|\d{3,4}p|[48]k|full hd)/iu;
const nonMusicTitle =
  /перевод (?:песни|на русский)|о ч[её]м читает|разбор|собрание сочинений|альбом целиком|все песни|хиты подряд|\b(?:acapella|a cappella|greatest hits|fan edit|fan made)\b/iu;
const nonArtist = /^(?:как\s|так\s|почему\s|история\s|премьера\s|учимся\s|сборник\s|истории\s)/iu;
const separator = /\s*[—–]\s*|\s+-\s*|\s*-\s+/u;
const collaborators = /\s+(?:feat\.?|ft\.?|with|x|×|и)\s+|\s*[,;&]\s*/iu;
const namedStyles = {
  metal: /#(?:metal|метал[л]?|metalcore|металкор|heavymetal)\b/iu,
  'hip-hop': /#(?:hip[_-]?hop|rap|рэп|хип[_-]?хоп|trap)\b/iu,
  electronic: /#(?:edm|techno|phonk|electronic|synthwave|электроника)\b/iu,
  jazz: /#(?:jazz|джаз)(?![\p{L}\p{N}])/iu,
  folk: /#(?:folk|фолк|folkmusic|этномузыка)(?![\p{L}\p{N}])/iu,
  rock: /#(?:rock|рок|русский_?рок|punkrock)(?![\p{L}\p{N}])/iu,
  pop: /#(?:pop|поп|попмузыка)(?![\p{L}\p{N}])/iu,
};
const knownNames = new Map(
  Object.entries(artists).flatMap(([genre, groups]) =>
    groups.flatMap((group) =>
      group
        .split(',')
        .flatMap((entry) => entry.split('|').map((name) => [normalizeName(name), genre])),
    ),
  ),
);
const searchSources = Object.entries(artists).flatMap(([genre, groups]) =>
  groups.flatMap((group) =>
    group.split(',').flatMap((entry) => {
      const names = entry.split('|');
      return names.map((query) => ({ query, names, genre, pages: 6 }));
    }),
  ),
);

export function parseClip(item, source) {
  const { id, title, duration, author } = item;
  const embed = 'https://rutube.ru/play/embed/' + id;
  if (
    !videoId.test(id) ||
    typeof title !== 'string' ||
    item.embed_url !== embed ||
    item.category?.id !== 6 ||
    item.is_hidden !== false ||
    item.is_adult !== false ||
    item.is_audio ||
    item.is_deleted ||
    item.is_paid ||
    item.is_club ||
    item.is_livestream ||
    !Number.isInteger(duration) ||
    duration < 75 ||
    duration > (['classical', 'jazz'].includes(source.genre) ? 1000 : 660) ||
    !author?.name?.trim() ||
    (source.channel && author.id !== source.channel) ||
    ancillary.test(title) ||
    audio.test(title)
  )
    return null;

  const line = title
    .replaceAll('&amp;', '&')
    .replace(/\s+/gu, ' ')
    .trim()
    .replace(/^премьера клипа[!:.\s]+/iu, '');
  const parts = line.split(separator);
  if (parts.length < 2) return null;
  const artist = parts.shift().trim();
  const expected = source.names?.find((name) => {
    const key = normalizeName(name);
    const credit = normalizeName(artist);
    return credit === key || (key.length >= 5 && credit.startsWith(key + ' '));
  });
  if (source.names && !expected) return null;

  const live =
    /\b(?:live|concert)\b|живое исполнение|на концерте|концерт|авторадио|дискотека/iu.test(line);
  let song = parts
    .join(' — ')
    .split(/\s*[•|]\s*/u)[0]
    .trim();
  song = song
    .replace(
      /\s*[([][^)\]]*(?:official|music video|клип|премьера|hd\b|\d{4}p|авторадио|дискотека|концерт|\blive\b)[^)\]]*[)\]].*$/iu,
      '',
    )
    .replace(/\s+(?:official(?: music)? video|музыкальный клип|\d{3,4}p)\b.*$/iu, '')
    .replace(/\s*—\s*(?:live|концерт|выступление).*$/iu, '')
    .trim()
    .replace(/^«(.+)»$/u, '$1');
  if (!artist || !song || artist.length > 90 || song.length > 125) return null;
  // В концертных архивах встречается обратный порядок с площадкой или автором в конце.
  if (
    (source.channel === 25833818 &&
      (/palace of sports|дворец спорта/iu.test(artist) ||
        /^(?:palace of sports|дворец спорта)/iu.test(song) ||
        /^(?:мумий тролль|mumiy troll)$/iu.test(song))) ||
    /^новинка\s+\d{4}$/iu.test(song)
  )
    return null;
  if (
    !source.names &&
    source.genre === 'pop' &&
    !live &&
    !qualityMarks.test(line) &&
    !qualityMarks.test(item.description ?? '')
  )
    return null;
  const artistName = source.names?.[0] ?? artist;
  const keywords = (item.description ?? '').slice(0, 6000);
  const marked = Object.entries(namedStyles).find(([, pattern]) => pattern.test(keywords))?.[0];
  const genre = source.names
    ? source.genre
    : (knownNames.get(normalizeName(artist)) ?? marked ?? source.genre);
  const poster = item.thumbnail_url;
  if (typeof poster !== 'string' || !poster.startsWith('https://pic.rtbcdn.ru/')) return null;
  return {
    clip: {
      id: 'rutube-' + id,
      provider: 'rutube',
      artist: artistName,
      title: song + (live ? ' (live)' : ''),
      tags: live ? [genre, 'live'] : [genre],
      ...(source.names?.length > 1 ? { aliases: source.names.slice(1) } : {}),
      credit: author.name.trim(),
      source: 'https://rutube.ru/video/' + id + '/',
      embed,
      poster,
    },
    priority: (source.names ? 4 : 0) + (item.is_official ? 2 : 0) + (item.has_high_quality ? 1 : 0),
  };
}

let requestStart = 0;
async function get(endpoint) {
  const now = Date.now();
  const startAt = Math.max(now, requestStart);
  requestStart = startAt + 85;
  if (startAt > now) await delay(startAt - now);
  const { stdout } = await curl(
    'curl',
    [
      '-fsS',
      '--compressed',
      '--connect-timeout',
      '5',
      '--max-time',
      '16',
      '--retry',
      '2',
      '--retry-max-time',
      '25',
      '-A',
      'Amodu Wave music video catalog/1.0 (https://amodu.ru/wave/)',
      api + endpoint,
    ],
    { maxBuffer: 5000000 },
  );
  return JSON.parse(stdout);
}

async function exists(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return undefined;
  }
}

async function store(file, data) {
  await writeFile(file + '.part', JSON.stringify(data));
  await rename(file + '.part', file);
}

async function collect(work, base, channelIds) {
  const cache = join(work, 'pages');
  await mkdir(cache, { recursive: true });
  const selected = channelIds.length
    ? channels.filter(([id]) => channelIds.includes(String(id)))
    : channels;
  if (channelIds.some((id) => !selected.some(([channel]) => String(channel) === id))) {
    throw new Error('Канал отсутствует в списке источников RUTUBE.');
  }
  const queue = [
    ...selected.map(([channel, genre, pages]) => ({ channel, genre, pages })),
    ...(channelIds.length ? [] : searchSources),
  ].map((source) => ({ source, page: 1 }));
  const candidates = new Map();
  const existing = new Set(base.map((clip) => clip.id));
  let completed = 0;
  let errors = 0;
  async function worker() {
    for (;;) {
      const job = queue.shift();
      if (!job) return;
      const { source, page } = job;
      const path = source.channel
        ? `video/person/${source.channel}/?page=${page}`
        : 'search/video/?' + new URLSearchParams({ query: source.query, page });
      const file = join(cache, createHash('sha256').update(path).digest('hex') + '.json');
      try {
        let data = await exists(file);
        if (!data) {
          const result = await get(path);
          if (!Array.isArray(result.results)) throw new Error('Некорректная страница RUTUBE');
          data = {
            next: Boolean(result.next && result.has_next),
            clips: result.results.map((item) => parseClip(item, source)).filter(Boolean),
          };
          await store(file, data);
        }
        for (const candidate of data.clips) {
          const { id } = candidate.clip;
          if (
            !existing.has(id) &&
            (!candidates.has(id) || candidates.get(id).priority < candidate.priority)
          ) {
            candidates.set(id, candidate);
          }
        }
        if (data.next && page < source.pages) queue.push({ source, page: page + 1 });
      } catch {
        errors++;
      }
      completed++;
      if (completed % 100 === 0)
        console.log(`Страницы: ${completed}, кандидаты: ${candidates.size}, ошибки: ${errors}.`);
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker));
  const result = [...candidates.values()].sort(
    (a, b) => b.priority - a.priority || a.clip.id.localeCompare(b.clip.id),
  );
  await store(join(work, 'rutube-candidates.json'), result);
  console.log(`Собрано ${result.length} кандидатов. Страницы: ${completed}, ошибки: ${errors}.`);
  return result;
}

export function permitsPlayback(play, id) {
  return (
    play.effective_video === id &&
    play.acl_access?.allowed === true &&
    play.has_video === true &&
    !play.is_adult &&
    !play.is_hidden &&
    !play.is_harm_health
  );
}

const editors = new Set([
  'авторадио',
  'navigator records',
  'союз мьюзик',
  'gutseriev media',
  'velvet music',
  'blackstar tv',
  'butman music',
  'radio maximum',
  'радио maximum',
]);

function sameCredit(credit, names) {
  const variants = new Set([
    normalizeName(credit),
    ...credit.split(collaborators).map(normalizeName),
  ]);
  return names.some((name) => variants.has(normalizeName(name)));
}

function review(entry) {
  const { clip, priority } = entry;
  if (
    nonArtist.test(clip.artist) ||
    nonMusicTitle.test(clip.title) ||
    ancillary.test(clip.title) ||
    audio.test(clip.title)
  )
    return null;
  const artist = clip.artist.replace(/^["«](.+)["»]$/u, '$1');
  const title = clip.title
    .replace(/\s*\(\s*(?:remaster|official\s+video|\d{3,4}p).*$/iu, '')
    .replace(/^["«](.+)["»]$/u, '$1')
    .trim();
  if (!artist || !title) return null;
  const preferred = editors.has(normalizeName(clip.credit)) || sameCredit(clip.credit, [artist]);
  return {
    clip: { ...clip, artist, title },
    priority: priority + (preferred ? 8 : 0),
    named: priority >= 4,
  };
}

async function verify(work, base, entries) {
  const cache = join(work, 'checked');
  await mkdir(cache, { recursive: true });
  const songKey = (clip) => normalizeName(clip.artist) + '•' + normalizeName(clip.title);
  const songs = new Set(base.map(songKey));
  const accepted = new Map();
  const candidates = entries
    .map(review)
    .filter(Boolean)
    .sort((a, b) => b.priority - a.priority || a.clip.id.localeCompare(b.clip.id));
  let index = 0;
  let complete = 0;
  let errors = 0;
  async function worker() {
    for (;;) {
      const entry = candidates[index++];
      if (!entry) return;
      const clip = entry.clip;
      const key = songKey(clip);
      if (!songs.has(key) && !accepted.has(key)) {
        const id = clip.id.slice(7);
        const file = join(cache, id + '.json');
        try {
          let allowed = await exists(file);
          if (allowed === undefined) {
            const play = await get('play/options/' + id + '/');
            const caption =
              typeof play.title === 'string'
                ? play.title.trim().replace(/^премьера клипа[!:.\s]+/iu, '')
                : '';
            const performer = caption.split(separator)[0];
            allowed =
              permitsPlayback(play, id) &&
              Boolean(caption) &&
              !nonMusicTitle.test(caption) &&
              !ancillary.test(caption) &&
              !audio.test(caption) &&
              (!entry.named || sameCredit(performer, [clip.artist, ...(clip.aliases ?? [])]));
            await store(file, allowed);
          }
          if (allowed && (!accepted.has(key) || accepted.get(key).priority < entry.priority)) {
            accepted.set(key, entry);
          }
        } catch {
          errors++;
        }
      }
      complete++;
      if (complete % 500 === 0)
        console.log(
          `Проверено: ${complete}/${candidates.length}, доступно: ${accepted.size}, ошибки: ${errors}.`,
        );
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  const clips = [...accepted.values()]
    .map(({ clip }) => clip)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!clips.length) throw new Error('Нет клипов с подтверждённой доступностью.');
  await store(join(work, 'catalog-rutube.json'), clips);
  console.log(`Готово: ${clips.length} новых клипов RUTUBE, ошибок проверки: ${errors}.`);
}

async function main() {
  const [mode, directory, ...channelIds] = process.argv.slice(2);
  if (!directory || !['collect', 'verify'].includes(mode))
    throw new Error('Укажите collect или verify и рабочий каталог.');
  const work = resolve(directory);
  const base = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  if (mode === 'collect') await collect(work, base, channelIds);
  else await verify(work, base, await exists(join(work, 'rutube-candidates.json')));
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
