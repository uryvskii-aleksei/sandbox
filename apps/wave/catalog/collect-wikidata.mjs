import { execFile } from 'node:child_process';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { normalizeName } from '../site/selection.mjs';
import { youtubeClipId } from '../site/youtube.mjs';

const curl = promisify(execFile);
const scope = `
  VALUES ?kind { wd:Q193977 wd:Q7366 wd:Q2188189 wd:Q134556 }
  ?item wdt:P31 ?kind; wdt:P1651 ?video; wdt:P175 ?artist.
`;
const candidateQuery = `
  SELECT ?item ?video ?artist ?itemLabel ?artistLabel WHERE {
    { SELECT DISTINCT ?item ?video ?artist WHERE { ${scope} } }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en,ru,es,pt,fr,ja,ko,de,it". }
  }
`;
const clipGenreQuery = `
  SELECT ?item ?genreLabel WHERE {
    { SELECT DISTINCT ?item ?genre WHERE { ${scope} ?item wdt:P136 ?genre. } }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  }
`;

async function tsv(directory, filename, query) {
  const file = join(directory, filename);
  try {
    return await readFile(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  try {
    await curl('curl', [
      '-fsS',
      '--compressed',
      '--connect-timeout',
      '10',
      '--max-time',
      '180',
      '--retry',
      '3',
      '--retry-max-time',
      '180',
      '-A',
      'Amodu Wave catalog/1.0 (https://amodu.ru/wave/)',
      '-H',
      'Accept: text/tab-separated-values',
      '--get',
      'https://query.wikidata.org/sparql',
      '--data-urlencode',
      'query=' + query,
      '-o',
      file + '.part',
    ]);
  } catch (error) {
    throw new Error(
      'Wikidata, ' + filename + '. ' + (error.stderr?.trim() || 'Ошибка соединения.'),
    );
  }
  const content = await readFile(file + '.part', 'utf8');
  if (!content.startsWith('?') || !content.endsWith('\n'))
    throw new Error('Неполный ответ Wikidata.');
  await rename(file + '.part', file);
  return content;
}

function rows(tsv) {
  return tsv
    .trimEnd()
    .split(/\r?\n/)
    .slice(1)
    .map((line) => line.split('\t'));
}

function label(value) {
  const match = /^("(?:[^"\\]|\\.)*")(?:@[\w-]+)?$/.exec(value);
  if (!match) return '';
  const text = JSON.parse(match[1]).trim();
  return /^Q[0-9]+$/.test(text) ? '' : text;
}

function qid(value) {
  return /\/(Q[0-9]+)>$/.exec(value)?.[1];
}

const genres = new Map([
  ['metal', /metal|grindcore|metalcore/],
  ['hip-hop', /\bhip hop\b|\brap\b|grime/],
  ['jazz', /jazz|bebop|swing music/],
  ['blues', /blues/],
  ['classical', /classical|baroque|opera|chamber music|symphon/],
  [
    'electronic',
    /electronic|ambient|techno|synthwave|dubstep|drum and bass|trance|house music|disco/,
  ],
  ['folk', /folk|traditional music|celtic music|bluegrass|flamenco/],
  ['country', /country|americana/],
  ['reggae', /reggae|dancehall|ska\b/],
  ['rnb', /r b|rhythm and blues|soul music|\bfunk\b/],
  ['latin', /latin|salsa music|samba|bachata|reggaeton/],
  ['rock', /rock|grunge|punk|hardcore|britpop/],
  ['indie', /\bindie\b/],
  ['pop', /pop|europop/],
  ['chanson', /chanson|romance song/],
]);

function tags(labels) {
  const result = new Set();
  for (const value of labels) {
    const name = normalizeName(value);
    for (const [genre, pattern] of genres) {
      if (pattern.test(name)) result.add(genre);
    }
  }
  return [...genres.keys()].filter((genre) => result.has(genre));
}

function genreIndex(data) {
  const index = new Map();
  for (const [uri, genre] of rows(data)) {
    const id = qid(uri);
    const name = label(genre);
    if (!id || !name) continue;
    if (!index.has(id)) index.set(id, []);
    index.get(id).push(name);
  }
  return index;
}

const directory = resolve(process.argv[2] ?? '');
if (!process.argv[2]) throw new Error('Укажите рабочий каталог для выгрузки Wikidata.');
await mkdir(directory, { recursive: true });
const candidates = rows(await tsv(directory, 'candidate-items.tsv', candidateQuery));
const clipGenres = genreIndex(await tsv(directory, 'clip-genres.tsv', clipGenreQuery));
const artistIds = [...new Set(candidates.map((row) => qid(row[2])).filter(Boolean))].sort();
const artistGenres = new Map();
for (let offset = 0; offset < artistIds.length; offset += 250) {
  const ids = artistIds.slice(offset, offset + 250).map((id) => 'wd:' + id);
  const query = `
    SELECT ?artist ?genreLabel WHERE {
      VALUES ?artist { ${ids.join(' ')} }
      ?artist wdt:P136 ?genre.
      SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
    }
  `;
  const data = await tsv(directory, `artist-genres-${offset}.tsv`, query);
  for (const [id, values] of genreIndex(data)) artistGenres.set(id, values);
  if (offset % 1000 === 0) {
    console.log(`Жанры обработаны для ${offset + ids.length} из ${artistIds.length} исполнителей.`);
  }
}

const legacy = JSON.parse(await readFile(new URL('../site/catalog.json', import.meta.url), 'utf8'));
const aliases = new Map(
  legacy
    .filter((clip) => clip.aliases?.length)
    .map((clip) => [normalizeName(clip.artist), clip.aliases]),
);
const knownArtists = new Map(legacy.map((clip) => [normalizeName(clip.artist), clip.tags]));
const byVideo = new Map();
for (const [itemUri, videoLiteral, artistUri, titleLiteral, artistLiteral] of candidates) {
  const item = qid(itemUri);
  const performer = qid(artistUri);
  const videoId = label(videoLiteral);
  const title = label(titleLiteral);
  const artist = label(artistLiteral);
  if (!item || !performer || !youtubeClipId(videoId) || !title || !artist) continue;
  if (!byVideo.has(videoId))
    byVideo.set(videoId, { title, artists: new Set(), items: new Set(), performers: new Set() });
  const match = byVideo.get(videoId);
  match.artists.add(artist);
  match.items.add(item);
  match.performers.add(performer);
}

const result = [...byVideo].map(([videoId, { title, artists, items, performers }]) => {
  const names = [...artists].sort();
  const tagged = tags([...items].flatMap((id) => clipGenres.get(id) ?? []));
  const inferred = tags([...performers].flatMap((id) => artistGenres.get(id) ?? []));
  const known = names.flatMap((name) => knownArtists.get(normalizeName(name)) ?? []);
  const namesForSearch = [
    ...new Set(names.flatMap((name) => aliases.get(normalizeName(name)) ?? [])),
  ];
  const clipTags = tagged.length ? tagged : known.length ? [...new Set(known)] : inferred;
  return {
    videoId,
    artist: names.join(' & '),
    title,
    tags: clipTags.length ? clipTags : ['other'],
    ...(namesForSearch.length ? { aliases: namesForSearch } : {}),
    wikidata: [...items].sort(),
  };
});
for (const video of [
  {
    videoId: 'JZpxaiNV_sM',
    artist: 'Bloodhound Gang',
    title: 'Foxtrot Uniform Charlie Kilo',
    tags: ['rock', 'alternative'],
  },
  {
    videoId: 'vabnZ9-ex7o',
    artist: 'Nirvana',
    title: 'Come as You Are',
    tags: ['rock', 'grunge', 'alternative'],
  },
]) {
  if (byVideo.has(video.videoId)) continue;
  result.push({ ...video, aliases: aliases.get(normalizeName(video.artist)) });
}
result.sort(
  (a, b) =>
    a.artist.localeCompare(b.artist) ||
    a.title.localeCompare(b.title) ||
    a.videoId.localeCompare(b.videoId),
);
const file = join(directory, 'youtube-candidates.json');
await writeFile(file + '.part', JSON.stringify(result));
await rename(file + '.part', file);
console.log(
  `Кандидаты: ${result.length}, исполнители Wikidata: ${artistIds.length}, с определённым жанром: ${result.filter((clip) => clip.tags[0] !== 'other').length}.`,
);
