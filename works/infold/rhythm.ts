import type { UniformSource } from "@frapx/fx-passes";
import { type SongShape } from "../../shared/song-shape";

/** How much faster the camera dives in the drop than in the calm. */
const DROP_SPEED = 2.6;
/**
 * The camera's height above the fixed point it dives at, in degrees seen from
 * that point, and where it looks above that point: gliding over the land, and
 * plunging at it from overhead.
 */
const GLIDE_CLIMB = 22;
const PLUNGE_CLIMB = 64;
const GLIDE_LIFT = -1;
const PLUNGE_LIFT = -6;
/** Samples of the dive's speed through one loop, integrated once. */
const SAMPLES = 4096;

/**
 * The settle's glitch, one entry per sixteenth of its bar, against the song's
 * break: the drop-out on beat 1, kicks on beats 2 and 3, a snare fill on
 * beat 4. `time` is where the dive is taken from, in beats from the settle's
 * start, at the sixteenth's start (it then runs on at `rate`, or holds at 0);
 * `hit` is how hard the picture tears at the sixteenth's start.
 * - Beat 1: the dive freezes where the drop left it, torn hard on the cut.
 * - Beats 2–3: each kick throws it back a beat and it skips forward at twice
 *   the speed, one still a sixteenth.
 * - Beat 4: the first sixteenth of the fill sticks three times, then the last
 *   sixteenth runs true, so the loop's end meets its start.
 */
const GLITCH: readonly { time: number; rate: number; hit: number }[] = [
  { time: 0, rate: 0, hit: 1 },
  { time: 0, rate: 0, hit: 0.3 },
  { time: 0, rate: 0, hit: 0.2 },
  { time: 0, rate: 0, hit: 0.3 },
  { time: -1, rate: 0, hit: 1 },
  { time: -0.5, rate: 0, hit: 0.45 },
  { time: 0, rate: 0, hit: 0.45 },
  { time: 0.5, rate: 0, hit: 0.45 },
  { time: 0, rate: 0, hit: 1 },
  { time: 0.5, rate: 0, hit: 0.45 },
  { time: 1, rate: 0, hit: 0.45 },
  { time: 1.5, rate: 0, hit: 0.45 },
  { time: 3, rate: 1, hit: 0.9 },
  { time: 3, rate: 1, hit: 0.7 },
  { time: 3, rate: 1, hit: 0.9 },
  { time: 3.75, rate: 1, hit: 0.5 }
];

/**
 * The dive's way through a song:
 * - `dive`, 0–1 through the loop: how far the camera has dived. It glides
 *   through the calm, plunges faster through the drop, and eases back to its
 *   glide through the settle (the break of a 9-bar song), where it glitches:
 *   it freezes, is thrown back and skips, and stutters (see GLITCH).
 * - `glitch`, 0–1, how hard the picture tears in the settle, and
 *   `glitchSeed`, which sixteenth it is: the finish shifts slices of the
 *   frame and splits its colours by them.
 * - `climb`, the camera's height above the fixed point, and `lift`, its gaze
 *   above it, in degrees: low over the land, looking ahead, in the calm; swung
 *   up overhead and looking down at it in the drop; pulled back in the settle.
 * - `breathe`, −1–1: the land's slow turn, twice a loop.
 * - `kick`, 0–1 on each action kick: thrown out fast and back by the next beat;
 *   `kickPhase`, 0–1 through the beat; `kickWay`, ±1, alternating each beat;
 *   and `form`, the bar's refold: 0 the ridges rise (the drop's first bar),
 *   1 the land swirls and writhes, 2 a gyroid hollows it out.
 */
export const infoldMotion = (shape: SongShape): UniformSource => {
  const { seconds, beatSeconds, dropBeat, settleBeat, secondsAt, dropAt, isActionBeat, songTime } = shape;
  const settleSeconds = secondsAt(settleBeat);
  const sixteenth = beatSeconds / 4;
  const speed = (t: number): number => 1 + (DROP_SPEED - 1) * dropAt(t);
  // The dive at each sample, by the trapezoid rule, then normalized to 0–1.
  const step = seconds / SAMPLES;
  const travelled = new Float64Array(SAMPLES + 1);
  for (let i = 1; i <= SAMPLES; i++) {
    travelled[i] = travelled[i - 1]! + ((speed((i - 1) * step) + speed(i * step)) / 2) * step;
  }
  const total = travelled[SAMPLES]!;
  const diveAt = (t: number): number => {
    const position = Math.min(Math.max(t, 0), seconds) / step;
    const i = Math.min(Math.floor(position), SAMPLES - 1);
    const f = position - i;
    return (travelled[i]! + (travelled[i + 1]! - travelled[i]!) * f) / total;
  };
  // Where the dive is taken from at `t`, the sixteenth of the settle `t` is
  // in (−1 before it), and how far through that sixteenth.
  const settled = (t: number): { from: number; index: number; x: number } => {
    const index = Math.floor((t - settleSeconds) / sixteenth);
    const entry = GLITCH[index];
    if (index < 0 || !entry) return { from: t, index: -1, x: 0 };
    const since = t - settleSeconds - index * sixteenth;
    return { from: settleSeconds + entry.time * beatSeconds + entry.rate * since, index, x: since / sixteenth };
  };

  return {
    get(time) {
      const { t, beat, sinceBeat } = songTime(time);
      const drop = dropAt(t);
      const action = isActionBeat(beat);
      const x = sinceBeat / beatSeconds;
      const { from, index, x: through } = settled(t);
      // Each tear fades through its sixteenth; the last fades out entirely.
      const last = index === GLITCH.length - 1;
      const glitch = index < 0 ? 0 : GLITCH[index]!.hit * (last ? 1 - through : 1 - 0.6 * through);
      return {
        drop,
        dive: diveAt(from),
        glitch,
        glitchSeed: index < 0 ? 0 : index + 1,
        climb: GLIDE_CLIMB + (PLUNGE_CLIMB - GLIDE_CLIMB) * drop,
        lift: GLIDE_LIFT + (PLUNGE_LIFT - GLIDE_LIFT) * drop,
        breathe: Math.sin((4 * Math.PI * t) / seconds),
        kick: action ? Math.sin(Math.PI * (1 - (1 - x) ** 3)) ** 2 : 0,
        kickPhase: action ? x : 0,
        kickWay: beat % 2 === 0 ? 1 : -1,
        form: action ? Math.min(Math.floor((beat - dropBeat) / 4), 2) : 0
      };
    }
  };
};
