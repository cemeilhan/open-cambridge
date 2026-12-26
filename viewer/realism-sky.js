// The sky for the Realistic look, and the light that comes from it. Nothing is downloaded: the sky
// follows the page's own light setting, sun direction, clouds and night, so the light on the walls
// always agrees with the shadows on the ground. Linear RGB, Y up, world space.
import * as T from "three";

// Radiance of the upper sky and the horizon, the glow around the sun, and the sun itself.
// cloud is the share of sky covered. exposure sets how bright the whole picture is.
export const skies = {
  day: { high: [0.13, 0.3, 0.68], low: [0.62, 0.74, 0.86], halo: [0.5, 0.45, 0.36], sun: [1, 0.93, 0.82], strength: 7.4, cloud: 0.46, exposure: 0.72 },
  springAfterRain: { high: [0.2, 0.36, 0.66], low: [0.72, 0.79, 0.85], halo: [0.62, 0.55, 0.42], sun: [1, 0.92, 0.79], strength: 5.8, cloud: 0.58, exposure: 0.68 },
  morning: { high: [0.13, 0.27, 0.58], low: [0.72, 0.72, 0.69], halo: [0.95, 0.66, 0.36], sun: [1, 0.84, 0.62], strength: 7, cloud: 0.4, exposure: 0.66 },
  golden: { high: [0.16, 0.24, 0.44], low: [0.66, 0.53, 0.43], halo: [1.5, 0.74, 0.27], sun: [1, 0.68, 0.38], strength: 9.5, cloud: 0.42, exposure: 0.98 },
  blueHourEmber: { high: [0.06, 0.1, 0.23], low: [0.25, 0.23, 0.3], halo: [0.72, 0.25, 0.1], sun: [1, 0.55, 0.32], strength: 0.12, cloud: 0.4, exposure: 1.7 },
  rain: { high: [0.022, 0.036, 0.082], low: [0.085, 0.095, 0.15], halo: [0.05, 0.03, 0.03], sun: [0.6, 0.72, 1], strength: 0.14, cloud: 0.72, exposure: 1.5 },
};
const night = { high: [0.01, 0.018, 0.048], low: [0.05, 0.06, 0.105] };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Live weather names one of the settings above and adds its own clouds and darkness.
export function skyFor(name, { cloudBias = 0, nightFactor = 0, live = false } = {}) {
  const base = skies[name] ?? skies.day;
  if (!live) return base;
  const gray = smooth(cloudBias, 0.08, 0.47);
  const flat = base.low.reduce((a, b) => a + b) / 3;
  const veil = [flat * 0.8, flat * 0.84, flat * 0.9];
  const high = mix(mix(base.high, veil, 0.8 * gray), night.high, nightFactor);
  const low = mix(mix(base.low, veil, 0.75 * gray), night.low, nightFactor);
  return {
    ...base, high, low,
    halo: base.halo.map((v) => v * (1 - gray) * (1 - nightFactor)),
    strength: base.strength * (1 - 0.93 * gray) * (1 - 0.98 * nightFactor),
    cloud: Math.min(1, Math.max(0, cloudBias <= -0.5 ? 0 : 0.44 + 1.1 * cloudBias)),
    exposure: base.exposure + (1.5 - base.exposure) * nightFactor,
  };
}

// The horizon alone also colors the haze, so far buildings fade into the sky behind them.
export const horizonGLSL = `
uniform vec3 ocHigh, ocLow, ocHalo, ocSunDir;
vec3 ocHorizon(vec3 dir){
  vec2 flatSun = ocSunDir.xz / max(length(ocSunDir.xz), .001);
  float g = max(dot(dir.xz / max(length(dir.xz), .001), flatSun), 0.);
  return ocLow + ocHalo * (.16*g*g + .42*pow(g, 9.));
}`;
const skyGLSL = `
${horizonGLSL}
uniform float ocCloud, ocStars;
uniform vec2 ocShift;
uniform vec3 ocSunLight;
float ocHash(vec2 p){ vec3 q = fract(vec3(p.xyx)*.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float ocValue(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(ocHash(i), ocHash(i + vec2(1.,0.)), f.x), mix(ocHash(i + vec2(0.,1.)), ocHash(i + 1.), f.x), f.y);
}
float ocPuff(vec2 p){
  float n = 0., a = .5;
  for (int i = 0; i < 6; i++) { n += a*ocValue(p); p = mat2(1.62,1.18,-1.18,1.62)*p + 7.3; a *= .5; }
  return n;
}
vec3 ocSky(vec3 dir){
  float h = max(dir.y, 0.), g = max(dot(dir, ocSunDir), 0.);
  vec3 edge = ocHorizon(dir);
  vec3 sky = mix(edge, ocHigh, 1. - exp(-3.4*h));
  sky += ocHalo * (.16*pow(g, 6.) + .5*pow(g, 48.) + 1.6*pow(g, 420.)) * smoothstep(-.02, .06, dir.y);
  if (ocCloud > .01 && h > .01) {
    // Heaped clouds on a flat deck. A second look toward the sun gives them a lit and a shaded side.
    vec2 p = dir.xz/(h + .16)*1.15 - ocShift;
    vec2 toSun = ocSunDir.xz / max(length(ocSunDir.xz), .001);
    float warp = ocValue(p*.55 + 31.);
    float n = ocPuff(p + warp*.7);
    float cut = mix(.74, .3, ocCloud);
    float body = smoothstep(cut, cut + .2, n);
    float ahead = ocPuff(p + warp*.7 + toSun*.16);
    float lit = clamp(.62 + (n - ahead)*3.4, 0., 1.);
    float thick = smoothstep(cut + .06, cut + .42, n);
    vec3 shadeSide = mix(ocHigh, ocLow, .55)*.8;
    vec3 sunSide = ocLow*.75 + ocSunLight*.085*(.75 + .8*pow(g, 5.)) + ocHalo*.22*g*g;
    vec3 cloud = mix(sunSide, shadeSide, clamp(thick*.62 + (1. - lit)*.55, 0., 1.));
    sky = mix(sky, cloud, body*smoothstep(.015, .2, h)*.94);
  }
  return sky;
}`;

