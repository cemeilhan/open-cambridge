import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync } from "node:fs";
import * as T from "three";
import { shadeArchitecture } from "./architecture.js";
import { photographed, photos, sideStreet } from "./street-photos.js";

const kinds = { asphalt: "ground", concrete: "ground", brick: "wall" };
function compile(name, lib) {
  const material = shadeArchitecture(lib === "standard" ? new T.MeshStandardMaterial() : new T.MeshLambertMaterial(), kinds[name]);
  const key = material.customProgramCacheKey();
  photographed(material, name);
  const shader = { uniforms: {}, vertexShader: T.ShaderLib[lib].vertexShader, fragmentShader: T.ShaderLib[lib].fragmentShader };
  material.onBeforeCompile(shader);
  return { ...shader, key, photoKey: material.customProgramCacheKey() };
}

test("street photos join the shared light instead of replacing it", () => {
  for (const [name, lib] of [["asphalt", "standard"], ["concrete", "standard"], ["brick", "lambert"]]) {
    const s = compile(name, lib);
    assert.match(s.fragmentShader, /ocLight\(/);
    assert.match(s.fragmentShader, /spOn\*spReady\*spPainted>\.5/);
    assert.match(s.vertexShader, /vStreet = /);
    assert.ok(!/undefined|\[object/.test(s.vertexShader + s.fragmentShader));
    assert.notEqual(s.key, s.photoKey);
    // The surface has to change before the light falls on it.
    const lights = s.fragmentShader.indexOf("#include <lights_fragment_begin>");
    assert.ok(s.fragmentShader.indexOf("spSeen = ") > 0 && s.fragmentShader.indexOf("spSeen = ") < lights);
    for (const u of ["spOn", "spReady", "spPhoto", "spPainted", "ocOn"]) assert.ok(u in s.uniforms, u);
  }
  assert.ok(compile("brick", "lambert").uniforms.spFlat);
});

test("photos stay off, and download nothing, away from side streets", () => {
  const s = compile("asphalt", "standard");
  sideStreet(false, () => assert.fail("nothing should load"));
  assert.equal(s.uniforms.spOn.value, 0);
  assert.equal(s.uniforms.spReady.value, 0);
});

test("every photo is present and the set stays small", () => {
  let bytes = 0;
  for (const name in photos) {
    const file = new URL("../walk/street-photos/" + name + ".webp", import.meta.url);
    assert.ok(existsSync(file), name);
    bytes += statSync(file).size;
  }
  assert.ok(bytes < 260_000, bytes + " bytes");
});
