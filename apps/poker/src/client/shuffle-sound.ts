// Short, overlapping cardstock flicks followed by the tap of the deck settling.
function makeShuffle(context: AudioContext) {
  const sampleRate = context.sampleRate;
  const buffer = context.createBuffer(1, Math.ceil(sampleRate * 0.57), sampleRate);
  const samples = buffer.getChannelData(0);

  function flick(start: number, duration: number, volume: number, tone: number) {
    const offset = Math.floor(start * sampleRate);
    const length = Math.floor(duration * sampleRate);
    let filtered = 0;

    for (let i = 0; i < length; i++) {
      const elapsed = i / sampleRate;
      const noise = Math.random() * 2 - 1;
      filtered += tone * (noise - filtered);
      const envelope = Math.min(1, elapsed / 0.002) * Math.exp((-5 * elapsed) / duration);
      const tap = Math.sin(2 * Math.PI * 185 * elapsed) * Math.exp(-170 * elapsed);
      samples[offset + i] = samples[offset + i]! + volume * envelope * (filtered + 0.23 * tap);
    }
  }

  flick(0, 0.09, 0.22, 0.08);
  let time = 0.055;

  for (let card = 0; card < 18; card++) {
    flick(time, 0.037, 0.28 + 0.08 * Math.random(), 0.35 + 0.15 * Math.random());
    time += 0.013 + 0.009 * Math.random();
  }

  flick(0.47, 0.09, 0.45, 0.16);

  return buffer;
}

export function createShuffleSound() {
  let context: AudioContext | undefined;
  let buffer: AudioBuffer | undefined;
  let source: AudioBufferSourceNode | undefined;
  let disposed = false;

  function unlock() {
    if (disposed || typeof AudioContext === "undefined") return;

    try {
      context ??= new AudioContext();

      if (context.state !== "running") return context.resume().catch(() => undefined);
    } catch {
      // The tab title still gives the player a round cue if audio is unavailable.
    }
  }

  function play() {
    if (disposed || context?.state !== "running") return;
    buffer ??= makeShuffle(context);
    source?.stop();
    const next = context.createBufferSource();
    source = next;
    next.buffer = buffer;
    next.connect(context.destination);
    next.onended = () => {
      next.disconnect();

      if (source === next) source = undefined;
    };

    next.start();
  }

  return {
    unlock,
    play,
    async preview() {
      await unlock();
      play();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      source?.stop();

      if (context) void context.close().catch(() => undefined);
    },
  };
}
