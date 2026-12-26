// Real brick, asphalt, concrete and grass for the Realistic look. Each photo texture is divided by its
// own average color before use, so it adds detail but keeps the building's recorded color. Everything
// is placed in world feet, so nothing depends on the texture coordinates of the original model.
import * as T from "three";
import { facadeCanvas } from "./facades.js";

// Linear averages of the packed pictures in walk/realism, and the width of one copy in feet.
export const textures = {
  brick: { mean: [0.361, 0.2019, 0.1312], feet: 3.44 },
  asphalt: { mean: [0.1952, 0.1951, 0.1951], feet: 5.2 },
  concrete: { mean: [0.4803, 0.4803, 0.4803], feet: 7.4 },
  bark: { mean: [0.1991, 0.1387, 0.0856], feet: 3 },
  grass: { mean: [0.1247, 0.159, 0.0333], feet: 4.6 },
};

// photo: which texture. swap: replace the painted pattern with its flat color, so two brick patterns
// never show at once. tint: how much of the photo's own color variation to keep.
export const finishes = {
  brick: { photo: "brick", swap: 1, tint: 0.8, bump: 1.15, rough: 0.86, stain: 0.2 },
  tan: { photo: "brick", swap: 1, tint: 0.35, bump: 1, rough: 0.86, stain: 0.2 },
  "brick-far": { photo: "brick", far: true, swap: 1, tint: 0.8, bump: 1.15, rough: 0.86, stain: 0.2 },
  "stone-far": { photo: "concrete", far: true, tint: 0, bump: 0.7, rough: 0.8, stain: 0.2, strength: 0.7 },
  "stucco-far": { photo: "concrete", far: true, tint: 0, bump: 0.7, rough: 0.84, stain: 0.26, strength: 0.8 },
  "wood-far": { photo: "concrete", far: true, tint: 0, bump: 0.35, rough: 0.6, stain: 0.1, strength: 0.4 },
  "metal-far": { photo: "concrete", far: true, tint: 0, bump: 0.1, rough: 0.42, stain: 0.12, strength: 0.25 },
  "glass-far": { photo: "concrete", far: true, tint: 0, bump: 0, rough: 0.4, stain: 0.05, strength: 0.1 },
  boards: { photo: "concrete", tint: 0, bump: 0.35, rough: 0.6, stain: 0.1, strength: 0.4, lap: 16 },
  shingle: { photo: "asphalt", tint: 0, bump: 0.9, rough: 0.95, stain: 0.3, strength: 0.7 },
  pave: { photo: "asphalt", swap: 0.75, tint: 0, bump: 0.85, rough: 0.9, stain: 0.3, neutral: 0.7, tone: 0.8 },
  walk: { photo: "concrete", tint: 0, bump: 0.5, rough: 0.85, stain: 0.26, strength: 1, neutral: 0.35 },
  grass: { photo: "grass", swap: 0.85, tint: 0.7, bump: 1, rough: 1, stain: 0.36, neutral: 0.3, tone: 0.62 },
  solid: { photo: "concrete", tint: 0, bump: 0.25, rough: 0.6, stain: 0.12, strength: 0.4 },
  bark: { photo: "bark", swap: 1, tint: 0.6, bump: 1.6, rough: 0.95, stain: 0.2, onModel: true },
  glass: { glass: true, rough: 0.05 },
};
export const finishOf = (material) =>
  finishes[material.userData.facade ? material.userData.facade.kind + "-far" : material.userData.finish] ? 
    (material.userData.facade ? material.userData.facade.kind + "-far" : material.userData.finish) : null;

