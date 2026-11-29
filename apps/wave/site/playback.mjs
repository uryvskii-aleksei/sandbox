export function watchedSeconds(ranges) {
  let total = 0;
  for (let index = 0; index < ranges.length; index++) {
    total += ranges.end(index) - ranges.start(index);
  }
  return total;
}

function watchedShare(watched, duration) {
  if (!Number.isFinite(watched) || !Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(1, Math.max(0, watched / duration));
}

export function watchedReplay(watched, duration) {
  return watchedShare(watched, duration) >= 0.5;
}

export function playbackSignal(outcome, watched, duration) {
  const share = watchedShare(watched, duration);
  if (outcome === 'ended') return share >= 0.85 ? 1 : 0;
  if (outcome === 'leave') return share >= 0.65 ? 1 : 0;
  if (outcome !== 'skip') return 0;
  if (share >= 0.65) return 1;
  return watched >= 2 && watched <= 30 && share > 0 && share <= 0.15 ? -1 : 0;
}

export function createPlaybackProgress() {
  const ranges = [];
  let previous;

  return {
    sample(position, now) {
      if (!Number.isFinite(position) || position < 0) return;
      const last = previous;
      previous = { position, now };
      if (!last || position <= last.position) return;
      // Плеер присылает позиции с разными интервалами. Скачок времени не считается просмотром.
      if (position - last.position > Math.min(5, (now - last.now) * 0.003 + 0.75)) return;

      let start = last.position;
      let end = position;
      const first = ranges.findIndex((range) => range.end >= start);
      if (first < 0) {
        ranges.push({ start, end });
        return;
      }
      let index = first;
      while (index < ranges.length && ranges[index].start <= end) {
        start = Math.min(start, ranges[index].start);
        end = Math.max(end, ranges[index].end);
        index++;
      }
      ranges.splice(first, index - first, { start, end });
    },
    interrupt() {
      previous = undefined;
    },
    get watched() {
      return ranges.reduce((total, { start, end }) => total + end - start, 0);
    },
  };
}
