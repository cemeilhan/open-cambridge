import test from "node:test";
import assert from "node:assert/strict";
import { harmonics, skies, skyFor } from "./realism-sky.js";
import { finishOf, finishes, noisePixels, surfaceGLSL, textures, windowMask } from "./realism-materials.js";
import { leafSpray } from "./realism-trees.js";
import { lightName } from "./lighting.js";

test("every light setting has a Realistic sky", () => {
  for (const name of Object.keys(skies)) assert.equal(lightName(name), name);
  assert.equal(Object.keys(skies).length, 6);
});

test("live weather darkens and grays the sky without changing the fixed settings", () => {
  const before = JSON.stringify(skies);
  const clear = skyFor("day", { live: true, cloudBias: -0.5 }), gray = skyFor("day", { live: true, cloudBias: 0.5 });
  const dark = skyFor("day", { live: true, nightFactor: 1 });
  assert.equal(clear.cloud, 0);
  assert.ok(gray.strength < clear.strength * 0.2);
  assert.ok(gray.high[2] - gray.high[0] < clear.high[2] - clear.high[0]);
  assert.ok(dark.low[1] < 0.15 && dark.exposure > clear.exposure);
  assert.equal(JSON.stringify(skies), before);
});

test("an even sky gives even light, and light from above lands on upward faces", () => {
  const size = 8, even = Array.from({ length: 6 }, () => new Float32Array(size * size * 4).fill(1));
  const flat = harmonics(size, even);
  assert.ok(Math.abs(flat[0][0] - 0.282095 * 4 * Math.PI) < 1e-3);
  for (const c of flat.slice(1)) assert.ok(Math.abs(c[0]) < 0.02);
  const above = even.map((f, i) => (i === 2 ? f : new Float32Array(f.length)));
  const lit = harmonics(size, above);
  assert.ok(lit[1][0] > 0.5);
  assert.ok(Math.abs(lit[2][0]) < 1e-6 && Math.abs(lit[3][0]) < 1e-6);
});

test("windows are found by comparing the painted wall with and without them", () => {
  const w = 4, h = 2, blank = new Uint8ClampedArray(w * h * 4).fill(200), full = blank.slice();
  full.set([20, 30, 40, 255], 4); // one window pixel in the top row
  const { mask, mean } = windowMask(full, blank, w, h);
  const hits = [...Array(w * h).keys()].filter((i) => mask[i * 4] > 127);
  assert.deepEqual(hits, [5]); // the same column, rows upside down
  assert.ok(Math.abs(mean[0] - 0.5776) < 0.001);
});

test("every finish keeps its recorded color and names a real texture", () => {
  for (const [name, k] of Object.entries(finishes)) {
    if (k.glass) continue;
    assert.ok(textures[k.photo], name);
    const { surface } = surfaceGLSL(name);
    assert.ok(surface.includes("rlRatio"), name);
  }
  assert.equal(finishOf({ userData: { facade: { kind: "brick" } } }), "brick-far");
  assert.equal(finishOf({ userData: { finish: "boards" } }), "boards");
  assert.equal(finishOf({ userData: {} }), null);
});

test("the noise picture averages near the middle and meets itself at the edges", () => {
  const n = 64, p = noisePixels(n);
  for (let c = 0; c < 3; c++) {
    let sum = 0, seam = 0;
    for (let i = 0; i < n * n; i++) sum += p[i * 4 + c];
    for (let y = 0; y < n; y++) seam = Math.max(seam, Math.abs(p[y * n * 4 + c] - p[(y * n + n - 1) * 4 + c]));
    assert.ok(Math.abs(sum / (n * n) - 128) < 20, "channel " + c);
    if (c === 0) assert.ok(seam < 70);
  }
});

test("leaves stay inside their card, repeat exactly and leave gaps", () => {
  for (let v = 0; v < 6; v++) {
    const { leaves } = leafSpray(v);
    assert.ok(leaves.length > 1500, "card " + v);
    for (const l of leaves) assert.ok(l.x > l.length && l.x < 512 - l.length && l.y > l.length && l.y < 512 - l.length);
    assert.deepEqual(leafSpray(v).leaves[7], leaves[7]);
  }
});

test("the page knows the shadow text this look replaces", async () => {
  const { ShaderChunk } = await import("three");
  assert.ok(ShaderChunk.shadowmap_pars_fragment.includes("#if defined( SHADOWMAP_TYPE_PCF )"));
});