const quadVertex = `varying vec2 vAt; void main(){ vAt = position.xy; gl_Position = vec4(position.xy, 0., 1.); }`;
// Texture direction of each cube face, as WebGL defines them.
const faceGLSL = `
uniform int face;
vec3 faceRay(vec2 p){
  if (face == 0) return vec3(1., -p.y, -p.x);
  if (face == 1) return vec3(-1., -p.y, p.x);
  if (face == 2) return vec3(p.x, 1., p.y);
  if (face == 3) return vec3(p.x, -1., -p.y);
  if (face == 4) return vec3(p.x, -p.y, 1.);
  return vec3(-p.x, -p.y, -1.);
}`;

// Light from a picture of the sky, as nine numbers per color. Same terms as three's LightProbe.
export function harmonics(size, faces) {
  const sh = Array.from({ length: 9 }, () => [0, 0, 0]);
  let total = 0;
  const ray = [
    (x, y) => [1, -y, -x], (x, y) => [-1, -y, x], (x, y) => [x, 1, y],
    (x, y) => [x, -1, -y], (x, y) => [x, -y, 1], (x, y) => [-x, -y, -1],
  ];
  for (let f = 0; f < 6; f++)
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const u = (2 * (i + 0.5)) / size - 1, v = (2 * (j + 0.5)) / size - 1;
        const s = 1 + u * u + v * v, weight = 4 / (Math.sqrt(s) * s), l = Math.sqrt(s);
        const [x, y, z] = ray[f](u, v).map((k) => k / l);
        const basis = [0.282095, 0.488603 * y, 0.488603 * z, 0.488603 * x, 1.092548 * x * y, 1.092548 * y * z,
          0.315392 * (3 * z * z - 1), 1.092548 * x * z, 0.546274 * (x * x - y * y)];
        const p = (j * size + i) * 4;
        total += weight;
        for (let k = 0; k < 9; k++) for (let c = 0; c < 3; c++) sh[k][c] += faces[f][p + c] * weight * basis[k];
      }
  return sh.map((c) => c.map((v) => (v * 4 * Math.PI) / total));
}