// Where a painted wall has a window. The wall with and without windows is the same picture elsewhere.
export function windowMask(full, blank, w, h) {
  const out = new Uint8Array(w * h * 4), mean = [0, 0, 0];
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  for (let i = 0; i < full.length; i += 4) {
    const d = Math.abs(full[i] - blank[i]) + Math.abs(full[i + 1] - blank[i + 1]) + Math.abs(full[i + 2] - blank[i + 2]);
    out[i] = Math.min(255, d * 8);
    out[i + 3] = 255;
    for (let c = 0; c < 3; c++) mean[c] += lin(blank[i + c]);
  }
  // Glass can match the wall by chance, so close pinholes along each row, then write the rows upside down as WebGL reads them.
  for (let y = 0; y < h; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      if (out[i] < 128 && out[i - 4] > 127 && out[i + 4] > 127) out[i] = 255;
    }
  }
  const flipped = new Uint8Array(out.length), row = w * 4;
  for (let y = 0; y < h; y++) flipped.set(out.subarray(y * row, (y + 1) * row), (h - 1 - y) * row);
  return { mask: flipped, mean: mean.map((v) => v / (w * h)) };
}
const masks = new Map();
function maskFor({ kind, variant, blank }) {
  const key = kind + variant + !!blank;
  if (masks.has(key)) return masks.get(key);
  const read = (c) => c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const bare = read(facadeCanvas(kind, variant, true)), full = blank ? bare : read(facadeCanvas(kind, variant, false));
  const made = windowMask(full.data, bare.data, full.width, full.height);
  const map = new T.DataTexture(made.mask, full.width, full.height);
  map.wrapS = map.wrapT = T.RepeatWrapping;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  const entry = { map, mean: new T.Vector3(...made.mean) };
  masks.set(key, entry);
  return entry;
}

const gray = () => {
  const t = new T.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  t.needsUpdate = true;
  return t;
};
// The pictures load after the first view is on screen. Until then, or if one fails, its detail stays off.
export function photoTextures(anisotropy, ready) {
  const set = {}, blank = gray();
  for (const name in textures) set[name] = { color: { value: blank }, relief: { value: blank }, on: { value: 0 } };
  let started = false;
  return {
    set,
    load(base) {
      if (started) return;
      started = true;
      const loader = new T.TextureLoader();
      for (const name in textures) {
        const get = async (file, color) => {
          const t = await loader.loadAsync(base + file);
          t.wrapS = t.wrapT = T.RepeatWrapping;
          t.anisotropy = anisotropy;
          if (color) t.colorSpace = T.SRGBColorSpace;
          return t;
        };
        Promise.all([get(name + ".webp", true), get(name + "-relief.webp", false)]).then(([color, relief]) => {
          set[name].color.value = color;
          set[name].relief.value = relief;
          set[name].on.value = 1;
          ready();
        }).catch((err) => console.warn("A Realistic texture did not load:", name, err));
      }
    },
  };
}

const f = (v) => Number(v).toFixed(4);
// Soft noise that repeats without a seam: broad patches, finer patches, fine grain and a random step per cell.
export function noisePixels(size = 256) {
  const grid = (n, seed) => {
    const v = new Float32Array(n * n);
    for (let i = 0; i < v.length; i++) {
      const h = Math.imul((i + 1) ^ (seed * 7919), 2654435761) >>> 0;
      v[i] = ((Math.imul(h ^ (h >>> 15), 2246822519) >>> 0) % 65536) / 65535;
    }
    return (x, y) => {
      const gx = (x / size) * n, gy = (y / size) * n, a = Math.floor(gx), b = Math.floor(gy);
      const s = (t) => t * t * (3 - 2 * t), u = s(gx - a), w = s(gy - b);
      const at = (p, q) => v[(q % n) * n + (p % n)];
      const top = at(a, b) + (at(a + 1, b) - at(a, b)) * u, low = at(a, b + 1) + (at(a + 1, b + 1) - at(a, b + 1)) * u;
      return top + (low - top) * w;
    };
  };
  const layers = [[4, 8, 16, 32], [8, 16, 32, 64], [32, 64, 64, 128]].map((set, k) => set.map((n, i) => grid(n, k * 5 + i + 1)));
  const weights = [0.42, 0.28, 0.18, 0.12], step = grid(size, 99), out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      layers.forEach((set, k) => (out[i + k] = 255 * set.reduce((a, g, n) => a + g(x, y) * weights[n], 0)));
      out[i + 3] = 255 * step(x, y);
    }
  return out;
}
export function noiseTexture() {
  const t = new T.DataTexture(noisePixels(), 256, 256);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.magFilter = T.LinearFilter;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
// The flat color of a painted pattern, worked out once.
const flats = new WeakMap();
function flatColor(map) {
  if (flats.has(map)) return flats.get(map);
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true }), sum = [0, 0, 0];
  c.width = c.height = 32;
  g.imageSmoothingQuality = "high";
  g.drawImage(map.image, 0, 0, 32, 32);
  const p = g.getImageData(0, 0, 32, 32).data, color = new T.Color();
  for (let i = 0; i < p.length; i += 4) {
    color.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255, T.SRGBColorSpace);
    sum[0] += color.r / 1024;
    sum[1] += color.g / 1024;
    sum[2] += color.b / 1024;
  }
  const flat = new T.Vector3(...sum);
  flats.set(map, flat);
  return flat;
}

