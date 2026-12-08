import { wrap } from "./song-uniforms";

export type Soundtrack = {
  /**
   * The work's clock in seconds: the page's own while silent, the song's
   * playback position while it plays. Pass it as fx-passes' `timeSource`.
   */
  time(): number;
  /** Starts the song where the loop is, or silences it. Resolves to whether it plays. */
  toggle(): Promise<boolean>;
};

type Playing = { context: AudioContext; node: AudioBufferSourceNode; from: number; startedAt: number };

/** A stretch of the loop to repeat instead of the whole of it, in seconds: [from, to). */
export type LoopRange = { from: number; to: number };

/**
 * The song joins the loop where the picture is and then leads it, so the
 * picture never jumps when the sound comes in or goes out. With `range`, the
 * picture and the song repeat only that stretch, at its own times in the song.
 */
export const createSoundtrack = (url: string, loopSeconds: number, range?: LoopRange): Soundtrack => {
  let context: AudioContext | null = null;
  let song: Promise<AudioBuffer> | null = null;
  let playing: Playing | null = null;
  // While silent: time = silentFrom + seconds since silentSince.
  let silentFrom = range?.from ?? 0;
  let silentSince = performance.now();
  // Folds a running time into the range, if there is one.
  const fold = (x: number): number =>
    range ? range.from + wrap(x - range.from, range.to - range.from) : x;

  const time = (): number => {
    if (!playing) return fold(silentFrom + (performance.now() - silentSince) / 1000);
    // What is heard now left the context outputLatency ago.
    const heard = playing.context.currentTime - (playing.context.outputLatency || 0);
    return fold(playing.from + Math.max(heard - playing.startedAt, 0));
  };

  const stop = (): void => {
    if (!playing) return;
    silentFrom = time();
    silentSince = performance.now();
    playing.node.stop();
    playing = null;
  };

  const start = async (): Promise<void> => {
    // Created within the click, which is what lets it sound.
    context ??= new AudioContext();
    song ??= fetch(url)
      .then((response) => {
        if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
        return response.arrayBuffer();
      })
      .then((data) => context!.decodeAudioData(data));
    const buffer = await song.catch((error: unknown) => {
      song = null;
      throw error;
    });
    await context.resume();
    const from = time();
    const node = context.createBufferSource();
    node.buffer = buffer;
    node.loop = true;
    // Exactly the loop, whatever padding the decoder left at the end.
    node.loopStart = range?.from ?? 0;
    node.loopEnd = range?.to ?? loopSeconds;
    node.connect(context.destination);
    node.start(0, ((from % loopSeconds) + loopSeconds) % loopSeconds);
    // Keeps the time unwrapped (but for a range), so it never runs backwards at the switch.
    playing = { context, node, from, startedAt: context.currentTime };
  };

  return {
    time,
    async toggle() {
      if (playing) {
        stop();
        return false;
      }
      await start();
      return true;
    }
  };
};