export function createSky(renderer, lite) {
  const uniforms = {
    ocHigh: { value: new T.Vector3() }, ocLow: { value: new T.Vector3() }, ocHalo: { value: new T.Vector3() },
    ocSunDir: { value: new T.Vector3(0, 1, 0) }, ocSunLight: { value: new T.Vector3() },
    ocCloud: { value: 0 }, ocShift: { value: new T.Vector2() }, ocStars: { value: 0 },
  };
  const options = { type: T.HalfFloatType, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, depthBuffer: false };
  const picture = new T.WebGLCubeRenderTarget(lite ? 512 : 1024, options);
  const around = new T.WebGLCubeRenderTarget(128, options);
  const small = new T.WebGLRenderTarget(16, 16, { type: T.FloatType, depthBuffer: false });
  const painter = new T.ShaderMaterial({
    uniforms: { ...uniforms, face: { value: 0 }, street: { value: 0 } },
    vertexShader: quadVertex, depthTest: false, depthWrite: false, toneMapped: false,
    fragmentShader: `
      varying vec2 vAt; uniform float street; ${skyGLSL} ${faceGLSL}
      void main(){
        vec3 dir = normalize(faceRay(vAt));
        vec3 c = ocSky(dir);
        if (street > .5) {
          // What a window or a wall sees low down is the other side of the street, not open sky.
          vec3 ambient = mix(ocLow, ocHigh, .5);
          float skyline = .15 + .07*ocValue(vec2(atan(dir.z, dir.x)*7., 3.));
          vec3 town = (ambient*.55 + ocSunLight*.045)*vec3(.36,.32,.28);
          vec3 road = (ambient*.8 + ocSunLight*.14*max(ocSunDir.y, 0.))*vec3(.19,.185,.18);
          c = mix(c, town, 1. - smoothstep(skyline - .03, skyline + .03, dir.y));
          c = mix(c, road, 1. - smoothstep(-.16, -.02, dir.y));
        }
        gl_FragColor = vec4(min(c, vec3(24.)), 1.);
      }`,
  });
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2), painter), stage = new T.Scene(), eye = new T.Camera();
  quad.frustumCulled = false;
  stage.add(quad);
  // Still skies come from the finished picture. Moving clouds are drawn for each frame.
  const dome = (moving) => new T.ShaderMaterial({
    uniforms: { ...uniforms, picture: { value: picture.texture }, towardMoon: { value: new T.Vector3() } },
    side: T.BackSide, depthWrite: false,
    vertexShader: `varying vec3 ray; void main(){ ray = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: `
      varying vec3 ray; uniform samplerCube picture; uniform vec3 towardMoon; ${skyGLSL}
      void main(){
        vec3 dir = normalize(ray);
        vec3 c = ${moving ? "ocSky(dir)" : "textureCube(picture, dir).rgb"};
        float g = dot(dir, ocSunDir);
        c += ocSunLight*2.2*smoothstep(.99988, .99996, g)*(1. - .7*ocCloud);
        ${moving ? `
        if (ocStars > 0.) {
          float h = max(dir.y, 0.), clear = ocStars*(1. - smoothstep(.45, .8, ocCloud));
          vec2 grid = dir.xz*(96./(1. + h));
          float seed = ocHash(floor(grid));
          vec2 at = fract(grid) - .2 - .6*fract(seed*vec2(73.,289.));
          c += vec3(.7,.8,1.)*clear*smoothstep(.95,1.,seed)*(1. - smoothstep(.03,.1,length(at)))*smoothstep(.08,.4,h)*.6;
          float d = length(dir - towardMoon);
          c += vec3(1.,.95,.84)*clear*(1. - smoothstep(.016,.018,d))*.9 + vec3(.6,.75,1.)*clear*.03/(1. + 500.*d*d);
        }` : ""}
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (ocHash(gl_FragCoord.xy) - .5)/255.;
      }`,
  });
  const still = dome(false), moving = dome(true);
  const probe = new T.LightProbe();

  function paint() {
    const target = renderer.getRenderTarget(), tone = renderer.toneMapping, clear = renderer.autoClear;
    const shadows = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    renderer.toneMapping = T.NoToneMapping;
    renderer.autoClear = false;
    const faces = [];
    try {
      painter.uniforms.street.value = 0;
      for (let f = 0; f < 6; f++) {
        painter.uniforms.face.value = f;
        renderer.setRenderTarget(picture, f);
        renderer.render(stage, eye);
      }
      painter.uniforms.street.value = 1;
      for (let f = 0; f < 6; f++) {
        painter.uniforms.face.value = f;
        renderer.setRenderTarget(around, f);
        renderer.render(stage, eye);
        renderer.setRenderTarget(small);
        renderer.render(stage, eye);
        const pixels = new Float32Array(16 * 16 * 4);
        renderer.readRenderTargetPixels(small, 0, 0, 16, 16, pixels);
        faces.push(pixels);
      }
    } finally {
      renderer.setRenderTarget(target);
      renderer.toneMapping = tone;
      renderer.autoClear = clear;
      renderer.shadowMap.needsUpdate = shadows;
    }
    const sh = harmonics(16, faces);
    if (sh.some((c) => c.some((v) => !Number.isFinite(v)))) throw new Error("The sky light could not be read");
    // Eyes and cameras correct for blue shade, so take some of the blue out of the light, not the sky.
    sh.forEach((c, i) => {
      const gray = c[0] * 0.3 + c[1] * 0.5 + c[2] * 0.2;
      probe.sh.coefficients[i].set(...c.map((v) => (v + (gray - v) * 0.68) * 1.22));
    });
  }
  return {
    uniforms, probe, around: around.texture,
    material: (live) => (live ? moving : still),
    drift: (shift) => uniforms.ocShift.value.copy(shift),
    set(look, towardSun, { stars = 0, moon } = {}) {
      uniforms.ocHigh.value.fromArray(look.high);
      uniforms.ocLow.value.fromArray(look.low);
      uniforms.ocHalo.value.fromArray(look.halo);
      uniforms.ocSunDir.value.copy(towardSun).normalize();
      uniforms.ocSunLight.value.fromArray(look.sun).multiplyScalar(look.strength);
      uniforms.ocCloud.value = look.cloud;
      uniforms.ocStars.value = stars;
      if (moon) moving.uniforms.towardMoon.value.fromArray(moon).normalize();
      paint();
    },
    dispose() {
      for (const x of [picture, around, small, painter, still, moving, quad.geometry]) x.dispose();
    },
  };
}
