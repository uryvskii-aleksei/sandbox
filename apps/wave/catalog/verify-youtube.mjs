import { readFile, rename, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { youtubeClipId, youtubeEmbed } from '../site/youtube.mjs';

const excludedVideo =
  /\b(?:official audio|audio only|lyric video|lyrics video|visuali[sz]er|karaoke|teaser|trailer)\b/iu;

export function candidateIndex(candidates) {
  const index = new Map();
  for (const item of candidates) {
    if (
      typeof item.videoId !== 'string' ||
      !youtubeClipId(item.videoId) ||
      typeof item.artist !== 'string' ||
      !item.artist.trim() ||
      typeof item.title !== 'string' ||
      !item.title.trim() ||
      !Array.isArray(item.tags) ||
      !item.tags.length ||
      !item.tags.every((tag) => typeof tag === 'string' && tag.trim()) ||
      (item.aliases &&
        (!Array.isArray(item.aliases) || !item.aliases.every((alias) => typeof alias === 'string')))
    ) {
      throw new Error('Некорректная запись списка кандидатов.');
    }
    if (!index.has(item.videoId)) index.set(item.videoId, item);
  }
  return index;
}

function durationSeconds(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(value);
  if (!match) return 0;
  return (Number(match[1]) || 0) * 3600 + (Number(match[2]) || 0) * 60 + (Number(match[3]) || 0);
}

export function verifiedClip(video, candidate, regions) {
  const { contentDetails, snippet, status } = video;
  const duration = durationSeconds(contentDetails?.duration);
  const restriction = contentDetails?.regionRestriction;
  if (
    !candidate ||
    candidate.videoId !== video.id ||
    status?.privacyStatus !== 'public' ||
    status?.embeddable !== true ||
    contentDetails?.contentRating?.ytRating === 'ytAgeRestricted' ||
    snippet?.liveBroadcastContent !== 'none' ||
    snippet?.categoryId !== '10' ||
    !snippet.channelTitle?.trim() ||
    !snippet.title?.trim() ||
    snippet.channelTitle.endsWith(' - Topic') ||
    excludedVideo.test(snippet.title) ||
    duration < 60 ||
    duration > 1800 ||
    regions.some((region) =>
      restriction?.allowed
        ? !restriction.allowed.includes(region)
        : restriction?.blocked?.includes(region),
    )
  ) {
    return null;
  }
  return {
    id: youtubeClipId(video.id),
    provider: 'youtube',
    videoId: video.id,
    artist: candidate.artist.trim(),
    title: candidate.title.trim(),
    tags: candidate.tags,
    ...(candidate.aliases?.length ? { aliases: candidate.aliases } : {}),
    credit: snippet.channelTitle,
    source: 'https://www.youtube.com/watch?v=' + video.id,
    embed: youtubeEmbed(video.id),
    ...(snippet.thumbnails?.high?.url ? { poster: snippet.thumbnails.high.url } : {}),
    duration,
  };
}

async function videos(key, ids) {
  const url = new URL('https://www.googleapis.com/youtube/v3/videos');
  url.search = new URLSearchParams({
    part: 'status,contentDetails,snippet',
    id: ids.join(','),
    fields:
      'items(id,status(embeddable,privacyStatus),contentDetails(duration,contentRating,regionRestriction),snippet(title,channelTitle,categoryId,liveBroadcastContent,thumbnails/high/url))',
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    let response;
    try {
      response = await fetch(url, {
        headers: { 'X-Goog-Api-Key': key },
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      if (attempt === 2) throw new Error('YouTube Data API недоступен.');
    }
    if (response?.ok) {
      const body = await response.json();
      if (!Array.isArray(body.items)) throw new Error('Неожиданный ответ YouTube Data API.');
      return body.items;
    }
    if (response && response.status < 500 && response.status !== 429) {
      const reason = (await response.json().catch(() => null))?.error?.errors?.[0]?.reason;
      throw new Error(
        'YouTube Data API вернул HTTP ' + response.status + (reason ? ' (' + reason + ').' : '.'),
      );
    }
    if (attempt < 2) await delay(1000 * 2 ** attempt);
  }
  throw new Error('YouTube Data API не ответил после повторных попыток.');
}

async function main() {
  const [candidatePath, output] = process.argv.slice(2);
  if (!candidatePath || !output)
    throw new Error('Укажите JSON кандидатов и путь к youtube-catalog.json.');
  const outputPath = resolve(output);
  if (basename(outputPath) !== 'youtube-catalog.json')
    throw new Error('Имя файла должно быть youtube-catalog.json.');
  const key = process.env.WAVE_YOUTUBE_API_KEY;
  if (!key) throw new Error('WAVE_YOUTUBE_API_KEY не задан.');
  const regions = (process.env.WAVE_YOUTUBE_REGIONS ?? 'RU')
    .toUpperCase()
    .split(',')
    .map((value) => value.trim());
  if (!regions.every((region) => /^[A-Z]{2}$/.test(region)))
    throw new Error('Укажите коды стран для проверки.');
  const candidates = candidateIndex(JSON.parse(await readFile(candidatePath, 'utf8')));
  const ids = [...candidates.keys()];
  const clips = [];
  const started = new Date();
  for (let offset = 0; offset < ids.length; offset += 50) {
    const batch = ids.slice(offset, offset + 50);
    const results = await videos(key, batch);
    const requested = new Set(batch);
    for (const item of results) {
      if (!requested.delete(item.id)) continue;
      const clip = verifiedClip(item, candidates.get(item.id), regions);
      if (clip) clips.push(clip);
    }
    if (offset % 1000 === 0)
      console.log(`Проверено ${offset + batch.length} из ${ids.length}. Доступно ${clips.length}.`);
  }
  if (!clips.length)
    throw new Error('Ни один клип не прошёл проверку. Предыдущий каталог сохранён.');
  const expiresAt = new Date(started.getTime() + 29 * 86400000).toISOString();
  const temporary = resolve(dirname(outputPath), '.youtube-catalog-' + process.pid + '.tmp');
  await writeFile(temporary, JSON.stringify({ version: 1, expiresAt, regions, clips }), {
    flag: 'wx',
    mode: 0o600,
  });
  await rename(temporary, outputPath);
  console.log(`Каталог YouTube: ${clips.length} из ${ids.length} кандидатов.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
