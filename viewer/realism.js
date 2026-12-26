// The Realistic look. The page keeps its own materials, lights and sky. This module holds a second
// set and puts it on only while a frame is drawn, so Geometry view, the wet street, X-ray and the
// original look all keep working from the same scene. Building shapes and records are not touched.
import * as T from "three";
import { finishOf, noiseTexture, photoTextures, surfaceGLSL, surfaceUniforms } from "./realism-materials.js";
import { giveNormals, leafGLSL, leafTexture } from "./realism-trees.js";
import { createSky, horizonGLSL, skyFor } from "./realism-sky.js";

export function supportsRealism(renderer) {
  return renderer.capabilities.isWebGL2 !== false && renderer.extensions.has("EXT_color_buffer_float");
}

// A clear sun edge from four reads instead of the page's softer, slower one. If three.js ever changes this
// text, the replacement does nothing and the page's own shadows stay.
const shadowGLSL = T.ShaderChunk.shadowmap_pars_fragment.replace("#if defined( SHADOWMAP_TYPE_PCF )", `
  #if defined( RL_SHADOW )
    vec2 rlGrid = shadowMapSize*.62, rlTexel = shadowCoord.xy*rlGrid - .5, rlPart = fract(rlTexel);
    vec2 rlOne = 1./rlGrid, rlAt = (floor(rlTexel) + .5)*rlOne;
    #if RL_SHADOW == 1
      // Leaf cards lie close behind one another, so they need more room before one shades the next.
      shadow = texture2DCompare(shadowMap, shadowCoord.xy, shadowCoord.z - rlOne.x*RL_LEAF_ROOM);
    #else
      shadow = mix(
        mix(texture2DCompare(shadowMap, rlAt, shadowCoord.z), texture2DCompare(shadowMap, rlAt + vec2(rlOne.x, 0.), shadowCoord.z), rlPart.x),
        mix(texture2DCompare(shadowMap, rlAt + vec2(0., rlOne.y), shadowCoord.z), texture2DCompare(shadowMap, rlAt + rlOne, shadowCoord.z), rlPart.x), rlPart.y);
    #endif
  #elif defined( SHADOWMAP_TYPE_PCF )`);
const vertexHead = `varying vec3 vWorldAt;\n`;
const vertexWorld = `#include <project_vertex>
  vec4 rlAt = vec4(transformed, 1.);
  #ifdef USE_INSTANCING
    rlAt = instanceMatrix*rlAt;
  #endif
  vWorldAt = (modelMatrix*rlAt).xyz;`;
// Haze goes into the light before tone mapping, not over the finished picture as three's fog does.
const hazeGLSL = `
  {
    vec3 rlWay = vWorldAt - cameraPosition;
    float rlFar = length(rlWay);
    float rlThick = rlFar*rlDensity;
    float rlHaze = 1. - exp(-rlThick*rlThick*rlThick - .12*rlThick);
    outgoingLight = mix(outgoingLight, rlHorizon(rlWay/max(rlFar, .001)), rlHaze);
  }
  #include <opaque_fragment>`;

