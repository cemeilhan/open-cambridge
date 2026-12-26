// Leaves for the Realistic look: the same six cards per picture as green.js, drawn with smaller leaves,
// ragged edges and gaps. Trees keep their recorded place, height and spread; only the picture on the
// cards and the way light falls on them change.
import * as T from "three";

const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
// Leaves for one card in a 512 square, back to front. Nothing reaches the edge, so cards never show a cut.
export function leafSpray(variant) {
  const r = random(411 + variant * 97), bush = variant === 3, leaves = [], twigs = [];
  const clumps = bush ? 34 : 30;
  for (let i = 0; i < clumps; i++) {
    const turn = i * 2.39996 + variant * 1.7, far = Math.sqrt((i + 0.3) / clumps) * (0.72 + 0.4 * r());
    const x = 256 + Math.cos(turn) * far * 188, y = 256 + Math.sin(turn) * far * 176;
    twigs.push([256 + (r() - 0.5) * 60, 400, x, y]);
    const size = 26 + 30 * r(), many = Math.round(size * 3.6);
    for (let k = 0; k < many; k++) {
      const a = r() * Math.PI * 2, d = size * Math.pow(r(), 0.62) * (1 + 0.25 * Math.sin(a * 3 + i));
      const px = x + Math.cos(a) * d * 1.15, py = y + Math.sin(a) * d * 0.85;
      const length = 9 + 8 * r();
      if (px < 14 + length || px > 498 - length || py < 14 + length || py > 498 - length) continue;
      // Leaves on the top of a clump catch the sky, those under it sit in its shade.
      const light = 0.5 + 0.34 * ((y - py) / size) + 0.24 * (r() - 0.5);
      leaves.push({ x: px, y: py, length, turn: a + (r() - 0.5) * 2, light: Math.min(1, Math.max(0.12, light)), hue: r() });
    }
  }
  leaves.sort((a, b) => a.light - b.light);
  return { leaves, twigs };
}
export function leafTexture() {
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  c.width = 1536;
  c.height = 1024;
  for (let v = 0; v < 6; v++) {
    const { leaves, twigs } = leafSpray(v), ox = (v % 3) * 512, oy = Math.floor(v / 3) * 512;
    g.strokeStyle = "#4a3f30";
    for (const [a, b, x, y] of twigs) {
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(ox + a, oy + b);
      g.quadraticCurveTo(ox + (a + x) / 2, oy + (b + y) / 2 - 12, ox + x, oy + y);
      g.stroke();
    }
    for (const l of leaves) {
      const q = l.light, dx = Math.cos(l.turn) * l.length, dy = Math.sin(l.turn) * l.length;
      const wx = -dy * 0.36, wy = dx * 0.36, x = ox + l.x - dx / 2, y = oy + l.y - dy / 2;
      g.fillStyle = `rgb(${(38 + 92 * q + 22 * l.hue) | 0},${(58 + 104 * q) | 0},${(24 + 38 * q - 8 * l.hue) | 0})`;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + dx * 0.42 + wx * 1.5, y + dy * 0.42 + wy * 1.5, x + dx, y + dy);
      g.quadraticCurveTo(x + dx * 0.42 - wx * 1.5, y + dy * 0.42 - wy * 1.5, x, y);
      g.fill();
    }
  }
  // A canvas forgets the color of see-through pixels. Give them a leaf color, so leaves get no pale or dark rim.
  const { data } = g.getImageData(0, 0, 1536, 1024);
  for (let i = 0; i < data.length; i += 4)
    if (data[i + 3] < 200) {
      data[i] = 70;
      data[i + 1] = 92;
      data[i + 2] = 38;
    }
  const map = new T.DataTexture(new Uint8Array(data.buffer), 1536, 1024);
  map.flipY = map.generateMipmaps = map.needsUpdate = true;
  map.magFilter = T.LinearFilter;
  map.minFilter = T.LinearMipmapLinearFilter;
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 2;
  return map;
}

// Light for leaves: each card is lit as part of a round crown, not as a flat board.
export const leafGLSL = {
  vertexHead: "attribute vec3 crownOffset; varying vec3 vCrown;\n",
  normal: `
    vCrown = crownOffset;
    vec3 objectNormal = length(crownOffset) > .001 ? normalize(crownOffset + vec3(0.,.42,0.)) : vec3(0.,1.,0.);`,
  head: "varying vec3 vCrown; uniform sampler2D ocNoise;\n",
  // Averaging shrinks small leaves far away. Give that cover back so distant trees do not thin out.
  cover: `
    vec2 ocTexel = fwidth(vMapUv)*vec2(1536.,1024.);
    diffuseColor.a *= 1. + .28*max(0., log2(max(ocTexel.x, ocTexel.y)));
    #include <alphatest_fragment>`,
  surface: `
    {
      vec3 ocTuft = texture2D(ocNoise, vWorldAt.xz*.021 + vWorldAt.y*.013).gbr - .5;
      normal = normalize(vNormal + (viewMatrix*vec4(ocTuft*1.5, 0.)).xyz);
      float ocDeep = length(vCrown) > .001 ? smoothstep(.15, 1., length(vCrown)) : .8;
      float ocUnder = length(vCrown) > .001 ? clamp(.86 + .3*vCrown.y, .6, 1.) : 1.;
      diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3,.6,.1))), diffuseColor.rgb, .8)*vec3(.86,.98,1.05);
      diffuseColor.rgb *= mix(.66, 1., ocDeep)*ocUnder*(1. + .5*ocTuft.y);
    }`,
};
// The original branches carry no surface directions, only painted shade.
export function giveNormals(geometry) {
  if (!geometry.attributes.normal) geometry.computeVertexNormals();
}
