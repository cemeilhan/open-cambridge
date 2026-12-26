// Photographed asphalt, concrete and brick on the side streets. Each picture only says how much lighter
// or darker a spot is than the surface's average, and which way it slopes, so every street, sidewalk and
// foundation keeps its own color. The shared light in architecture.js is applied afterwards, as before.
import * as T from "three";

// feet: the width of one copy. depth: how strongly its light and dark show. slope: how strongly its relief shows.
export const photos = {
  asphalt: { feet: 5.2, depth: 0.85, slope: 0.7 },
  concrete: { feet: 7.4, depth: 1.7, slope: 0.6 },
  brick: { feet: 3.44, depth: 0.9, slope: 1 },
};
const blank = new T.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
blank.needsUpdate = true;
// Shared by every material. A picture that has not loaded, or never does, leaves its surface as it was.
const side = { value: 0 }, set = {};
for (const name in photos) set[name] = { photo: { value: blank }, ready: { value: 0 } };

let started = false;
// Called after a block is shown. Nothing downloads until someone stands on a side street.
export function sideStreet(on, refresh, anisotropy = 4) {
  side.value = on ? 1 : 0;
  if (!on || started) return;
  started = true;
  const loader = new T.TextureLoader();
  for (const name in photos)
    loader.loadAsync("walk/street-photos/" + name + ".webp").then((map) => {
      map.wrapS = map.wrapT = T.RepeatWrapping;
      map.anisotropy = anisotropy;
      set[name].photo.value = map;
      set[name].ready.value = 1;
      refresh();
    }).catch((error) => console.warn("Street photo did not load:", name, error));
}

// The painted brick is drawn at another size, so the photo replaces its pattern with its average color.
// It follows "Brick and clapboard detail", which repaints that pattern in place.
const painted = { on: { value: 1 }, flat: { value: new T.Vector3(1, 1, 1) } }, always = { value: 1 };
export function photographBrick(on, map) {
  painted.on.value = on ? 1 : 0;
  if (on) painted.flat.value.copy(average(map));
}
function average(map) {
  const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true });
  c.width = c.height = 32;
  g.drawImage(map.image, 0, 0, 32, 32);
  const p = g.getImageData(0, 0, 32, 32).data, color = new T.Color(), sum = new T.Vector3();
  for (let i = 0; i < p.length; i += 4) {
    color.setRGB(p[i] / 255, p[i + 1] / 255, p[i + 2] / 255, T.SRGBColorSpace);
    sum.add(new T.Vector3(color.r, color.g, color.b));
  }
  return sum.multiplyScalar(4 / p.length);
}

// own: the material has a painted brick of its own, whose average is worked out once, when first drawn.
const averages = new WeakMap();
function ownAverage(map) {
  if (!averages.has(map)) averages.set(map, { value: average(map) });
  return averages.get(map);
}
export function photographed(material, name, own = false) {
  const { feet, depth, slope } = photos[name], brick = name === "brick";
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-photo-" + name;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, { spOn: side, spReady: set[name].ready, spPhoto: set[name].photo,
      spPainted: brick ? painted.on : always, spFlat: own ? ownAverage(material.map) : painted.flat });
    shader.vertexShader = "varying vec3 vStreet;\n" + shader.vertexShader.replace("#include <project_vertex>", `
      #include <project_vertex>
      vec4 spAt = vec4(transformed,1.);
      #ifdef USE_INSTANCING
        spAt = instanceMatrix*spAt;
      #endif
      vStreet = (modelMatrix*spAt).xyz;
    `);
    shader.fragmentShader = `
      varying vec3 vStreet;
      uniform float spOn, spReady, spPainted;
      uniform sampler2D spPhoto;
      ${brick ? "uniform vec3 spFlat;" : ""}
    ` + shader.fragmentShader.replace("#include <normal_fragment_maps>", `
      #include <normal_fragment_maps>
      if (spOn*spReady*spPainted>.5) {
        // Placed in feet, so slabs, curbs and walls all share one scale.
        vec3 spN = inverseTransformDirection(normal,viewMatrix);
        bool spLevel = abs(spN.y)>.7;
        vec3 spT = spLevel ? vec3(1.,0.,0.) : normalize(vec3(spN.z,0.,-spN.x));
        vec3 spB = spLevel ? vec3(0.,0.,-1.) : vec3(0.,1.,0.);
        vec2 spUv = vec2(dot(vStreet,spT),dot(vStreet,spB))/${feet.toFixed(2)};
        vec3 spSeen = texture2D(spPhoto,spUv).rgb;
        // The same picture, much larger, breaks up the repeat with broad worn patches.
        float spWorn = texture2D(spPhoto,spUv*.043+.31).g*2.;
        float spLight = mix(1.,spSeen.g*2.,${depth.toFixed(2)})*mix(1.,spWorn,${brick ? ".12" : ".3"});
        ${brick ? `
        vec3 spBase = spFlat*diffuse;
        #ifdef USE_COLOR
          spBase *= vColor;
        #endif
        // Mortar is lighter than brick and has little color of its own.
        float spMortar = smoothstep(1.25,1.8,spSeen.g*2.);
        spBase = mix(spBase,vec3(dot(spBase,vec3(.3,.5,.2))),spMortar*.65);
        diffuseColor.rgb = spBase*spLight;` : "diffuseColor.rgb *= spLight;"}
        vec2 spLean = (spSeen.rb*2.-1.)*${slope.toFixed(2)};
        normal = normalize(normal+(viewMatrix*vec4(spT*spLean.x+spB*spLean.y,0.)).xyz);
      }
    `);
  };
  return material;
}
