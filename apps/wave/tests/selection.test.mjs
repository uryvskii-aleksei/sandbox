import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseClip, permitsPlayback } from '../catalog/import-rutube.mjs';
import { searchClips } from '../site/library.mjs';
import { createPlaybackProgress, playbackSignal, watchedReplay } from '../site/playback.mjs';
import { clipGenre, isRutubeClipId, pickClip } from '../site/selection.mjs';

const seed = { id: 'seed', artist: 'A', tags: ['pop', 'dance'] };
const similar = { id: 'similar', artist: 'B', tags: ['pop', 'dance'] };
const unrelated = { id: 'unrelated', artist: 'C', tags: ['folk', 'slow'] };
const catalog = [seed, similar, unrelated];

function drawCount(station, ratings, options, accept) {
  return Array.from({ length: 100 }, (_, index) =>
    pickClip(station, ratings, { ...options, random: () => (index + 0.5) / 100 }),
  ).filter(accept).length;
}

test('массовый импорт RUTUBE отбирает отдельные музыкальные клипы с точным ID встраивания', () => {
  const id = 'a'.repeat(32);
  const item = {
    id,
    title: 'Linkin Park — Numb (Official Music Video)',
    duration: 186,
    author: { id: 142, name: 'Music channel' },
    category: { id: 6 },
    is_hidden: false,
    is_adult: false,
    embed_url: 'https://rutube.ru/play/embed/' + id,
    thumbnail_url: 'https://pic.rtbcdn.ru/example.jpg',
  };
  const source = { names: ['Linkin Park', 'Линкин Парк'], genre: 'rock' };
  const { clip } = parseClip(item, source);
  assert.equal(clip.id, 'rutube-' + id);
  assert.equal(clip.title, 'Numb');
  assert.equal(clip.credit, 'Music channel');
  assert.deepEqual(clip.aliases, ['Линкин Парк']);
  for (const changed of [
    { title: 'Linkin Park — Numb (Karaoke)' },
    { title: 'Linkin Park — Numb (Lyric Video)' },
    { title: 'Muse — Numb (Official Music Video)' },
    { duration: 25 },
    { is_paid: true },
    { category: { id: 13 } },
    { embed_url: 'https://rutube.ru/play/embed/' + 'b'.repeat(32) },
  ]) {
    assert.equal(parseClip({ ...item, ...changed }, source), null);
  }
  const band = { channel: 25833818, genre: 'rock' };
  const upload = { ...item, author: { id: band.channel, name: 'Мумий Тролль' } };
  for (const title of [
    'Лучи — Дворец спорта. Минск. 2010 — Мумий Тролль',
    'Vitamins — Mumiy Troll',
    'Nevesta? Palace of Sports — Minsk — 2010. Mumiy Troll',
  ]) {
    assert.equal(parseClip({ ...upload, title }, band), null);
  }
  assert.equal(
    parseClip({ ...upload, title: 'Илья Лагутенко &amp; Кудамир Катица — Раковина' }, band).clip
      .artist,
    'Илья Лагутенко & Кудамир Катица',
  );
  const options = { effective_video: id, acl_access: { allowed: true }, has_video: true };
  assert.equal(permitsPlayback(options, id), true);
  assert.equal(permitsPlayback({ ...options, acl_access: { allowed: false } }, id), false);
  assert.equal(permitsPlayback(options, 'b'.repeat(32)), false);
});

test('лайк и дизлайк меняют частоту клипов того же жанра от других исполнителей', () => {
  const similarCount = (rating) =>
    drawCount(catalog, { seed: rating }, { recent: ['seed'] }, (clip) => clip === similar);
  assert.ok(similarCount(1) > similarCount(0));
  assert.ok(similarCount(-1) < similarCount(0));
  assert.ok(similarCount(-1) > 0);
});

test('несколько досмотров усиливают жанровый сигнал, а явная оценка имеет приоритет', () => {
  const otherSeed = { ...seed, id: 'other-seed', artist: 'D' };
  const station = [seed, otherSeed, similar, unrelated];
  const count = (playback, ratings = {}) =>
    drawCount(
      station,
      ratings,
      { playback, recent: ['seed', 'other-seed'] },
      (clip) => clip === similar,
    );
  assert.ok(count({ seed: 1, 'other-seed': 1 }) > count({ seed: 1 }));
  assert.ok(count({ seed: 1 }) > count({}));
  assert.ok(count({ seed: -1 }) < count({}));
  assert.ok(count({ seed: -1 }) > 0);
  assert.equal(count({ seed: -1 }, { seed: 1 }), count({}, { seed: 1 }));
  assert.equal(count({ seed: 1 }, { seed: -1 }), count({}, { seed: -1 }));
  assert.equal(pickClip([seed], {}, { playback: { seed: -1 } }), seed);
});

