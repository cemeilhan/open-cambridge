import test from "node:test";
import assert from "node:assert/strict";
import { harmonics, skies, skyFor } from "./realism-sky.js";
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
  assert.ok(dark.low[1] < 0.1 && dark.exposure > clear.exposure);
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
