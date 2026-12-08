import { glsl } from "@frapx/fx-passes";
import { raymarchCamera } from "@frapx/glsl-raymarch";

// A fold fractal (KIFS) as a sunlit, hazy land, and a camera that dives into
// it forever. The fractal is exactly self-similar about the fixed point of its
// map, so the camera glides towards that point, and after LEVELS steps of the
// map the land it sees is the land it started over, scaled down and turned:
// the loop's end is its start. Everything the picture depends on (haze, the
// sun, the step sizes, the colours) is measured in the camera's local frame,
// which scales and turns with the dive, so the wrap is seamless.
//
// Through the calm the land breathes (the fold turns a little); in the drop
// every kick refolds it, a new way each bar: ridges thrust up (bar 6 of a
// 9-bar song), the land swirls and writhes about the dive's target (bar 7),
// a sphere swells from the target and hollows the land inside it into a
// gyroid sponge, its cut faces glowing (bar 8). Every refold keeps the fixed
// point where it is, so the dive never loses its target, and is gone by the
// next beat.
/** The scene pass for a loop of `loopSeconds`. */
export const scene = (loopSeconds: number): string => glsl`#version 300 es
precision highp float;

out vec4 fragColor;

uniform vec2 u_resolution;
uniform float u_time;
uniform vec2 u_jitter;
uniform float u_reducedMotion;
uniform float u_quality;
// The song (see shared/song-json.ts and rhythm.ts).
uniform float u_pulse;
uniform float u_bandHigh;
uniform float u_drop;
uniform float u_dive;
uniform float u_lift;
uniform float u_climb;
uniform float u_breathe;
uniform float u_kick;
uniform float u_kickPhase;
uniform float u_kickWay;
uniform float u_form;

${raymarchCamera}

const float PI = 3.14159265359;
const float LOOP_SECONDS = ${loopSeconds.toFixed(6)};

// The fractal: p -> SCALE * TURN * fold(p) + offset, folding into the octant.
const float SCALE = 2.0;
const vec3 AXIS = vec3(0.282216, 0.940721, 0.188144);
const float ANGLE = 0.85;
const vec3 BASE_OFFSET = vec3(1.0, 0.85, 0.7);
// Steps of the map the camera dives through in one loop.
const float LEVELS = 6.0;
// The camera's distance from the fixed point in the world at the loop's
// start, and the fractal's detail there (iterations of the map).
const float CAMERA_DISTANCE = 0.005;
const float DETAIL = 13.9;

const float FOV = PI * 0.44;
// How far the land fades to half into the haze, in camera distances.
const float HAZE_HALF = 7.0;
const vec3 HAZE = vec3(0.80, 0.52, 0.60);
const vec3 HAZE_HIGH = vec3(0.62, 0.50, 0.78);
const vec3 SUN_DIRECTION = vec3(0.55, 0.62, 0.56);
const vec3 SUN = vec3(1.55, 1.25, 1.0);
const vec3 SKY = vec3(0.42, 0.44, 0.62);

// The four colours the levels cycle through (linear light): coral, magenta,
// teal, gold.
const vec3 PALETTE[4] = vec3[4](
  vec3(0.95, 0.22, 0.13),
  vec3(0.78, 0.06, 0.40),
  vec3(0.02, 0.45, 0.42),
  vec3(0.96, 0.55, 0.05)
);

// The fixed point of the map at rest, where the dive is headed.
vec3 fixedPoint;
// The map at rest, and this frame's refolded map: a scaled turn (twisted,
// stretched upwards by the rise), the offset that keeps the fixed point fixed,
// and the largest stretch, which keeps the distance a bound. Only the steps
// below the levels already dived through are refolded, and the step on that
// border by the fraction still to go: so a refold moves the land the camera
// sees the same way at every depth, and the loop's end still meets its start.
mat3 restTurn;
vec3 restOffset;
mat3 bentTurn;
vec3 bentOffset;
float bentStretch;
mat3 borderTurn;
vec3 borderOffset;
float borderStretch;
int restSteps;
// Where the camera is in the dive: world = fixedPoint + zoom * (zoomTurn * local).
float zoom;
mat3 zoomTurn;
float iterations;
// The swirl (bar 7): how far the land turns about the vertical through the
// fixed point at the fixed point itself, less further out, and how far it
// writhes (0 when there is none), with where the writhing waves have got to.
float swirl;
float writhe;
float writhePhase;
// The hollowing (bar 8), in local units: the radius of the sphere it fills,
// and the gyroid's level above which it cuts the land away (nothing is cut
// from GYROID_MAX up), so it bores a labyrinth of tunnels.
float hollowRadius;
float hollowWall;

mat3 axisAngle(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(
    c + a.x * a.x * k, a.y * a.x * k + a.z * s, a.z * a.x * k - a.y * s,
    a.x * a.y * k - a.z * s, c + a.y * a.y * k, a.z * a.y * k + a.x * s,
    a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, c + a.z * a.z * k
  );
}

// The map's turn, twisted about its axis and stretched upwards.
mat3 refold(float twist, float rise) {
  mat3 m = SCALE * axisAngle(AXIS, ANGLE + twist);
  m[0].y *= 1.0 + rise;
  m[1].y *= 1.0 + rise;
  m[2].y *= 1.0 + rise;
  return m;
}

float sdBox(vec3 p, vec3 b) {
  vec3 q = abs(p) - b;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

// Distance to the fractal at \`w\` from the fixed point, in the world,
// blending the last iteration in by its fraction so detail grows smoothly
// with the dive. Near the fixed point the fold does nothing and the map only
// scales and turns about it, so the orbit is followed as an offset from it
// for as long as it stays there: deep in the dive, the world's coordinates
// would round away the land's finest folds. \`trap\` is how close the orbit
// came to the map's offset once it left: it varies the colour within a level,
// the same for every level.
float fractal(vec3 w, out float trap) {
  float scale = 1.0;
  int whole = int(floor(iterations));
  float fraction = iterations - float(whole);
  float coarse = 0.0;
  bool near = true;
  vec3 p = fixedPoint + w;
  trap = 1e9;
  for (int i = 0; i < 28; i++) {
    if (near) p = fixedPoint + w;
    if (i == whole) coarse = sdBox(p, vec3(1.0)) / scale;
    if (i > whole) break;
    mat3 turn = i < restSteps ? restTurn : i == restSteps ? borderTurn : bentTurn;
    near = near && min(p.x, min(p.y, p.z)) > 0.0;
    if (near) {
      w = turn * w;
    } else {
      p = turn * abs(p) + (i < restSteps ? restOffset : i == restSteps ? borderOffset : bentOffset);
      trap = min(trap, length(p - restOffset));
    }
    scale *= i < restSteps ? SCALE : i == restSteps ? borderStretch : bentStretch;
  }
  if (near) p = fixedPoint + w;
  return mix(coarse, sdBox(p, vec3(1.0)) / scale, fraction);
}

const float SWIRL_REACH = 0.8;
const float WRITHE_FREQUENCY = 3.2;
const float GYROID_FREQUENCY = 7.0;
const float GYROID_MAX = 1.5;

// Where the land at \`q\` is taken from while it swirls and writhes, and how
// much that stretches distances (to keep them a bound). The turn falls off
// with the distance from the fixed point, and the waves grow with it, so the
// fixed point stays put.
vec3 swirled(vec3 q, out float stretch) {
  float r = length(q);
  float angle = swirl * exp(-r / SWIRL_REACH);
  float c = cos(angle), s = sin(angle);
  q.xz = mat2(c, s, -s, c) * q.xz;
  vec3 wave = sin(WRITHE_FREQUENCY * q.yzx + writhePhase + vec3(0.0, 2.1, 4.2));
  stretch = 1.0 + abs(swirl) / 2.718 + writhe * (1.0 + 1.8 * WRITHE_FREQUENCY * r);
  return q + writhe * r * wave;
}

// The gyroid's level at \`q\`, −GYROID_MAX–GYROID_MAX, drifting as it opens.
float gyroid(vec3 q) {
  vec3 g = GYROID_FREQUENCY * q + vec3(0.0, 1.3 * hollowWall, 0.0);
  return dot(sin(g), cos(g.yzx));
}

// The hollowing's bound at \`q\`: where it is above the land's distance, it
// has cut the land away. Inside the sphere, the gyroid's tunnels are cut;
// outside it, nothing.
float hollow(vec3 q) {
  float tunnels = (gyroid(q) - hollowWall) / (2.2 * GYROID_FREQUENCY);
  return min(tunnels, hollowRadius - length(q));
}

// Distance in the camera's local frame, in camera distances.
float land(vec3 q, out float trap) {
  float stretch = 1.0;
  vec3 from = swirl != 0.0 || writhe > 0.0 ? swirled(q, stretch) : q;
  float d = fractal(zoom * (zoomTurn * from), trap) / zoom / stretch;
  return hollowWall < GYROID_MAX ? max(d, hollow(q)) : d;
}

float land(vec3 q) {
  float trap;
  return land(q, trap);
}

vec3 landNormal(vec3 p, float eps) {
  vec2 k = vec2(1.0, -1.0);
  return normalize(
    k.xyy * land(p + k.xyy * eps) + k.yyx * land(p + k.yyx * eps) +
    k.yxy * land(p + k.yxy * eps) + k.xxx * land(p + k.xxx * eps)
  );
}

float occlusion(vec3 p, vec3 n, float radius) {
  float occluded = 0.0;
  float weight = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = radius * float(i) / 5.0;
    occluded += weight * max(h - land(p + n * h), 0.0);
    weight *= 0.6;
  }
  return clamp(1.0 - 2.2 * occluded / radius, 0.0, 1.0);
}

float softShadow(vec3 p, vec3 dir, float near, float far) {
  float light = 1.0;
  float t = near;
  for (int i = 0; i < 48; i++) {
    float d = land(p + dir * t);
    light = min(light, 10.0 * d / t);
    if (light < 0.01) break;
    t += clamp(d, near * 0.5, far * 0.1);
    if (t > far) break;
  }
  return clamp(light, 0.0, 1.0);
}

vec3 palette(float x) {
  float i = floor(x);
  float f = smoothstep(0.15, 0.85, x - i);
  int a = int(mod(i, 4.0));
  int b = int(mod(i + 1.0, 4.0));
  return mix(PALETTE[a], PALETTE[b], f);
}

void main() {
  float dive = u_reducedMotion > 0.5 ? 0.0 : fract(u_dive);

  // The map at rest, and its fixed point.
  restTurn = SCALE * axisAngle(AXIS, ANGLE);
  fixedPoint = inverse(restTurn - mat3(1.0)) * ((SCALE - 1.0) * BASE_OFFSET);
  restOffset = fixedPoint - restTurn * fixedPoint;

  // This frame's refold: the breath and the twist turn the fold; the rise
  // stretches it upwards.
  bool swirling = u_form > 0.5 && u_form < 1.5;
  float twist = 0.05 * u_breathe + (swirling ? 0.08 * u_kick : 0.0);
  float rise = u_form < 0.5 ? 0.1 * u_kick : 0.0;
  float dived = LEVELS * dive;
  restSteps = int(floor(dived));
  float border = 1.0 - fract(dived);
  bentTurn = refold(twist, rise);
  bentOffset = fixedPoint - bentTurn * fixedPoint;
  bentStretch = SCALE * (1.0 + rise);
  borderTurn = refold(twist * border, rise * border);
  borderOffset = fixedPoint - borderTurn * fixedPoint;
  borderStretch = SCALE * (1.0 + rise * border);
  // Bar 7: each kick swirls the land one way and the next the other, and
  // sets it writhing; both settle by the next beat.
  float phase = u_kickPhase;
  swirl = swirling ? u_kickWay * 1.5 * u_kick : 0.0;
  writhe = swirling ? 0.1 * u_kick : 0.0;
  writhePhase = 5.0 * phase;
  // Bar 8: the sphere swells out past the camera on the kick, its tunnels
  // open wide, then close until it is solid again.
  bool hollowing = u_form > 1.5 && u_kick > 0.0;
  hollowRadius = 0.05 + 2.6 * (1.0 - (1.0 - phase) * (1.0 - phase));
  hollowWall = hollowing ? mix(-0.1, GYROID_MAX, smoothstep(0.4, 1.0, phase)) : GYROID_MAX;

  zoom = pow(SCALE, -LEVELS * dive) * CAMERA_DISTANCE;
  zoomTurn = axisAngle(AXIS, -LEVELS * dive * ANGLE);
  iterations = DETAIL + LEVELS * dive - (u_quality > 0.5 ? 0.0 : 1.0);

  // The camera sits one unit from the fixed point (the local origin), u_climb
  // degrees above it, and looks at it, lifted above it by u_lift degrees.
  float climb = radians(u_climb);
  vec3 eye = vec3(0.0, sin(climb), cos(climb));
  vec3 toTarget = normalize(-eye);
  vec3 side = normalize(cross(toTarget, vec3(0.0, 1.0, 0.0)));
  vec3 forward = axisAngle(side, radians(u_lift)) * toTarget;
  mat3 camera = frapx_lookAt(eye, eye + forward, 0.0);
  vec3 rd = frapx_cameraRay(gl_FragCoord.xy + u_jitter, u_resolution, camera, FOV);

  float hazeLength = HAZE_HALF / log(2.0);
  float farthest = HAZE_HALF / log(2.0) * 6.0;
  int stepLimit = u_quality > 0.5 ? 200 : 110;
  float t = 0.0;
  float hit = -1.0;
  for (int i = 0; i < 200; i++) {
    if (i >= stepLimit) break;
    // A pocket around the camera keeps a refolding land from swallowing it.
    float d = max(land(eye + rd * t), 0.12 - t);
    if (d < 0.0006 * t) {
      hit = t;
      break;
    }
    t += d * 0.85;
    if (t > farthest) break;
  }

  vec3 sun = normalize(SUN_DIRECTION);
  float sunGlow = pow(max(dot(rd, sun), 0.0), 6.0);
  float beat = 0.12 * u_pulse * u_drop;
  vec3 haze = mix(HAZE, HAZE_HIGH, smoothstep(-0.1, 0.6, rd.y)) * (1.0 + beat) + vec3(1.0, 0.8, 0.6) * 0.35 * sunGlow;
  vec3 color = haze;

  if (hit > 0.0) {
    vec3 p = eye + rd * hit;
    float trap;
    land(p, trap);
    vec3 n = landNormal(p, max(0.0004 * hit, 0.0002));
    // Levels count inwards towards the fixed point, one per step of the map.
    float level = -log(length(p)) / log(SCALE);
    vec3 albedo = palette(0.55 * level + 2.8 * min(trap, 4.0));
    float saturation = 1.0 + 0.25 * u_pulse * u_drop;
    albedo = max(mix(vec3(dot(albedo, vec3(0.3, 0.55, 0.15))), albedo, saturation), 0.0);

    float diffuse = max(dot(n, sun), 0.0);
    float shadow = u_quality > 0.5 && diffuse > 0.0 ? softShadow(p + n * 0.002 * hit, sun, 0.01 * hit, 2.0) : 1.0;
    float ao = u_quality > 0.5 ? occlusion(p, n, 0.08 * hit) : 0.8;
    float skyLight = 0.55 + 0.45 * n.y;
    color = albedo * (SUN * diffuse * shadow + SKY * skyLight * ao + HAZE * 0.12 * ao);
    // Ridges catch a glint on the high band.
    float rim = pow(1.0 - max(dot(n, -rd), 0.0), 4.0);
    color += vec3(1.0, 0.9, 0.8) * rim * (0.15 + 0.6 * u_bandHigh * u_drop) * ao;
    // Where the hollowing cut the land, its inside glows.
    if (hollowWall < GYROID_MAX) {
      float landOnly = fractal(zoom * (zoomTurn * p), trap) / zoom;
      float cut = smoothstep(-0.002, 0.004, hollow(p) - landOnly);
      vec3 inside = mix(vec3(1.0, 0.32, 0.06), vec3(1.0, 0.78, 0.35), 0.5 + 0.5 * sin(9.0 * level));
      vec3 lit = inside * (0.55 + 1.1 * diffuse * shadow + 0.6 * u_pulse) * (0.4 + 0.6 * ao);
      color = mix(color, lit, cut * (1.0 - smoothstep(0.6, 1.0, u_kickPhase)));
    }
    color = mix(color, haze, 1.0 - exp(-hit / hazeLength));
  }
  fragColor = vec4(color, 1.0);
}
`;
