# Making a song for loops

A song is **8 or 9 bars**:

| Bars | Calm | Drop | Break |
| --- | --- | --- | --- |
| 8 | bars 1–4 | bars 5–8 | none: the drop's last bar settles |
| 9 | bars 1–5 | bars 6–8 | bar 9 |

The works are built on that shape: three bars of the drop each move the
picture their own way, the last bar (the break, or the drop's last bar)
settles back so the loop wraps, and a making-of shows one stage per bar. Any
work plays any song: a work reads only where the drop and the settle are.

**Tempo: a whole BPM that makes a whole number of frames.** At 60 fps the
loop has to be a whole number of frames for its end to meet its start
exactly: 8 bars is 115200 ÷ BPM frames, 9 bars 129600 ÷ BPM. Other tempos
land between frames.

| Bars | BPM (frames, seconds) |
| --- | --- |
| 8 | 120 (960, 16 s), 128 (900, 15 s), 144 (800, 13.3 s), 150, 160 |
| 9 | 120 (1080, 18 s), 135 (960, 16 s), 144 (900, 15 s), 150, 160 |

## The FL Studio template (once per tempo)

- 8 or 9 bars in the Playlist with loop markers around them; patterns
  `calm` and `drop` (and `break` in a 9-bar song).
- **Mixer inserts 1–3 are KICK, SNARE and HAT**, and nothing else goes to
  them. Every other sound goes to insert 4 or later. Those three stems are
  how the picture knows when a drum hits; a song without one of them leaves
  it silent.
- Master: Fruity Limiter last, ceiling −1 dB, aiming at about −14 LUFS
  (what YouTube plays at).
- Project general settings: *Store data relative to the project file* and
  *Copy used samples to the project folder* on, so the project folder
  holds everything.
- Keep projects outside this repository, in
  `~/works/music/loops/<song>/`. Only the master, its m4a and the analysis
  come here: stems and samples may not be ours to share.

Export (`Ctrl+R`):

| Setting | Value | Why |
| --- | --- | --- |
| Format | WAV, 48 kHz, 24-bit | video audio is 48 kHz |
| Mode | Song | |
| Tail | **Wrap remainder** | reverb and delay tails wrap to the start, so the loop is seamless |
| Split mixer tracks | **on** | writes the master and the KICK / SNARE / HAT stems in one go |
| Trim PDC silence | **on** | without it plugin delay compensation shifted earlier exports ~29 ms off the grid |

## Three sittings, about an hour each

1. **Sketch** — the drop's 4 bars: drums on inserts 1–3, a bass, one
   hook.
2. **Build** — the calm, by taking things out of the drop; lay out the 8
   bars and export a rough mix:
   ```sh
   pnpm song:import <song> ~/works/music/loops/<song>/export
   pnpm song:preview <song>
   ```
   `song:preview` renders every work with the new song at 540 × 960, with
   the sound, and opens the videos.
3. **Finish** — fix what the preview showed, mix, export the final, run
   `song:import` again and commit `music/<song>/`.

**Changing a song a work already uses**: export it again, run
`pnpm song:import <song> <export-dir>` under the same name (it overwrites
`music/<song>/`; git keeps the last one), then `pnpm render:work <work>` for
each work that plays it.

## What `song:import` does

`pnpm song:import <song> <export-dir>` finds the master and the
KICK / SNARE / HAT stems by name (or take `--master`, `--kick`, `--snare`,
`--hat`), then:

- **checks** the master and stops on a failure (`--force` writes anyway):
  48 kHz; exactly 8 or 9 bars at a whole BPM that makes a whole number of
  frames; the beat grid within 2 ms of sample 0, read from where the drum
  stems' hits start. Loudness away from −14 LUFS and a master that is not
  24-bit only warn.
- **turns the master down** when its true peak is over −1 dBTP: the whole
  master, by the same amount, to −1.1 dBTP, and nothing else. It prints how
  far and records it as `gainDb` in `song.json`. YouTube plays at −14 LUFS,
  so it sounds the same there. The length says how many bars and
  which tempo; when it fits both (15 s is 8 bars at 128 BPM or 9 at 144),
  `--bars 8` or `--bars 9` picks.
- **splits the bars** into the calm, the drop and the break: 4 + 4 for 8 bars,
  5 + 3 + 1 for 9. `--sections 4,3,1` (calm, drop, break) names another.
- **reads the drums**: on each 16th, whether the stem rises into a hit,
  and how hard (0.2–1).
- **measures four bands** of the master (under 150 Hz, 150–600 Hz,
  600 Hz–4 kHz, over 4 kHz) for every frame at 60 fps, rising fast and
  falling over ~120 ms, around the loop.
- writes `music/<song>/`: `music.wav`, `music.m4a` (what the browser plays),
  `song.json` and `song.svg`, a picture of the hits and bands to check by eye.

## In the works

`shared/songs.ts` loads every `music/*/song.json` as a vixeq arrangement
(`calm`, `drop` and, in a 9-bar song, `break` sections) and gives a work its
uniforms:

| Uniform | From | |
| --- | --- | --- |
| `flash`, `pulse` | kick | the hit (gone in ~80 ms) and its afterglow |
| `snare`, `hat` | snare, hat | decaying since the hit |
| `energy` | master | the bar's loudness, 0.2–1 |
| `bandLow`, `bandLowMid`, `bandHighMid`, `bandHigh` | master | 0–1 per band, between frames |

A work plays its own song; `?song=<name>` on its page plays another.