// Shader text for one finish: \`surface\` changes color and normal before lighting, \`shine\` adds the sky's
// reflection after it. wet: the after-rain pavement has its own mirror.
export function surfaceGLSL(name, { wet = false, hasMap = true } = {}) {
  const k = finishes[name];
  if (!k) return { head: "", surface: "", shine: "" };
  const swap = k.swap && !k.far && hasMap;
  const head = `
    uniform samplerCube rlAround;
    uniform sampler2D rlNoise;
    ${swap ? "uniform vec3 rlFlat;" : ""}
    ${k.photo ? "uniform sampler2D rlPhoto, rlRelief; uniform float rlPhotoOn;" : ""}
    ${k.far ? "uniform sampler2D rlWindows; uniform vec3 rlWall;" : ""}
    float rlRough, rlPane;
    vec3 rlNormal;`;
  const photo = k.photo && textures[k.photo];
  const pane = `
      // No two panes in a real wall sit at quite the same angle, so each reflects its own bit of sky.
      vec4 rlPaneNoise = texture2D(rlNoise, (floor(rlPlace*vec2(.22,.17)) + .5)/256., -9.);
      vec2 rlTilt = rlPaneNoise.wz - .5;
      vec2 rlWave = texture2D(rlNoise, rlPlace*.02).rg - .5;`;
  let surface = `
    rlNormal = normalize((vec4(normal, 0.)*viewMatrix).xyz);
    rlRough = ${f(k.rough)};
    rlPane = ${k.glass ? "1." : "0."};
    {
      bool rlLevel = abs(rlNormal.y) > .7;
      vec3 rlT = rlLevel ? vec3(1.,0.,0.) : normalize(vec3(rlNormal.z, 0., -rlNormal.x));
      vec3 rlB = rlLevel ? vec3(0.,0.,-1.) : vec3(0.,1.,0.);
      vec2 rlPlace = vec2(dot(vWorldAt, rlT), dot(vWorldAt, rlB));
      vec2 rlLean = vec2(0.);`;
  if (photo) {
    const strength = f(k.strength ?? 1);
    surface += `
      vec3 rlBase = diffuseColor.rgb;
      ${k.far ? `
      float rlWindow = smoothstep(.3, .7, texture2D(rlWindows, vMapUv).r);
      vec3 rlPicture = diffuseColor.rgb;
      ${k.swap ? "rlBase = mix(rlBase, rlWall*diffuse*vColor.rgb, rlPhotoOn);" : ""}`
      : swap ? `rlBase = mix(rlBase, rlFlat*diffuse*vColor.rgb, ${f(k.swap)}*rlPhotoOn);` : ""}
      ${k.neutral ? `rlBase = mix(rlBase, vec3(dot(rlBase, vec3(.3,.55,.15)))*${name === "grass" ? "vec3(1.02,1.03,.72)" : "vec3(1.02,1.,.97)"}, ${f(k.neutral)});` : ""}
      ${k.tone ? `rlBase *= ${name === "pave" ? `mix(${f(k.tone)}, 1., smoothstep(.3, .6, rlBase.g))` : f(k.tone)};` : ""}
      vec2 rlAt = ${k.onModel ? "vMapUv" : `rlPlace/${f(photo.feet)}`};
      vec3 rlRatio = texture2D(rlPhoto, rlAt).rgb/vec3(${photo.mean.map(f)});
      vec3 rlBump = texture2D(rlRelief, rlAt).rgb;
      float rlLight = dot(rlRatio, vec3(.3,.5,.2));
      // White or gray painted brick keeps its relief and shade but not the photo's red.
      float rlHue = max(rlBase.r, max(rlBase.g, rlBase.b));
      rlHue = clamp((rlHue - min(rlBase.r, min(rlBase.g, rlBase.b)))/max(rlHue, .001)*2., 0., 1.);
      rlRatio = mix(vec3(rlLight), rlRatio, ${f(k.tint)}*rlHue);
      rlBase *= mix(vec3(1.), clamp(rlRatio, .25, 2.4), ${strength}*rlPhotoOn);
      // Weather: broad patches, and streaks that run down walls.
      // Walls get darker toward the ground, where less sky reaches them.
      // The low side of a curb is the exception: the road right beside it throws light back.
      if (!rlLevel) rlBase = vWorldAt.y > .42 ? rlBase*mix(.62, 1., smoothstep(-.3, 4.5, vWorldAt.y)) : min(rlBase*1.7, vec3(.8));
      float rlPatch = texture2D(rlNoise, rlPlace*.0083).r;
      float rlStreak = texture2D(rlNoise, rlLevel ? rlPlace.yx*.031 : rlPlace*vec2(.012,.0011)).g;
      rlBase *= 1. + ${f(k.stain)}*(rlPatch*2.2 + rlStreak*1.6 - 1.9);
      rlLean = (rlBump.xy*2. - 1.)*${f(k.bump)}*rlPhotoOn;
      rlRough = clamp(${f(k.rough)}*mix(1., .8 + .3*rlBump.b, rlPhotoOn), .05, 1.);
      ${k.lap && hasMap ? `if (!rlLevel) rlLean.y += .1 - .5*smoothstep(.86, .97, fract(vMapUv.y*${f(k.lap)}));` : ""}
      diffuseColor.rgb = rlBase;`;
    if (k.far) surface += `
      float rlDark = 1. - smoothstep(.09, .3, dot(rlPicture, vec3(.3,.5,.2)));
      rlPane = ${name === "glass-far" ? "rlDark" : "rlWindow*rlDark"};
      diffuseColor.rgb = mix(rlBase, rlPicture*mix(1., .5, rlDark), rlWindow);
      rlLean *= 1. - rlWindow;
      rlRough = mix(rlRough, .05, rlPane);
      ${pane}
      rlLean += rlPane*(rlTilt*.035 + rlWave*.012);`;
  } else if (k.glass) surface += pane + `
      rlLean += rlTilt*.035 + rlWave*.012;
      diffuseColor.rgb *= .5;`;
  surface += `
      rlNormal = normalize(rlNormal + rlT*rlLean.x + rlB*rlLean.y);
      normal = normalize((viewMatrix*vec4(rlNormal, 0.)).xyz);
    }`;
  const shine = wet ? "" : `
    {
      vec3 rlEye = normalize(cameraPosition - vWorldAt);
      float rlFacing = clamp(dot(rlEye, rlNormal), 0., 1.);
      vec3 rlRay = reflect(-rlEye, rlNormal);
      float rlF = .04 + rlPane*.05 + (max(1. - rlRough, .04) - .04)*pow(1. - rlFacing, 5.);
      vec3 rlMirror = textureLod(rlAround, rlRay, rlRough*6.).rgb;
      outgoingLight = outgoingLight*(1. - rlF) + rlMirror*rlF*mix(.75, 1.5, rlPane);
    }`;
  return { head, surface, shine };
}
export function surfaceUniforms(name, material, photos) {
  const k = finishes[name], u = {};
  if (!k) return u;
  if (k.swap && !k.far && material.map) u.rlFlat = { value: flatColor(material.map) };
  if (k.photo) Object.assign(u, { rlPhoto: photos[k.photo].color, rlRelief: photos[k.photo].relief, rlPhotoOn: photos[k.photo].on });
  if (k.far) {
    const m = maskFor(material.userData.facade);
    Object.assign(u, { rlWindows: { value: m.map }, rlWall: { value: m.mean } });
  }
  return u;
}