test('доля просмотренного отличает ранний пропуск, поздний переход и досмотр', () => {
  assert.equal(playbackSignal('skip', 0, 180), 0);
  assert.equal(playbackSignal('skip', 1, 180), 0);
  assert.equal(playbackSignal('skip', 24, 180), -1);
  assert.equal(playbackSignal('skip', 24, 60), 0);
  assert.equal(playbackSignal('skip', 27, 180), -1);
  assert.equal(playbackSignal('skip', 28, 180), 0);
  assert.equal(playbackSignal('skip', 55, 600), 0);
  assert.equal(playbackSignal('skip', 117, 180), 1);
  assert.equal(playbackSignal('leave', 7, 180), 0);
  assert.equal(playbackSignal('leave', 170, 180), 1);
  assert.equal(playbackSignal('ended', 12, 180), 0);
  assert.equal(playbackSignal('ended', 170, 180), 1);
  assert.equal(playbackSignal('error', 3, 180), 0);
  assert.equal(playbackSignal('ended', 170, Infinity), 0);
  assert.equal(watchedReplay(89, 180), false);
  assert.equal(watchedReplay(90, 180), true);
  assert.equal(watchedReplay(90, NaN), false);
});

test('перемотка, пауза и повтор просмотренного отрезка не добавляют лишнее время', () => {
  const progress = createPlaybackProgress();
  progress.sample(0, 0);
  progress.sample(1, 1000);
  progress.sample(175, 2000);
  progress.sample(176, 3000);
  progress.interrupt();
  progress.sample(179, 9000);
  progress.sample(180, 10000);
  progress.sample(0, 11000);
  progress.sample(1, 12000);
  assert.equal(progress.watched, 3);
  assert.equal(playbackSignal('ended', progress.watched, 180), 0);
});

test('одна оценка заметно меняет частоту близкого жанра среди сотен клипов', () => {
  const rated = { id: 'rated', artist: 'Исполнитель', tags: ['synthwave', 'electronic'] };
  const station = [
    rated,
    ...Array.from({ length: 12 }, (_, index) => ({
      ...rated,
      id: `close-${index}`,
      artist: `Группа ${index}`,
    })),
    ...Array.from({ length: 200 }, (_, index) => ({
      id: `other-${index}`,
      artist: `Другой исполнитель ${index}`,
      tags: ['pop'],
    })),
  ];
  function countSimilar(rating) {
    let count = 0;
    for (let i = 0; i < 100; i++) {
      const clip = pickClip(
        station,
        { rated: rating },
        { recent: ['rated'], random: () => (i + 0.5) / 100 },
      );
      if (clip.id.startsWith('close-')) count++;
    }
    return count;
  }
  const baseline = countSimilar(0);
  // В новой подборке редкий жанр заметен ещё до первой оценки.
  assert.ok(baseline >= 25);
  assert.ok(countSimilar(1) >= baseline + 25);
  assert.ok(countSimilar(-1) <= baseline - 15);
});

test('после дизлайка предлагается другой исполнитель и жанр, если есть выбор', () => {
  const pop = { id: 'pop', artist: 'Ада', title: 'Утро', tags: ['pop'] };
  const same = { id: 'same', artist: 'Ада', title: 'Синтез', tags: ['electronic'] };
  const alike = { id: 'alike', artist: 'Дина', title: 'День', tags: ['pop'] };
  const different = { id: 'different', artist: 'Мира', title: 'Ночь', tags: ['jazz'] };
  const options = { recent: ['pop'], afterDislike: 'pop', random: () => 0 };
  const ratings = { pop: -1, same: 1 };
  assert.equal(pickClip([pop, same, alike, different], ratings, options), different);
  assert.equal(pickClip([pop, same, alike], ratings, options), alike);
  assert.equal(pickClip([pop, same], ratings, options), same);
});

test('серия дизлайков переключает жанры, пока есть ещё варианты', () => {
  const station = ['pop', 'jazz', 'folk', 'metal'].flatMap((genre) =>
    [1, 2].map((number) => ({
      id: `${genre}-${number}`,
      artist: `Исполнитель ${genre} ${number}`,
      tags: [genre],
    })),
  );
  const ratings = {};
  const recent = [];
  let clip = station[0];
  for (const genre of ['pop', 'jazz', 'folk', 'metal']) {
    assert.equal(clipGenre(clip), genre);
    ratings[clip.id] = -1;
    recent.push(clip.id);
    clip = pickClip(station, ratings, { recent, afterDislike: clip.id, random: () => 0 });
  }
  assert.ok(clip, 'Подборка продолжается, когда новые жанры закончились');
});

