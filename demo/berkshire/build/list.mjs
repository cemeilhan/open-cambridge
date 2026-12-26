// Turns the exported scene into the plain list bake.cpp reads. Trees stand on the ground under them.
import fs from "node:fs"; const d = process.argv[2] + "/", s = JSON.parse(fs.readFileSync(d + "scene.json")), out = [];
const f = k => { const b = fs.readFileSync(d + k + ".pos"); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }; const G = ["grass", "walk", "road"].map(f);
for (const k in s.groups) if (s.groups[k]) out.push(k);
for (const [e, n, c] of s.points) { const x = e - s.O[0], z = n - s.O[2]; let y = -1e9; for (const p of G) for (let i = 0; i < p.length; i += 9) { const [ax, , az, bx, , bz, cx, , cz] = p.subarray(i, i + 9), q = (bx - ax) * (cz - az) - (cx - ax) * (bz - az); if (Math.abs(q) < 1e-6) continue; const b = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / q, g = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / q; if (b < 0 || g < 0 || b + g > 1) continue; y = Math.max(y, p[i + 1] * (1 - b - g) + p[i + 4] * b + p[i + 7] * g); } if (y > -1e8) out.push(`tree ${x} ${y} ${z} ${c}`); }
fs.writeFileSync(d + "list.txt", out.join("\n") + "\n"); console.log(out.filter(l => l.startsWith("tree")).length, "trees"); 
