export function createGameAudio() {
  let context;
  let shatter;
  let alarmTone;
  let impactTone;
  let woodTone;
  const played = new WeakSet();

  function unlock() {
    if (!globalThis.AudioContext) return;
    try {
      context ??= new AudioContext();
      if (context.state === 'suspended') context.resume().catch(() => {});
    } catch {
      // Игровая реакция на шум доступна без аудиовыхода.
    }
  }

  function play(sounds) {
    if (context?.state !== 'running') return;
    for (const sound of sounds) {
      if (!['glass', 'alarm', 'impact', 'wood'].includes(sound.kind) || played.has(sound)) continue;
      played.add(sound);
      if (sound.kind === 'glass' && !shatter) {
        shatter = context.createBuffer(
          1,
          Math.floor(context.sampleRate * 0.31),
          context.sampleRate,
        );
        const wave = shatter.getChannelData(0);
        for (let i = 0; i < wave.length; i++) {
          const t = i / context.sampleRate;
          const ring = Math.sin(t * 17000) * Math.exp(-t * 34);
          const shards = (Math.random() * 2 - 1) * Math.exp(-t * 14);
          wave[i] = 0.3 * ring + 0.65 * shards;
        }
      }
      if (sound.kind === 'alarm' && !alarmTone) {
        alarmTone = context.createBuffer(
          1,
          Math.floor(context.sampleRate * 0.43),
          context.sampleRate,
        );
        const wave = alarmTone.getChannelData(0);
        for (let i = 0; i < wave.length; i++) {
          const t = i / context.sampleRate;
          const beat = t % 0.15;
          if (beat < 0.08)
            wave[i] = Math.sin(t * 2 * Math.PI * 920) * Math.sin((beat / 0.08) * Math.PI) * 0.6;
        }
      }
      if (sound.kind === 'impact' && !impactTone) {
        impactTone = context.createBuffer(
          1,
          Math.floor(context.sampleRate * 0.21),
          context.sampleRate,
        );
        const wave = impactTone.getChannelData(0);
        for (let i = 0; i < wave.length; i++) {
          const t = i / context.sampleRate;
          const thump = Math.sin(t * 2 * Math.PI * (94 - 120 * t)) * Math.exp(-t * 26);
          wave[i] = thump * Math.min(1, t * 90) * 0.75;
        }
      }
      if (sound.kind === 'wood' && !woodTone) {
        woodTone = context.createBuffer(
          1,
          Math.floor(context.sampleRate * 0.16),
          context.sampleRate,
        );
        const wave = woodTone.getChannelData(0);
        for (let i = 0; i < wave.length; i++) {
          const t = i / context.sampleRate;
          const knock = Math.sin(t * 2 * Math.PI * 154) * Math.exp(-t * 38);
          wave[i] = knock * 0.52 + (Math.random() - 0.5) * Math.exp(-t * 69) * 0.34;
        }
      }
      const source = context.createBufferSource();
      const high = context.createBiquadFilter();
      const volume = context.createGain();
      source.buffer =
        sound.kind === 'glass'
          ? shatter
          : sound.kind === 'alarm'
            ? alarmTone
            : sound.kind === 'wood'
              ? woodTone
              : impactTone;
      high.type = 'highpass';
      high.frequency.value = sound.kind === 'impact' || sound.kind === 'wood' ? 55 : 900;
      volume.gain.value = 0.16;
      source.connect(high).connect(volume).connect(context.destination);
      source.start();
    }
  }

  return { unlock, play };
}