export function createRealism({ renderer, scene, sun, fill, dome, sky: page, lite, refresh = () => {}, onFail = refresh }) {
  if (!supportsRealism(renderer)) return null;
  const sky = createSky(renderer, lite);
  const shared = { ...sky.uniforms, rlDensity: { value: 0.0019 }, rlAround: { value: sky.around }, rlNoise: { value: noiseTexture() } };
  const photos = photoTextures(Math.min(2, renderer.capabilities.getMaxAnisotropy()), refresh);
  const pairs = new WeakMap(), swapped = [];
  let stale = true, look, live = false, exposure = 1, failed = false, leaves, wasOn = false;
  // Finer sun shadows near the viewer. They are drawn only when the viewer has moved on, so walking costs the same.
  const shadowSize = sun.shadow.mapSize.x, fine = !lite && renderer.capabilities.maxTextureSize >= 8192 ? 4096 : shadowSize;
  function shadowDetail(size) {
    if (sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    renderer.shadowMap.needsUpdate = true;
  }
  sky.probe.visible = false;
  scene.add(sky.probe);

  function dress(source) {
    const kept = source.userData.reflective || source.customProgramCacheKey?.() === "oc-window-sky-v1";
    // Wet streets are only drawn under a dim sky, where a finer shadow edge would not show.
    const soaked = !!source.isMeshStandardMaterial && source.customProgramCacheKey().startsWith("wet-");
    const leaf = !!source.userData.crownSun, bark = source.userData.finish === "bark";
    let copy;
    if (leaf || bark) {
      copy = new T.MeshLambertMaterial({ map: source.map, vertexColors: true, side: source.side, alphaTest: source.alphaTest });
    } else if (source.isMeshBasicMaterial) {
      // Signs and lamp faces keep their own brightness.
      copy = source.clone();
    } else if (soaked) copy = source.clone();
    else if (source.isMeshStandardMaterial) {
      // Dry pavement gets its grain and shine from the photo textures, so the page's own grain maps are not read too.
      copy = new T.MeshLambertMaterial({ map: source.map, aoMap: source.aoMap, side: source.side, vertexColors: source.vertexColors });
      copy.userData = JSON.parse(JSON.stringify(source.userData));
    }
    else {
      copy = new T.MeshLambertMaterial();
      copy.copy(source);
    }
    copy.fog = false;
    const hook = kept || leaf ? null : source.onBeforeCompile, key = leaf ? "leaf" : kept ? "" : source.customProgramCacheKey();
    const finish = source.isMeshBasicMaterial && !bark ? null : finishOf(source);
    const glsl = surfaceGLSL(finish, { wet: key.startsWith("wet-"), hasMap: !!source.map });
    const own = surfaceUniforms(finish, source, photos.set);
    copy.onBeforeCompile = (shader, r) => {
      hook?.call(source, shader, r);
      Object.assign(shader.uniforms, shared, own);
      shader.vertexShader = vertexHead + shader.vertexShader.replace("#include <project_vertex>", vertexWorld);
      shader.fragmentShader = `#define RL_SHADOW ${leaf || soaked ? 1 : 4}\n#define RL_LEAF_ROOM ${leaf ? "2.5" : "0."}\nvarying vec3 vWorldAt; uniform float rlDensity;\n${horizonGLSL}\n${glsl.head}\n` +
        shader.fragmentShader
          .replace("#include <shadowmap_pars_fragment>", shadowGLSL)
          .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + glsl.surface)
          .replace("#include <opaque_fragment>", glsl.shine + hazeGLSL);
    };
    if (leaf) {
      const plain = copy.onBeforeCompile;
      copy.onBeforeCompile = (shader, r) => {
        plain(shader, r);
        shader.vertexShader = leafGLSL.vertexHead + shader.vertexShader.replace("#include <beginnormal_vertex>", leafGLSL.normal);
        shader.fragmentShader = leafGLSL.head + shader.fragmentShader
          .replace("#include <alphatest_fragment>", leafGLSL.cover)
          .replace("#include <normal_fragment_maps>", leafGLSL.surface);
      };
      copy.userData.leaf = true;
    }
    copy.userData.tree = leaf || bark;
    copy.customProgramCacheKey = () => "realistic|" + finish + "|" + !!source.map + "|" + key;
    source.addEventListener("dispose", function drop() {
      source.removeEventListener("dispose", drop);
      pairs.delete(source);
      copy.dispose();
    });
    return copy;
  }
  function pair(material) {
    if (!material.isMeshLambertMaterial && !material.isMeshStandardMaterial && !material.isMeshBasicMaterial) return material;
    let copy = pairs.get(material);
    if (!copy) pairs.set(material, (copy = dress(material)));
    // Leaves carry a painted tint for each light setting. Here the light itself does that.
    if (copy.userData.tree) copy.color.setScalar(copy.userData.leaf ? 1 : 2);
    else copy.color.copy(material.color);
    if (copy.userData.leaf && leaves && copy.map !== leaves) copy.map = leaves;
    copy.opacity = material.opacity;
    return copy;
  }
  // three.js only logs a shader that does not compile and leaves its object out. Go back to the page's own look instead.
  const pageHandler = renderer.debug.onShaderError;
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    if (!wasOn) return pageHandler?.(gl, program, vertex, fragment);
    if (!failed) console.warn("The Realistic look is off:", gl.getShaderInfoLog(fragment) || gl.getShaderInfoLog(vertex) || gl.getProgramInfoLog(program));
    failed = true;
    setTimeout(onFail);
  };
  const saved = {};
  function put() {
    Object.assign(saved, {
      sun: sun.intensity, sunColor: sun.color.getHex(), fill: fill.visible, dome: dome.material, fog: scene.fog,
      tone: renderer.toneMapping, exposure: renderer.toneMappingExposure,
    });
    sun.intensity = look.strength;
    sun.color.setRGB(...look.sun);
    fill.visible = false;
    sky.probe.visible = true;
    shared.rlDensity.value = T.MathUtils.clamp(scene.fog.density * 0.51, 0.0012, 0.0026);
    scene.fog = null;
    dome.material = sky.material(live);
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    scene.traverse((o) => {
      if (!o.material || o === dome || o.isSprite) return;
      const next = Array.isArray(o.material) ? o.material.map(pair) : pair(o.material);
      if (next === o.material) return;
      swapped.push(o, o.material, o.receiveShadow);
      o.material = next;
      if (next.userData?.tree) {
        o.receiveShadow = true;
        if (!next.userData.leaf) giveNormals(o.geometry);
      }
    });
  }
  function takeOff() {
    for (let i = 0; i < swapped.length; i += 3) {
      swapped[i].material = swapped[i + 1];
      swapped[i].receiveShadow = swapped[i + 2];
    }
    swapped.length = 0;
    sun.intensity = saved.sun;
    sun.color.setHex(saved.sunColor);
    fill.visible = saved.fill;
    sky.probe.visible = false;
    scene.fog = saved.fog;
    dome.material = saved.dome;
    renderer.toneMapping = saved.tone;
    renderer.toneMappingExposure = saved.exposure;
  }
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    stale = true;
    renderer.shadowMap.needsUpdate = true;
    refresh();
  });
  return {
    get failed() { return failed; },
    // Called when the light setting or the live weather changes.
    light(name, weather) {
      live = !!weather;
      look = skyFor(weather?.name ?? name, { live, cloudBias: page.cloudBias.value, nightFactor: page.nightFactor.value });
      exposure = look.exposure;
      this.moon = weather?.moon;
      stale = true;
    },
    // Called once the first view is on screen.
    loadTextures() {
      photos.load(new URL("walk/realism/", document.baseURI).href);
      if (leaves) return;
      try {
        leaves = leafTexture();
        renderer.shadowMap.needsUpdate = true;
        refresh();
      } catch (err) {
        console.warn("The Realistic leaves could not be drawn:", err);
      }
    },
    // Runs one frame's drawing with the Realistic look on. Anything that fails returns the page to its own look.
    draw(on, paint) {
      on &&= !failed && !!look;
      if (on !== wasOn) {
        wasOn = on;
        shadowDetail(on ? fine : shadowSize);
      }
      if (!on) return paint();
      try {
        if (stale) {
          sky.set(look, page.towardSun.value, { stars: page.nightFactor.value, moon: this.moon });
          stale = false;
        }
        if (live) sky.drift(page.cloudShift.value);
        put();
        paint();
      } catch (err) {
        failed = true;
        console.warn("The Realistic look is off:", err);
      } finally {
        if (saved.dome) takeOff();
      }
      if (failed) {
        wasOn = false;
        shadowDetail(shadowSize);
        paint();
      }
    },
  };
}