test('в стартовой подборке слышны разные жанры даже при большом архиве поп-клипов', () => {
  const clips = JSON.parse(readFileSync(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  // Группируем интервалы вероятности, чтобы шаг выборки не зависел от порядка строк каталога.
  const station = Object.values(Object.groupBy(clips, clipGenre)).flat();
  const draws = Array.from({ length: 200 }, (_, index) =>
    clipGenre(pickClip(station, {}, { random: () => (index + 0.5) / 200 })),
  );
  assert.ok(draws.filter((genre) => genre === 'pop').length <= 90);
  for (const genre of ['rock', 'metal', 'indie', 'folk', 'jazz', 'classical', 'electronic']) {
    assert.ok(draws.filter((draw) => draw === genre).length >= 5, genre);
  }
});

test('совместные исполнители учитываются при повторах, а дизлайк скрывает копии песни', () => {
  const collaboration = {
    id: 'joint',
    artist: 'Алёна feat. Артём',
    title: 'Вечер!',
    tags: ['pop'],
  };
  const copy = {
    ...collaboration,
    id: 'copy',
    artist: 'АРТЁМ × Алёна',
    title: '«Вечер»',
    provider: 'rutube',
  };
  const solo = { id: 'solo', artist: 'Артём', title: 'Дождь', tags: ['pop'] };
  const other = { id: 'other', artist: 'Лида', title: 'Город', tags: ['pop'] };
  const station = [collaboration, copy, solo, other];
  const options = { recent: ['joint'], random: () => 0.55 };
  assert.equal(pickClip(station, {}, options), other);
  assert.equal(pickClip(station, { joint: 1 }, options), other);
  assert.equal(pickClip(station, { joint: -1 }, { random: () => 0 }), solo);
  assert.ok([solo, other].includes(pickClip(station, { joint: -1 }, { random: () => 0.3 })));
});

test('плеер пропускает недоступные клипы и избегает повторов, пока есть выбор', () => {
  const options = { recent: ['seed', 'similar'], random: () => 0 };
  assert.equal(pickClip(catalog, {}, options), unrelated);
  assert.equal(pickClip(catalog, {}, { ...options, unavailable: new Set(['unrelated']) }), seed);
  assert.equal(pickClip(catalog, {}, { unavailable: new Set(catalog.map(({ id }) => id)) }), null);
});

test('клип с дизлайком пропускается даже после остальных клипов', () => {
  const ratings = { seed: -1, similar: -1 };
  assert.equal(pickClip(catalog, ratings, { recent: ['unrelated'], random: () => 0 }), unrelated);
  assert.equal(pickClip(catalog, { ...ratings, unrelated: -1 }), null);
  assert.equal(
    pickClip(catalog, { ...ratings, seed: 0 }, { recent: ['unrelated'], random: () => 0 }),
    seed,
  );
});

test('недавняя история мешает повторам даже после сильных лайков и новой загрузки', () => {
  const station = Array.from({ length: 24 }, (_, index) => ({ ...seed, id: `clip-${index}` }));
  const recent = [];
  for (let i = 0; i < 19; i++) {
    const savedHistory = JSON.parse(JSON.stringify(recent));
    const clip = pickClip(station, { 'clip-0': 1 }, { recent: savedHistory, random: () => 0 });
    assert.ok(!recent.includes(clip.id));
    recent.push(clip.id);
  }
});

test('первые пять автоматических выборов различаются жанрами даже после первого лайка', () => {
  const station = JSON.parse(
    readFileSync(new URL('../site/catalog.json', import.meta.url), 'utf8'),
  );
  const recent = [];
  const genres = new Set();
  for (let i = 0; i < 5; i++) {
    const clip = pickClip(
      station,
      { [recent[0]]: 1 },
      { recent, calibration: recent, random: () => 0 },
    );
    recent.push(clip.id);
    genres.add(clipGenre(clip));
  }
  assert.equal(genres.size, 5);
});

test('несколько лайков Дельфину сохраняют его жанр и дают послушать других исполнителей', () => {
  const station = JSON.parse(
    readFileSync(new URL('../site/catalog.json', import.meta.url), 'utf8'),
  );
  const dolphin = station.filter(({ artist }) => artist === 'Дельфин');
  assert.ok(dolphin.length >= 3);
  const recent = dolphin.slice(0, 3).map(({ id }) => id);
  const ratings = Object.fromEntries(recent.map((id) => [id, 1]));
  const genres = new Set(dolphin.slice(0, 3).map(clipGenre));
  const accept = (clip) => genres.has(clipGenre(clip)) && clip.artist !== 'Дельфин';
  assert.ok(
    drawCount(station, ratings, { recent }, accept) > drawCount(station, {}, { recent }, accept),
  );
  assert.equal(
    drawCount(station, ratings, { recent }, (clip) => clip.artist === 'Дельфин'),
    0,
  );
});

test('общая волна учитывает жанры владельца, когда у посетителя нет оценок', () => {
  const inGenre = (clip) => clipGenre(clip) === 'folk';
  const baseline = drawCount(catalog, {}, {}, inGenre);
  assert.ok(drawCount(catalog, {}, { waveGenres: ['folk'] }, inGenre) > baseline);
});

test('поиск находит исполнителей по названию, кириллице и частым опечаткам', () => {
  const clips = JSON.parse(readFileSync(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  const queries = [
    ['bloodhoudgand', 'Bloodhound Gang', 'The Bad Touch'],
    ['Bloodhound Gang', 'Bloodhound Gang', 'The Bad Touch'],
    ['Линкин Парк In The End', 'Linkin Park', 'In the End'],
    ['Limb Bizkit', 'Limp Bizkit', 'My Way'],
    ['Нирвана рок', 'Nirvana', 'Smells Like Teen Spirit'],
    ['АББА поп', 'ABBA', 'Dancing Queen'],
    ['Луи Армстронг джаз', 'Louis Armstrong', 'What a Wonderful World'],
    ['Мельница фолк', 'Мельница', 'Королевна (live)'],
  ];
  for (const [query, artist, title] of queries) {
    assert.ok(
      searchClips(clips, query).some((clip) => clip.artist === artist && clip.title === title),
      query,
    );
  }
  assert.deepEqual(searchClips(clips, ' … '), []);
});

test('в стартовом каталоге только клипы RUTUBE с уникальными ID, тегами и атрибуцией', () => {
  const clips = JSON.parse(readFileSync(new URL('../site/catalog.json', import.meta.url), 'utf8'));
  assert.equal(new Set(clips.map(({ id }) => id)).size, clips.length);
  assert.equal(new Set(clips.map(({ embed }) => embed)).size, clips.length);
  assert.deepEqual(new Set(clips.map(({ provider }) => provider)), new Set(['rutube']));
  assert.ok(
    clips.every(
      ({ id, artist, title, tags, credit }) =>
        isRutubeClipId(id) && artist && title && tags.length && credit,
    ),
  );
  for (const clip of clips) {
    const source = new URL(clip.source);
    assert.equal(source.origin, 'https://rutube.ru');
    assert.equal(clip.embed, `https://rutube.ru/play/embed/${clip.id.slice(7)}`);
    assert.equal(new URL(clip.poster).origin, 'https://pic.rtbcdn.ru');
    assert.equal(clip.video, undefined);
  }
});

test('подбор от клипа учитывает теги, пропускает копию песни и уважает дизлайки', () => {
  const anchor = { ...seed, title: 'Song' };
  const copy = { ...anchor, id: 'copy' };
  const options = { seed: anchor, calibration: ['seed'], random: () => 0 };
  const station = [anchor, copy, similar, unrelated];
  assert.equal(pickClip(station, {}, options), similar);
  assert.equal(pickClip(station, { similar: -1 }, options), unrelated);
});

test('концертная запись другого жанра не вытесняет клипы в духе выбранной песни', () => {
  const anchor = { ...seed, tags: ['pop', 'live'] };
  const otherLive = { ...unrelated, tags: ['metal', 'live'] };
  const station = [otherLive, anchor, similar];
  assert.equal(pickClip(station, {}, { seed: anchor, random: () => 0 }), similar);
});

test('режим открытий предпочитает новых исполнителей и продолжает знакомыми, когда новых нет', () => {
  const duet = { ...similar, artist: 'A feat. B' };
  const station = [seed, duet, unrelated];
  const options = { discoveries: true, playback: { seed: 1 }, random: () => 0 };
  assert.equal(pickClip(station, {}, options), unrelated);
  assert.equal(pickClip(station, { unrelated: -1 }, options), seed);
});
