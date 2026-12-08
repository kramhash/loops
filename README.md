# loops

Looping sound and picture by kramhash: short, seamless loops where the picture
follows its own song, drawn with [frapx](https://github.com/kramhash/frapx) and
sequenced with [vixeq](https://www.npmjs.com/package/@vixeq/core). Posted as
YouTube Shorts.

| Work | Song |
| --- | --- |
| [LIMINAL VEIN](works/liminal-vein/) | `music/liminal-vein` (128 BPM, 8 bars) |
| [SPINE](works/spine/) | `music/liminal-vein` |
| [NUCLEUS](works/nucleus/) | `music/liminal-vein` |
| [LIMINAL VEIN, the making](works/liminal-vein-making/) | `music/liminal-vein` |
| [INFOLD](works/infold/) | `music/infold` (120 BPM, 9 bars) |

## Making a song

Songs are made in FL Studio to a fixed shape (8 bars, or 9 with a break, at a
tempo that makes a whole number of frames) and brought in with `pnpm song:import`; `pnpm song:preview` tries one on
every work. See [docs/song-workflow.md](docs/song-workflow.md).

## How a work is made

- `music/<song>/` holds the song: `music.wav` (the master), `music.m4a` (what
  the browser plays), `analysis.json` (hats and bar loudness from
  `scripts/analyze-wav.py`) and `song.ts`, the song as a vixeq arrangement.
- `shared/song-uniforms.ts` turns the arrangement into frapx uniforms (pulses
  that decay since their step, held values) as a pure function of time, so any
  frame renders the same however it is reached.
- `shared/work.ts` sets up a work's page: the passes, the song as its clock
  (the **Sound** button), `?frame=N` to hold a frame, `?bars=8-9` to repeat
  some bars with their sound, and the render target
  for `frapx-render`, vertical 1080 × 1920 at 60 fps by default.
- `works/<name>/` is one work: its shaders and how it moves with the song.

```sh
pnpm install
pnpm dev                       # http://127.0.0.1:5173/works/<name>/
python3 -I scripts/check-wav.py music/<song>/music.wav
python3 -I scripts/analyze-wav.py music/<song>/music.wav music/<song>/analysis.json
```

## Rendering

```sh
pnpm render:work infold
```

builds the site and renders the work with its own song to
`renders/<work>/<work>.mp4`, resuming when the browser falls over. It keeps
the last video beside it, dated, and checks the loop's seam: it compares how
much the picture changes from the last frame to the first with every other
pair of frames, and warns when the seam changes most. It also writes
`<work>-seam.mp4`, a few seconds either side of the seam with the sound, to
judge by eye, then deletes the frames.

Other options go to `frapx-render`: `--set spp=N` changes the samples per
frame (default 32), `--set shutter=F` the motion blur, and `--resolution WxH`
the size. `--out <dir>` renders somewhere else, e.g. for a quick test:
`pnpm render:work infold --out renders/test/infold --resolution 270x480 --set spp=4`.

## License

The code is under the MIT License. The music is by kramhash under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/): use it in your own
videos with credit. See `music/LICENSE`.
