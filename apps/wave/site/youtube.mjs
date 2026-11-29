const videoIdPattern = /^[A-Za-z0-9_-]{11}$/;

export function youtubeClipId(videoId) {
  if (typeof videoId !== 'string' || videoId.length !== 11 || !videoIdPattern.test(videoId))
    return null;
  // ID YouTube чувствительны к регистру, а ID оценок в Wave состоят из строчных букв и цифр.
  return 'youtube-' + Array.from(videoId, (char) => char.charCodeAt(0).toString(16)).join('');
}

export function youtubeEmbed(videoId) {
  return 'https://www.youtube-nocookie.com/embed/' + videoId;
}
