// Saves the Berkshire Street block that the Walk page draws, as plain triangles grouped by surface.
// Needs the page served at http://127.0.0.1:8014. Usage: node export.mjs <outdir>
import { createRequire } from "node:module"; import fs from "node:fs";
const { chromium } = createRequire(process.env.TOOLS + "/")("playwright"), out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu"] }), p = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
p.on("pageerror", e => console.log("ERR", String(e)));
await p.goto("http://127.0.0.1:8014/walk.html?light=day#F_766939_2960510"); await p.waitForFunction(() => document.getElementById("cover").hidden, null, { timeout: 90000 }); await p.waitForTimeout(3000);
const meta = await p.evaluate(() => {
  const { city, cam, g, h, t, T, mats, points, terrain } = __demo, bins = {}, tex = {}; city.updateMatrixWorld(true);
  const O = [cam.position.x, 0, cam.position.z], names = { Roads: "road", Sidewalks: "walk", Ground: "grass", Curbs: "paint", Mapped: "fence", "Street lights": "lamp", Foundations: "brick", "Illustrated entry": "solid", "Architectural trim": "solid", Glazing: "glass" };
  const byMap = new Map(Object.entries(mats).filter(([, m]) => m?.mat?.map).map(([k, m]) => [m.mat.map, k]));
  const add = (o) => {
    const mat = [].concat(o.material)[0]; let key = mat.userData.key;
    if (!key) key = byMap.get(mat.map); if (!key || o.parent === g) for (const n in names) if (o.name.startsWith(n)) key = names[n];
    if (!key) { if (!mat.map) key = "solid"; else { key = "facade" + mat.map.uuid.slice(0, 6); tex[key] ??= mat.map.image.toDataURL("image/png"); } }
    const G = o.geometry, P = G.attributes.position, U = G.attributes.uv, C = G.attributes.color, I = G.index, n = I ? I.count : P.count, B = bins[key] ??= { pos: [], col: [], uv: [] };
    const M = new T.Matrix4(), v = [0, 1, 2].map(() => new T.Vector3()), c = new T.Color(), tint = new T.Color(), far = key === "solid" || key === "fence" || key === "lamp" ? 480 : 850;
    for (let q = 0; q < (o.isInstancedMesh ? o.count : 1); q++) {
      if (o.isInstancedMesh) { o.getMatrixAt(q, M); M.premultiply(o.matrixWorld); if (o.instanceColor) o.getColorAt(q, tint); } else M.copy(o.matrixWorld);
      const flip = M.determinant() < 0;
      for (let i = 0; i < n; i += 3) {
        const id = [0, 1, 2].map(j => I ? I.getX(i + j) : i + j); if (flip) id.reverse();
        id.forEach((k, j) => v[j].fromBufferAttribute(P, k).applyMatrix4(M));
        const cx = (v[0].x + v[1].x + v[2].x) / 3 - O[0], cz = (v[0].z + v[1].z + v[2].z) / 3 - O[2]; if (Math.hypot(cx, cz) > far) continue;
        for (let j = 0; j < 3; j++) { B.pos.push(v[j].x - O[0], v[j].y, v[j].z - O[2]); if (C) c.fromBufferAttribute(C, id[j]); else c.setRGB(1, 1, 1); c.multiply(mat.color); if (o.instanceColor) c.multiply(tint); B.col.push(c.r, c.g, c.b); B.uv.push(U ? U.getX(id[j]) : 0, U ? U.getY(id[j]) : 0); }
      }
    }
  };
  g.traverse(o => o.isMesh && add(o)); h.traverse(o => o.isMesh && add(o));
  const send = {}; for (const k in bins) { const f = a => { const u = new Uint8Array(new Float32Array(a).buffer); let s = ""; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); }; send[k] = { pos: f(bins[k].pos), col: f(bins[k].col), uv: f(bins[k].uv), n: bins[k].pos.length / 9 }; }
  return { O, cam: { p: cam.position.toArray(), d: cam.getWorldDirection(new T.Vector3()).toArray(), fov: cam.fov }, points, sample: JSON.stringify(points[0]), send, tex, terr: Object.keys(terrain) };
});
const head = { O: meta.O, cam: meta.cam, points: meta.points, groups: {}, tex: Object.keys(meta.tex) };
for (const [k, s] of Object.entries(meta.send)) { head.groups[k] = s.n; for (const a of ["pos", "col", "uv"]) fs.writeFileSync(`${out}/${k}.${a}`, Buffer.from(s[a], "base64")); }
for (const [k, u] of Object.entries(meta.tex)) fs.writeFileSync(`${out}/${k}.png`, Buffer.from(u.split(",")[1], "base64"));
fs.writeFileSync(out + "/scene.json", JSON.stringify(head)); console.log(head.groups, meta.points.length, meta.sample, meta.terr, meta.cam); await b.close();
