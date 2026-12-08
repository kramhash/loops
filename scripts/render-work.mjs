// Renders a work for posting: builds the site, renders it at 1080 × 1920 with
// its own song (retrying from where it stopped when the browser falls over),
// checks the loop's seam, writes a short clip across the seam to look at, and
// deletes the frames. The previous video is kept beside it, dated.
//
// Usage: pnpm render:work <work> [--out <dir>] [frapx-render options ...]
//   e.g. pnpm render:work infold
//        pnpm render:work infold --out renders/test/infold --resolution 270x480 --set spp=4
//
// Writes <out>/<work>.mp4 (default out: renders/<work>) and <out>/<work>-seam.mp4.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";

const ATTEMPTS = 8;
// The seam clip: this many seconds either side of the seam, played this many times.
const SEAM_SECONDS = 2;
const SEAM_REPEATS = 3;
// Frames are compared at this size, in grey: enough to see a jump, quick to read.
const PROBE = { width: 90, height: 160 };

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const work = args.shift();
if (!work || work.startsWith("-")) {
  console.error("Usage: pnpm render:work <work> [--out <dir>] [frapx-render options ...]");
  process.exit(1);
}
const outIndex = args.indexOf("--out");
const out = resolve(root, outIndex >= 0 ? args.splice(outIndex, 2)[1] : join("renders", work));
const passThrough = args;

const mainPath = join(root, "works", work, "main.ts");
if (!existsSync(mainPath)) {
  console.error(`works/${work}/main.ts is missing`);
  process.exit(1);
}
const songName = readFileSync(mainPath, "utf8").match(/selectSong\("([^"]+)"\)/)?.[1];
if (!songName) {
  console.error(`works/${work}/main.ts does not name its song with selectSong("<name>")`);
  process.exit(1);
}
const audio = join(root, "music", songName, "music.wav");
if (!existsSync(audio)) {
  console.error(`music/${songName}/music.wav is missing`);
  process.exit(1);
}

const run = (command, commandArgs, options = {}) =>
  execFileSync(command, commandArgs, { cwd: root, stdio: "inherit", ...options });
const rel = (path) => relative(root, path);
const frames = () => (existsSync(out) ? readdirSync(out).filter((name) => /^frame_\d+\.png$/.test(name)).sort() : []);
const video = join(out, `${basename(out)}.mp4`);
const seamVideo = join(out, `${basename(out)}-seam.mp4`);
const started = Date.now();

// 1. Build, and move the last video aside.
run("pnpm", ["exec", "vite", "build", "--logLevel", "warn"]);
if (existsSync(video)) {
  const t = statSync(video).mtime;
  const two = (n) => String(n).padStart(2, "0");
  const stamp = `${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}`;
  const kept = join(out, `${basename(out)}-${stamp}.mp4`);
  renameSync(video, kept);
  console.log(`kept the last video as ${rel(kept)}`);
}
for (const name of frames()) rmSync(join(out, name));

// 2. Render, resuming after a failure.
console.log(`\n${work} with ${songName} → ${rel(out)}`);
let rendered = false;
for (let attempt = 1; attempt <= ATTEMPTS && !rendered; attempt++) {
  const renderArgs = [
    "exec", "frapx-render", "dist",
    "--path", `/works/${work}/`,
    "--out", out,
    "--encode", "h264",
    "--audio", audio,
    "--strict-audio",
    ...(attempt > 1 ? ["--resume"] : []),
    ...passThrough
  ];
  rendered = spawnSync("pnpm", renderArgs, { cwd: root, stdio: "inherit" }).status === 0;
  if (!rendered) console.log(`attempt ${attempt} failed${attempt < ATTEMPTS ? ", resuming" : ""}`);
}
if (!rendered) {
  console.error(`gave up after ${ATTEMPTS} attempts; the frames are left in ${rel(out)}`);
  process.exit(1);
}

// 3. The seam: how much the picture changes from the last frame to the first,
// against how much it changes between any other two neighbouring frames.
const pngs = frames();
const size = PROBE.width * PROBE.height;
const grey = execFileSync(
  "ffmpeg",
  ["-v", "error", "-framerate", "60", "-i", join(out, "frame_%05d.png"),
   "-vf", `scale=${PROBE.width}:${PROBE.height}:flags=area,format=gray`, "-f", "rawvideo", "-"],
  { maxBuffer: size * (pngs.length + 1) }
);
const count = Math.floor(grey.length / size);
const change = (a, b) => {
  let sum = 0;
  for (let i = 0; i < size; i++) sum += Math.abs(grey[a * size + i] - grey[b * size + i]);
  return sum / size / 255;
};
const inside = Array.from({ length: count - 1 }, (_, i) => change(i, i + 1)).sort((a, b) => a - b);
const seam = change(count - 1, 0);
const median = inside[Math.floor(inside.length / 2)];
const p99 = inside[Math.floor(inside.length * 0.99)];
const largest = inside.at(-1);
const rank = inside.filter((value) => value < seam).length / inside.length;
const percent = (value) => `${(value * 100).toFixed(2)}%`;

// 4. A clip across the seam, with the sound, to judge it by eye: a jump the
// song asks for looks the same in numbers as a broken loop.
const seconds = count / 60;
const once = join(out, "seam-once.mp4");
run("ffmpeg", ["-v", "error", "-y", "-stream_loop", "1", "-i", video, "-ss", String(seconds - SEAM_SECONDS),
  "-t", String(SEAM_SECONDS * 2), "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", once]);
run("ffmpeg", ["-v", "error", "-y", "-stream_loop", String(SEAM_REPEATS - 1), "-i", once, "-c", "copy", seamVideo]);
rmSync(once);

// 5. The frames are no longer needed: the video is the render.
for (const name of pngs) rmSync(join(out, name));

const minutes = Math.floor((Date.now() - started) / 60000);
const secondsLeft = Math.round(((Date.now() - started) % 60000) / 1000);
console.log(`\nvideo   ${rel(video)} (${count} frames, ${minutes}m ${secondsLeft}s)`);
console.log(`seam    ${rel(seamVideo)} (the seam is at ${SEAM_SECONDS}s, ${SEAM_REPEATS} times)`);
console.log(`change  seam ${percent(seam)}; other frames median ${percent(median)}, 99th ${percent(p99)}, largest ${percent(largest)}`);
if (seam > largest) {
  console.log(`  WARN  the seam changes more than any other frame does: watch ${rel(seamVideo)}`);
} else {
  console.log(`  OK    the seam changes more than ${Math.round(rank * 100)}% of the other frames do, and less than the largest`);
}
