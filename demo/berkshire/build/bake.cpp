// Grows the trees, paints the sky and calculates bounced light for the Berkshire Street demo.
// clang++ -O3 -march=native -ffast-math -std=c++20 bake.cpp -o bake && ./bake <raw dir> <out dir> [samples]
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <fstream>
#include <functional>
#include <map>
#include <numeric>
#include <random>
#include <sstream>
#include <string>
#include <thread>
#include <unordered_map>
#include <vector>
using namespace std;
struct V { float x = 0, y = 0, z = 0; };
static V operator+(V a, V b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static V operator-(V a, V b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static V operator*(V a, float s) { return {a.x * s, a.y * s, a.z * s}; }
static V operator*(V a, V b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static float dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
static V cross(V a, V b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }
static float len(V a) { return sqrtf(dot(a, a)); }
static V norm(V a) { float l = len(a); return l > 1e-20f ? a * (1 / l) : V{0, 1, 0}; }
static V mix(V a, V b, float t) { return a * (1 - t) + b * t; }
static float mixf(float a, float b, float t) { return a + (b - a) * t; }
static float clampf(float v, float a, float b) { return min(b, max(a, v)); }
static float smooth(float a, float b, float v) { v = clampf((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); }
struct Rng { uint32_t s; explicit Rng(uint32_t v) : s(v * 2654435761u ^ 0x9e3779b9u) { if (!s) s = 1; next(); next(); } uint32_t next() { s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; } float f() { return (next() >> 8) * (1.f / 16777216.f); } float r(float a, float b) { return a + (b - a) * f(); } };
template <class F> static void parallel(int n, int grain, F fn) {
  atomic<int> at{0}; vector<thread> pool;
  for (int t = 0; t < 7; t++) pool.emplace_back([&] { for (int a; (a = at.fetch_add(grain)) < n;) for (int i = a; i < min(n, a + grain); i++) fn(i); });
  for (auto &t : pool) t.join();
}
static double now() { return chrono::duration<double>(chrono::steady_clock::now().time_since_epoch()).count(); }

// ---- scene
struct Tri { V a, e1, e2, n; int mat; }; // mat: index into albedos, or -1 leaf card
static vector<Tri> T; static vector<V> alb;
struct Node { V lo, hi; int left, count; };
static vector<Node> N; static vector<int> order;
static void build() {
  int n = T.size(); order.resize(n); iota(order.begin(), order.end(), 0); vector<V> lo(n), hi(n), c(n);
  for (int i = 0; i < n; i++) { V p[3] = {T[i].a, T[i].a + T[i].e1, T[i].a + T[i].e2}; lo[i] = hi[i] = p[0]; for (V q : p) { lo[i] = {min(lo[i].x, q.x), min(lo[i].y, q.y), min(lo[i].z, q.z)}; hi[i] = {max(hi[i].x, q.x), max(hi[i].y, q.y), max(hi[i].z, q.z)}; } c[i] = (lo[i] + hi[i]) * .5f; }
  N.clear(); N.reserve(2 * n); N.push_back({{}, {}, 0, n});
  function<void(int)> split = [&](int id) {
    int s = N[id].left, m = N[id].count; V a{1e9, 1e9, 1e9}, b{-1e9, -1e9, -1e9}, ca = a, cb = b;
    auto grow = [](V &a, V &b, V l, V h) { a = {min(a.x, l.x), min(a.y, l.y), min(a.z, l.z)}; b = {max(b.x, h.x), max(b.y, h.y), max(b.z, h.z)}; };
    for (int i = s; i < s + m; i++) { grow(a, b, lo[order[i]], hi[order[i]]); grow(ca, cb, c[order[i]], c[order[i]]); }
    N[id].lo = a; N[id].hi = b; if (m <= 4) return;
    auto area = [](V a, V b) { V d = b - a; return d.x * d.y + d.y * d.z + d.z * d.x; };
    float best = m * area(a, b); int bx = -1, bb = 0; const int K = 16;
    for (int x = 0; x < 3; x++) {
      float o = (&ca.x)[x], w = (&cb.x)[x] - o; if (w < 1e-5f) continue; V L[K], H[K]; int cnt[K] = {}; for (int k = 0; k < K; k++) L[k] = {1e9, 1e9, 1e9}, H[k] = {-1e9, -1e9, -1e9};
      for (int i = s; i < s + m; i++) { int k = min(K - 1, int(((&c[order[i]].x)[x] - o) / w * K)); cnt[k]++; grow(L[k], H[k], lo[order[i]], hi[order[i]]); }
      float RA[K]; int RC[K]; V l{1e9, 1e9, 1e9}, h{-1e9, -1e9, -1e9}; int q = 0; for (int k = K - 1; k > 0; k--) { if (cnt[k]) grow(l, h, L[k], H[k]); q += cnt[k]; RA[k] = q ? area(l, h) : 0; RC[k] = q; }
      l = {1e9, 1e9, 1e9}; h = {-1e9, -1e9, -1e9}; q = 0; for (int k = 0; k < K - 1; k++) { if (cnt[k]) grow(l, h, L[k], H[k]); q += cnt[k]; if (!q || !RC[k + 1]) continue; float cost = q * area(l, h) + RC[k + 1] * RA[k + 1] + area(a, b); if (cost < best) best = cost, bx = x, bb = k; }
    }
    int mid;
    if (bx < 0) { if (m <= 16) return; V d = cb - ca; int x = d.x > d.y ? (d.x > d.z ? 0 : 2) : (d.y > d.z ? 1 : 2); mid = s + m / 2; nth_element(order.begin() + s, order.begin() + mid, order.begin() + s + m, [&](int i, int j) { return (&c[i].x)[x] < (&c[j].x)[x]; }); }
    else { float o = (&ca.x)[bx], w = (&cb.x)[bx] - o; mid = partition(order.begin() + s, order.begin() + s + m, [&](int i) { return min(K - 1, int(((&c[i].x)[bx] - o) / w * K)) <= bb; }) - order.begin(); if (mid == s || mid == s + m) mid = s + m / 2; }
    int l = N.size(); N.push_back({{}, {}, s, mid - s}); N.push_back({{}, {}, mid, s + m - mid}); N[id].left = l; N[id].count = 0; split(l); split(l + 1);
  };
  split(0); vector<Tri> t2(n); for (int i = 0; i < n; i++) t2[i] = T[order[i]]; T.swap(t2);
}
struct Hit { float t; int tri; };
// Leaf cards let part of the light through, by chance.
static bool trace(V o, V d, float tmax, Hit &hit, bool any, Rng &rng) {
  V inv{1 / d.x, 1 / d.y, 1 / d.z}; int st[96], sp = 0; st[sp++] = 0; hit = {tmax, -1};
  while (sp) {
    const Node &n = N[st[--sp]];
    float ax = (n.lo.x - o.x) * inv.x, bx = (n.hi.x - o.x) * inv.x, ay = (n.lo.y - o.y) * inv.y, by = (n.hi.y - o.y) * inv.y, az = (n.lo.z - o.z) * inv.z, bz = (n.hi.z - o.z) * inv.z;
    float lo = max(max(min(ax, bx), min(ay, by)), max(min(az, bz), 0.f)), hi = min(min(max(ax, bx), max(ay, by)), min(max(az, bz), hit.t)); if (lo > hi) continue;
    if (n.count) for (int i = n.left; i < n.left + n.count; i++) {
      const Tri &q = T[i]; V p = cross(d, q.e2); float det = dot(q.e1, p); if (fabsf(det) < 1e-9f) continue; float f = 1 / det; V s = o - q.a; float u = dot(s, p) * f; if (u < 0 || u > 1) continue; V r = cross(s, q.e1); float v = dot(d, r) * f; if (v < 0 || u + v > 1) continue; float t = dot(q.e2, r) * f; if (t < 1e-4f || t >= hit.t) continue;
      if (q.mat < 0 && rng.f() > .42f) continue; hit = {t, i}; if (any) return true;
    } else { int a = n.left, b = a + 1; float x = (&d.x)[0], da = dot((N[a].lo + N[a].hi) - (N[b].lo + N[b].hi), d); (void)x; if (da > 0) swap(a, b); st[sp++] = b; st[sp++] = a; }
  }
  return hit.tri >= 0;
}

// ---- noise and sky
static float h3(int x, int y, int z) { uint32_t h = x * 374761393u + y * 668265263u + z * 2147483647u + 1274126177u; h = (h ^ h >> 13) * 1274126177u; h ^= h >> 16; return (h & 0xffffff) / 16777215.f; }
static float vnoise(V p) { int x = floorf(p.x), y = floorf(p.y), z = floorf(p.z); float a = p.x - x, b = p.y - y, c = p.z - z; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); c = c * c * (3 - 2 * c); auto L = [&](int j, int k) { return mixf(h3(x, y + j, z + k), h3(x + 1, y + j, z + k), a); }; return mixf(mixf(L(0, 0), L(1, 0), b), mixf(L(0, 1), L(1, 1), b), c); }
static float fbm(V p, int o) { float s = 0, a = .5f; for (; o--; a *= .5f) s += a * vnoise(p), p = p * 2.03f + V{17.1f, 9.2f, 5.7f}; return s; }
static const float D2R = M_PI / 180; static const V SUN = norm({sinf(248 * D2R) * cosf(38 * D2R), sinf(38 * D2R), -cosf(248 * D2R) * cosf(38 * D2R)});
static const float RE = 6360e3, RA = 6420e3; static const V BR{5.8e-6f, 13.5e-6f, 33.1e-6f}; static const float BM = 9e-6f;
static float shell(V o, V d, float R) { float b = dot(o, d), c = dot(o, o) - R * R, q = b * b - c; return q < 0 ? -1 : -b + sqrtf(q); }
static V trans(float r, float m) { V k = BR * r + V{1, 1, 1} * (BM * 1.1f * m); return {expf(-k.x), expf(-k.y), expf(-k.z)}; }
static void depth(V o, V d, int n, float &r, float &m) { float L = shell(o, d, RA), s = L / n; r = m = 0; for (int i = 0; i < n; i++) { float h = len(o + d * (s * (i + .5f))) - RE; if (h < 0) h = 0; r += expf(-h / 7994) * s; m += expf(-h / 1200) * s; } }
static V sunColor; static const float SUNPOWER = 20;
static V clearSky(V d) {
  if (d.y < .004f) d = norm({d.x, .004f, d.z}); V o{0, RE + 50, 0}; float L = shell(o, d, RA); const int n = 40; float r = 0, m = 0, mu = dot(d, SUN), pr = 3 / (16 * M_PI) * (1 + mu * mu), g = .76f, pm = 3 / (8 * M_PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * powf(1 + g * g - 2 * g * mu, 1.5f)); V R, M; float last = 0;
  for (int i = 0; i < n; i++) { float f = (i + 1.f) / n, t = L * f * f, s = t - last; V p = o + d * (last + s * .5f); last = t; float h = len(p) - RE, hr = expf(-h / 7994) * s, hm = expf(-h / 1200) * s; r += hr; m += hm; float a, b; depth(p, SUN, 10, a, b); V k = trans(r + a, m + b); R = R + k * hr; M = M + k * hm; }
  V c = (R * BR * pr + M * (BM * pm)) * SUNPOWER; float grey = dot(c, {.3f, .5f, .2f}); return c * 1.25f + V{.012f, .014f, .017f} * SUNPOWER * grey; // a little multiple scattering
}
static float cloudDensity(V p) { // miles-ish units, layer between y=1 and 1.75
  float h = (p.y - 1) / .75f; if (h < 0 || h > 1) return 0; float base = fbm({p.x * .75f + 3.1f, .4f, p.z * .75f + 8.7f}, 3); float cover = smooth(.44f, .66f, base); if (cover <= 0) return 0; float shape = smooth(0, .12f, h) * smooth(1, .25f, h / (cover * .95f + .05f)); float detail = fbm(p * 5.2f, 5); return max(0.f, cover * shape - detail * .62f) * 26;
}
static const int SW = 2048, SH = 1024; static vector<V> sky; static vector<float> skyRow, skyCol;
static V skyAt(V d) { float u = atan2f(d.z, d.x) / (2 * M_PI) + .5f, v = acosf(clampf(d.y, -1, 1)) / M_PI; int x = min(SW - 1, int(u * SW)), y = min(SH - 1, int(v * SH)); return sky[y * SW + x]; }
static void paintSky() {
  float a, b; depth({0, RE + 50, 0}, SUN, 40, a, b); sunColor = trans(a, b) * SUNPOWER; sky.resize(SW * SH);
  vector<V> small(256 * 128); parallel(128, 1, [&](int y) { for (int x = 0; x < 256; x++) { float p = (x + .5f) / 256 * 2 * M_PI - M_PI, t = (y + .5f) / 128 * M_PI; small[y * 256 + x] = clearSky({cosf(p) * sinf(t), cosf(t), sinf(p) * sinf(t)}); } });
  V amb{}; float w = 0; for (int y = 0; y < 64; y++) for (int x = 0; x < 256; x++) { float s = sinf((y + .5f) / 128 * M_PI); amb = amb + small[y * 256 + x] * s; w += s; } amb = amb * (1 / w);
  parallel(SH, 2, [&](int y) { Rng rng(y + 9); for (int x = 0; x < SW; x++) {
    float p = (x + .5f) / SW * 2 * M_PI - M_PI, t = (y + .5f) / SH * M_PI; V d{cosf(p) * sinf(t), cosf(t), sinf(p) * sinf(t)}; V c = clearSky(d);
    if (d.y > .03f) { float t0 = 1 / d.y, t1 = 1.75f / d.y, T0 = 1; const int n = 56; float s = (t1 - t0) / n; V acc; float mu = dot(d, SUN), ph = mixf(.55f, 1, .5f) * (.7f + .9f * powf(max(0.f, mu), 6));
      for (int i = 0; i < n && T0 > .02f; i++) { V q = d * (t0 + s * (i + rng.f())); float den = cloudDensity(q); if (den <= 0) continue; float od = 0; for (int k = 1; k < 6; k++) od += cloudDensity(q + SUN * (.045f * k)) * .045f; float lit = expf(-od * 1.1f) * .75f + expf(-od * .25f) * .25f, h = clampf((q.y - 1) / .75f, 0, 1); V L = sunColor * (lit * ph * .30f) + amb * (.55f + .75f * h); float k = expf(-den * s * 1.6f); acc = acc + L * (T0 * (1 - k)); T0 *= k; }
      float fade = smooth(.03f, .17f, d.y); c = mix(c, c * T0 + acc, fade); }
    else if (d.y < 0) c = c * mixf(1, .35f, smooth(0, .2f, -d.y));
    sky[y * SW + x] = c; } });
}

// ---- trees
struct Card { V p, n, u; float s, ao; }; struct Tree { vector<V> pos, nor; vector<float> along, girth; vector<uint32_t> ind; vector<Card> cards; float height; };
static Tree grow(int seed, float H, float R, float clear) {
  Rng g(seed * 977 + 5); Tree t; t.height = H; struct B { V p; int up; V dir; float r; int kids; }; vector<B> b; vector<V> A; float cy = clear + (H - clear) * .52f, ry = (H - clear) * .52f;
  vector<pair<V, float>> lumps; for (int i = 0; i < 9; i++) { float a = i * 2.4f + g.r(-.4, .4), y = g.r(-.5, .75), q = sqrtf(max(.1f, 1 - y * y)) * .62f; lumps.push_back({{cosf(a) * q, y * .72f, sinf(a) * q}, g.r(.36, .5)}); } lumps.push_back({{0, .35f, 0}, .6f});
  while (A.size() < 2600) { V p{g.r(-1.15, 1.15), g.r(-1.1, 1.1), g.r(-1.15, 1.15)}; bool in = false; for (auto &l : lumps) if (len(p - l.first) < l.second * (0.86f + .3f * vnoise(p * 3 + V{float(seed), 0, 0}))) in = true; if (in) A.push_back({p.x * R, cy + p.y * ry, p.z * R}); }
  b.push_back({{0, -.4f, 0}, -1, {0, 1, 0}, 0, 0}); float st = .62f; while (b.back().p.y < clear * .92f) { V d = norm(b.back().dir + V{g.r(-.07, .07), .12f, g.r(-.07, .07)}); b.push_back({b.back().p + d * st, int(b.size()) - 1, d, 0, 0}); }
  // Main limbs first, then smaller branches reach for the open space around them.
  int top = b.size() - 1; int limbs = 5 + seed % 3; for (int i = 0; i < limbs; i++) { float a = i * 2.4f + seed, tilt = g.r(.35, .95); V d = norm({cosf(a) * tilt, 1, sinf(a) * tilt}); int at = max(1, top - i % 5); for (int k = 0; k < int((H - clear) * .42f / st); k++) { d = norm(d + V{g.r(-.16, .16), .045f, g.r(-.16, .16)}); b.push_back({b[at].p + d * st, at, d, 0, 0}); at = b.size() - 1; } }
  for (int it = 0; it < 90 && !A.empty(); it++) { vector<V> pull(b.size()); vector<int> cnt(b.size()); float reach = it < 6 ? 14 : 6.5f; unordered_map<int64_t, vector<int>> cell; auto key = [&](V p, int i, int j, int k) { return (int64_t(floorf(p.x / 7) + i + 512) << 40) | (int64_t(floorf(p.y / 7) + j + 512) << 20) | int64_t(floorf(p.z / 7) + k + 512); }; for (int i = 0; i < int(b.size()); i++) cell[key(b[i].p, 0, 0, 0)].push_back(i);
    for (auto &a : A) { float bd = reach; int bi = -1; for (int i = -1; i < 2; i++) for (int j = -1; j < 2; j++) for (int k = -1; k < 2; k++) { auto f = cell.find(key(a, i, j, k)); if (f != cell.end()) for (int q : f->second) if (b[q].kids < 4) { float d = len(b[q].p - a); if (d < bd) bd = d, bi = q; } } if (bi >= 0) pull[bi] = pull[bi] + norm(a - b[bi].p), cnt[bi]++; }
    int n = b.size(); for (int i = 0; i < n; i++) if (cnt[i]) { V d = norm(norm(pull[i]) + b[i].dir * .55f + V{g.r(-.22, .22), g.r(-.12, .2), g.r(-.22, .22)}); b.push_back({b[i].p + d * st, i, d, 0, 0}); b[i].kids++; }
    if (int(b.size()) == n) break; A.erase(remove_if(A.begin(), A.end(), [&](V a) { for (int i = n; i < int(b.size()); i++) if (len(b[i].p - a) < 1.05f) return true; return false; }), A.end()); }
  int n = b.size(); vector<float> area(n, 0); vector<int> kids(n, 0), big(n, -1); for (int i = n - 1; i > 0; i--) { if (area[i] == 0) area[i] = powf(.028f, 2.35f); area[b[i].up] += area[i]; kids[b[i].up]++; } for (int i = 0; i < n; i++) b[i].r = powf(area[i], 1 / 2.35f); float scale = (H * .0155f) / b[2].r; for (auto &q : b) q.r = max(.02f, q.r * powf(scale, smooth(.03f, .3f, q.r))); for (int i = 0; i < 5; i++) b[i].r *= 1 + .5f * powf(1 - i / 5.f, 2.f);
  for (int i = 1; i < n; i++) if (big[b[i].up] < 0 || b[i].r > b[big[b[i].up]].r) big[b[i].up] = i;
  // Tubes follow each chain of thickest children, so joints stay smooth.
  vector<char> start(n, 0); start[1] = 1; for (int i = 1; i < n; i++) if (big[b[i].up] != i) start[i] = 1;
  for (int i = 1; i < n; i++) if (start[i] && b[i].r > .021f) { vector<int> ch{b[i].up}; for (int j = i; j >= 0; j = big[j]) ch.push_back(j); int sides = b[i].r > .28f ? 14 : b[i].r > .1f ? 7 : 4; V u = norm(cross(b[i].dir, fabsf(b[i].dir.y) > .9f ? V{1, 0, 0} : V{0, 1, 0})); float al = 0; int prev = -1; float r0 = b[i].r;
    int step = b[i].r > .1f ? 1 : 2; for (int k = 0; k < int(ch.size()); k += (k + step < int(ch.size()) || k == int(ch.size()) - 1) ? step : int(ch.size()) - 1 - k) { int j = ch[k]; V d = norm(k + 1 < int(ch.size()) ? b[ch[k + 1]].p - b[j].p : b[j].p - b[ch[k - 1]].p); u = norm(u - d * dot(u, d)); V v = cross(d, u); float r = min(r0 * 1.15f, b[j].r); if (k == int(ch.size()) - 1) r *= .5f; if (k) al += st * step; int base = t.pos.size(); for (int s = 0; s <= sides; s++) { float a = s * 2 * M_PI / sides; V e = u * cosf(a) + v * sinf(a); float rr = r * (1 + (r > .2f ? .09f * (vnoise(V{e.x * 2.2f, al * .35f, e.z * 2.2f} + V{float(seed), 0, 0}) - .5f) : 0)); t.pos.push_back(b[j].p + e * rr); t.nor.push_back(e); t.along.push_back(al); t.girth.push_back(float(s) / sides * max(1.f, roundf(2 * M_PI * b[i].r / 1.6f))); }
      if (prev >= 0) for (int s = 0; s < sides; s++) { uint32_t q[] = {uint32_t(prev + s), uint32_t(prev + s + 1), uint32_t(base + s), uint32_t(base + s), uint32_t(prev + s + 1), uint32_t(base + s + 1)}; t.ind.insert(t.ind.end(), q, q + 6); } prev = base; } }
  V mid{0, cy, 0}; for (int i = 1; i < n; i++) if (b[i].r < .075f && b[i].p.y > clear) { int q = kids[i] ? 2 : 5; while (q--) { V o = b[i].p - mid; V out = norm({o.x / R, o.y / ry * .8f + .25f, o.z / R}); V n = norm(out * .75f + V{g.r(-1, 1), g.r(-.35, 1.15), g.r(-1, 1)}); V u = norm(cross(n, norm({g.r(-1, 1), g.r(-.5, .5), g.r(-1, 1)}))); t.cards.push_back({b[i].p + b[i].dir * g.r(0, .5) + V{g.r(-.75, .75), g.r(-.6, .6), g.r(-.75, .75)}, n, u, g.r(1.0, 1.5), 1}); } }
  shuffle(t.cards.begin(), t.cards.end(), mt19937(seed)); return t;
}

// ---- input
static vector<float> readf(const string &p) { ifstream f(p, ios::binary | ios::ate); if (!f) return {}; size_t n = f.tellg(); f.seekg(0); vector<float> v(n / 4); f.read((char *)v.data(), n); return v; }
struct Vert { V p, n, c; float u = 0, v = 0, lu = 0, lv = 0; V light; };
struct Group { string key; vector<Vert> v; bool mapped = false; };
static const float NEAR = 330;
struct Chart { V o, t, b, n; float w, h; int x, y, W, H; };

static V gather(V p, V n, int samples, Rng &rng) { // incoming light over pi, without direct sun. x is -1 for a point buried in something
  int buried = 0; V t = norm(cross(n, fabsf(n.y) > .9f ? V{1, 0, 0} : V{0, 1, 0})), b = cross(n, t), sum; int side = max(1, int(sqrtf(samples))); samples = side * side;
  for (int i = 0; i < samples; i++) { float a = (i % side + rng.f()) / side * 2 * M_PI, r2 = (i / side + rng.f()) / side, r = sqrtf(r2); V d = norm(t * (r * cosf(a)) + b * (r * sinf(a)) + n * sqrtf(1 - r2)); V o = p + n * .012f, k{1, 1, 1};
    for (int depth = 0; depth < 4; depth++) { Hit h; if (!trace(o, d, 2500, h, false, rng)) { V s = skyAt(d); sum = sum + k * (d.y < 0 ? s * .35f : s); break; }
      const Tri &q = T[h.tri]; if (!depth && q.mat >= 0 && dot(q.n, d) > .02f && h.t < 3) { buried++; break; } V N2 = dot(q.n, d) > 0 ? q.n * -1 : q.n, at = o + d * h.t; V c = q.mat < 0 ? V{.085f, .135f, .03f} : alb[q.mat]; k = k * c;
      float cs = dot(N2, SUN); bool leaf = q.mat < 0; if (leaf) cs = fabsf(cs) * .8f; if (cs > 0) { Hit s; V j = norm(SUN + V{rng.r(-.005, .005), rng.r(-.005, .005), rng.r(-.005, .005)}); if (!trace(at + (leaf ? SUN : N2) * .02f, j, 2500, s, true, rng)) sum = sum + k * sunColor * (cs / float(M_PI)); }
      if (depth == 3) break; V tt = norm(cross(N2, fabsf(N2.y) > .9f ? V{1, 0, 0} : V{0, 1, 0})), bb = cross(N2, tt); float a2 = rng.f() * 2 * M_PI, q2 = rng.f(), rr = sqrtf(q2); o = at + N2 * .012f; d = norm(tt * (rr * cosf(a2)) + bb * (rr * sinf(a2)) + N2 * sqrtf(1 - q2)); if (depth > 0) { float pmax = max(k.x, max(k.y, k.z)); pmax = clampf(pmax * 1.5f, .1f, 1); if (rng.f() > pmax) break; k = k * (1 / pmax); } } }
  if (buried > samples * .3f) return {-1, 0, 0}; return sum * (1.f / (samples - buried));
}
template <class A> static void put(ofstream &f, const A &a) { f.write((const char *)&a, sizeof a); }
static uint8_t enc(float v, float m) { return uint8_t(clampf(sqrtf(max(0.f, v) / m), 0, 1) * 255 + .5f); }
static void ppm(const string &p, int w, int h, const vector<V> &im, float m) { ofstream f(p, ios::binary); f << "P6\n" << w << " " << h << "\n255\n"; Rng r(3); for (auto &c : im) for (int i = 0; i < 3; i++) f.put(char(uint8_t(clampf(sqrtf(max(0.f, (&c.x)[i]) / m) * 255 + r.f(), 0, 255)))); }

int main(int argc, char **argv) {
  string raw = string(argv[1]) + "/", out = string(argv[2]) + "/"; int S = argc > 3 ? atoi(argv[3]) : 64; double t0 = now();
  ifstream sf(raw + "list.txt"); string key; vector<Group> G; vector<V> spots; vector<float> calip; string line;
  while (getline(sf, line)) { stringstream s(line); string k; s >> k; if (k == "tree") { V p; float c; s >> p.x >> p.y >> p.z >> c; spots.push_back(p); calip.push_back(c); continue; }
    auto P = readf(raw + k + ".pos"), C = readf(raw + k + ".col"), U = readf(raw + k + ".uv"); Group g; g.key = k; bool fac = k.rfind("facade", 0) == 0, small = k == "solid" || k == "fence" || k == "lamp"; g.mapped = fac || k == "boards" || k == "brick" || k == "tan" || k == "shingle";
    for (size_t i = 0; i + 8 < P.size(); i += 9) { Vert v[3]; for (int j = 0; j < 3; j++) { v[j].p = {P[i + 3 * j], P[i + 3 * j + 1], P[i + 3 * j + 2]}; v[j].c = {C[i + 3 * j], C[i + 3 * j + 1], C[i + 3 * j + 2]}; v[j].u = U[(i / 3 + j) * 2]; v[j].v = U[(i / 3 + j) * 2 + 1]; } V n = cross(v[1].p - v[0].p, v[2].p - v[0].p); float ar = len(n) * .5f; if (ar < 1e-6f) continue; n = norm(n); V m = (v[0].p + v[1].p + v[2].p) * (1 / 3.f); float d = hypotf(m.x, m.z); if (small && d > 260 && ar < .22f) continue; if (small && d > 160 && ar < .012f) continue; for (auto &q : v) q.n = n; g.v.insert(g.v.end(), v, v + 3); }
    // A pane carries its size and a random number instead of a color, for the room drawn behind it.
    if (k == "glass") for (size_t i = 0; i + 5 < g.v.size(); i += 6) { V lo = g.v[i].p, hi = lo; for (int j = 0; j < 6; j++) { V q = g.v[i + j].p; lo = {min(lo.x, q.x), min(lo.y, q.y), min(lo.z, q.z)}; hi = {max(hi.x, q.x), max(hi.y, q.y), max(hi.z, q.z)}; } float w = hypotf(hi.x - lo.x, hi.z - lo.z), h = hi.y - lo.y; for (int j = 0; j < 6; j++) g.v[i + j].c = {powf(h3(i, 5, 9), 2), powf(clampf(w / 16, 0, 1), 2), powf(clampf(h / 16, 0, 1), 2)}; }
    G.push_back(move(g)); }
  { // The city's sidewalks are sheets with no side. Where no curb covers the edge, close it with concrete.
    Group *walk = nullptr, *curb = nullptr; for (auto &g : G) { if (g.key == "walk") walk = &g; if (g.key == "paint") curb = &g; }
    if (walk && curb) { auto key = [](V p) { return make_tuple(int(roundf(p.x * 50)), int(roundf(p.y * 50)), int(roundf(p.z * 50))); }; map<pair<tuple<int, int, int>, tuple<int, int, int>>, int> uses; auto edge = [&](V a, V b) { auto x = key(a), y = key(b); return x < y ? make_pair(x, y) : make_pair(y, x); };
      for (size_t i = 0; i < walk->v.size(); i += 3) for (int j = 0; j < 3; j++) uses[edge(walk->v[i + j].p, walk->v[i + (j + 1) % 3].p)]++;
      size_t made = 0; for (size_t i = 0; i < walk->v.size(); i += 3) for (int j = 0; j < 3; j++) { V a = walk->v[i + j].p, b = walk->v[i + (j + 1) % 3].p, c = walk->v[i + (j + 2) % 3].p; if (uses[edge(a, b)] != 1 || hypotf(a.x, a.z) > 300 || hypotf(b.x - a.x, b.z - a.z) < .02f) continue; V o = norm(V{b.z - a.z, 0, a.x - b.x}); if (dot(o, c - a) > 0) o = o * -1.f; V in = o * -.06f, d{0, -.6f, 0}, top{0, -.01f, 0}; V q[4] = {a + in + top, b + in + top, b + in + d, a + in + d}; if (dot(cross(q[1] - q[0], q[2] - q[0]), o) < 0) swap(q[0], q[1]), swap(q[2], q[3]);
        for (int k : {0, 1, 2, 0, 2, 3}) { Vert v; v.p = q[k]; v.n = o; v.c = {.3f, .3f, .29f}; curb->v.push_back(v); } made++; } printf("sidewalk edges closed %zu\n", made); } }
  paintSky(); printf("sky %.1fs sun %.2f %.2f %.2f\n", now() - t0, sunColor.x, sunColor.y, sunColor.z);
  float skyMax = 5; ppm(out + "sky.ppm", SW, SH, sky, skyMax);

  auto albedo = [](const string &k, V c) -> V { if (k == "road") return {.115f, .113f, .11f}; if (k == "walk") return {.36f, .35f, .325f}; if (k == "grass") return {.075f, .115f, .03f}; if (k == "brick") return V{.30f, .125f, .08f}; if (k == "tan") return {.40f, .28f, .18f}; if (k == "shingle") return {.16f, .16f, .165f}; if (k == "glass") return {.05f, .055f, .06f}; if (k.rfind("facade", 0) == 0) return c * .36f; return c * .82f; };
  map<uint32_t, int> seen; auto matOf = [&](V c) { uint32_t q = (uint32_t(clampf(c.x, 0, 1) * 63) << 12) | (uint32_t(clampf(c.y, 0, 1) * 63) << 6) | uint32_t(clampf(c.z, 0, 1) * 63); auto f = seen.find(q); if (f != seen.end()) return f->second; alb.push_back({min(c.x, .85f), min(c.y, .85f), min(c.z, .85f)}); return seen[q] = int(alb.size()) - 1; };
  auto addTri = [&](V a, V b, V c, int m) { T.push_back({a, b - a, c - a, norm(cross(b - a, c - a)), m}); };
  for (auto &g : G) for (size_t i = 0; i < g.v.size(); i += 3) addTri(g.v[i].p, g.v[i + 1].p, g.v[i + 2].p, matOf(albedo(g.key, g.v[i].c)));
  // Trees
  const int VAR = 5; vector<Tree> tr; for (int i = 0; i < VAR; i++) tr.push_back(grow(i + 3, (float[]){36, 41, 33, 45, 38}[i], (float[]){14.5, 16, 14, 17, 15}[i], (float[]){9, 10.5, 8.5, 11, 9.5}[i]));
  { // each tree shades its own inner leaves
    for (auto &t : tr) { vector<Tri> keep; keep.swap(T); for (auto &c : t.cards) { V v = cross(c.n, c.u); V a = c.p + (c.u + v) * (-c.s * .6f); addTri(a, a + c.u * (1.2f * c.s), a + v * (1.2f * c.s), -1); addTri(a + (c.u + v) * (1.2f * c.s), a + v * (1.2f * c.s), a + c.u * (1.2f * c.s), -1); } build(); parallel(t.cards.size(), 64, [&](int i) { Rng r(i + 1); auto &c = t.cards[i]; int open = 0; for (int k = 0; k < 48; k++) { V d; do d = {r.r(-1, 1), r.r(-.35, 1), r.r(-1, 1)}; while (dot(d, d) > 1); Hit h; if (!trace(c.p + norm(d) * .5f, norm(d), 60, h, true, r)) open++; } c.ao = open / 48.f; }); T.swap(keep); } }
  struct Inst { V p; float yaw, s; int v; }; vector<Inst> inst; { Rng r(77); for (size_t i = 0; i < spots.size(); i++) { float h = clampf(17 + calip[i] * 1.75f, 18, 54) * r.r(.92, 1.08); int v = r.next() % VAR; inst.push_back({spots[i], r.f() * 6.2832f, h / tr[v].height, v}); } }
  size_t leafs = 0; for (auto &q : inst) { auto &t = tr[q.v]; float c = cosf(q.yaw) * q.s, s = sinf(q.yaw) * q.s; auto M = [&](V p) { return V{c * p.x + s * p.z, q.s * p.y, -s * p.x + c * p.z}; }; int bark = matOf({.17f, .14f, .115f}); for (size_t i = 0; i < t.ind.size(); i += 3) addTri(q.p + M(t.pos[t.ind[i]]), q.p + M(t.pos[t.ind[i + 1]]), q.p + M(t.pos[t.ind[i + 2]]), bark); for (auto &k : t.cards) { V v = cross(k.n, k.u); V a = q.p + M(k.p + (k.u + v) * (-k.s * .6f)), u = M(k.u) * (1.2f * k.s), w = M(v) * (1.2f * k.s); addTri(a, a + u, a + w, -1); addTri(a + u + w, a + w, a + u, -1); leafs += 2; } }
  for (auto &t : tr) printf("tree %zu cards %zu bark tris\n", t.cards.size(), t.ind.size() / 3); build(); printf("scene %zu tris, %zu leaf, bvh %.1fs\n", T.size(), leafs, now() - t0);

  // Point every face at the open side.
  for (auto &g : G) { int n = g.v.size() / 3; bool ground = g.key == "road" || g.key == "walk" || g.key == "grass"; atomic<int> fl{0}; parallel(n, 256, [&](int i) { Vert *v = &g.v[i * 3]; V nn = v[0].n; bool flip; if (ground) flip = nn.y < 0; else { V m = (v[0].p + v[1].p + v[2].p) * (1 / 3.f); Rng r(i + 7); float sc[2] = {}; for (int s = 0; s < 2; s++) { V w = s ? nn * -1 : nn; for (int k = 0; k < 40; k++) { V d; do d = {r.r(-1, 1), r.r(-1, 1), r.r(-1, 1)}; while (dot(d, d) > 1); d = norm(norm(d) + w); Hit h; if (!trace(m + w * .03f, d, 500, h, false, r)) sc[s]++; else if (T[h.tri].mat < 0) sc[s] += .5f; } } flip = sc[1] > sc[0] * 2 + 2; } if (flip) { swap(v[1], v[2]); for (int j = 0; j < 3; j++) v[j].n = nn * -1; fl++; } }); if (fl) printf("  %s turned %d of %d\n", g.key.c_str(), int(fl), n); }

  // Long thin pieces get extra points, so light can change along them.
  for (auto &g : G) if (!g.mapped && g.key != "road" && g.key != "walk" && g.key != "grass") { vector<Vert> o; function<void(Vert, Vert, Vert, int)> cut = [&](Vert a, Vert b, Vert c, int k) { float ab = len(a.p - b.p), bc = len(b.p - c.p), ca = len(c.p - a.p), m = max(ab, max(bc, ca)); float lim = hypotf(a.p.x, a.p.z) < 150 ? 3.2f : 9; if (m < lim || k > 5 || (g.key == "solid" && len(cross(b.p - a.p, c.p - a.p)) > 28 && k == 0) || g.key == "glass" || g.key.rfind("number", 0) == 0) { o.push_back(a); o.push_back(b); o.push_back(c); return; } auto half = [](Vert p, Vert q) { Vert r = p; r.p = (p.p + q.p) * .5f; r.c = (p.c + q.c) * .5f; r.u = (p.u + q.u) / 2; r.v = (p.v + q.v) / 2; return r; }; if (m == ab) { Vert h = half(a, b); cut(a, h, c, k + 1); cut(h, b, c, k + 1); } else if (m == bc) { Vert h = half(b, c); cut(a, b, h, k + 1); cut(a, h, c, k + 1); } else { Vert h = half(c, a); cut(a, b, h, k + 1); cut(h, b, c, k + 1); } }; for (size_t i = 0; i < g.v.size(); i += 3) cut(g.v[i], g.v[i + 1], g.v[i + 2], 0); g.v.swap(o); }

  // Wall light goes in an atlas, one rectangle per flat wall.
  vector<Chart> charts; const int AT = 2048; const float DEN = 2.6f; struct Ref { int g, tri, chart; }; vector<Ref> refs;
  for (int gi = 0; gi < int(G.size()); gi++) { auto &g = G[gi]; bool some = g.key == "solid"; if (!g.mapped && !some) continue; map<array<int, 4>, vector<int>> pl; int n = g.v.size() / 3; for (int i = 0; i < n; i++) { V nn = g.v[i * 3].n, m = (g.v[i * 3].p + g.v[i * 3 + 1].p + g.v[i * 3 + 2].p) * (1 / 3.f); if (hypotf(m.x, m.z) > NEAR || (some && len(cross(g.v[i * 3 + 1].p - g.v[i * 3].p, g.v[i * 3 + 2].p - g.v[i * 3].p)) <= 28)) continue; pl[{int(roundf(nn.x * 40)), int(roundf(nn.y * 40)), int(roundf(nn.z * 40)), int(roundf(dot(nn, m) * 14))}].push_back(i); }
    for (auto &[k, list] : pl) { vector<int> par(list.size()); iota(par.begin(), par.end(), 0); function<int(int)> f = [&](int i) { return par[i] == i ? i : par[i] = f(par[i]); }; vector<pair<V, V>> bx; for (int i : list) { V a = g.v[i * 3].p, b = a; for (int j = 1; j < 3; j++) { V q = g.v[i * 3 + j].p; a = {min(a.x, q.x), min(a.y, q.y), min(a.z, q.z)}; b = {max(b.x, q.x), max(b.y, q.y), max(b.z, q.z)}; } bx.push_back({a, b}); } for (size_t i = 0; i < list.size(); i++) for (size_t j = 0; j < i; j++) { auto &a = bx[i], &b = bx[j]; if (a.first.x < b.second.x + .1f && b.first.x < a.second.x + .1f && a.first.y < b.second.y + .1f && b.first.y < a.second.y + .1f && a.first.z < b.second.z + .1f && b.first.z < a.second.z + .1f) par[f(i)] = f(j); }
      map<int, vector<int>> cl; for (size_t i = 0; i < list.size(); i++) cl[f(i)].push_back(list[i]); for (auto &[r, tl] : cl) { V nn = g.v[tl[0] * 3].n; V t = fabsf(nn.y) > .95f ? V{1, 0, 0} : norm(cross({0, 1, 0}, nn)), b = cross(nn, t); float a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9; for (int i : tl) for (int j = 0; j < 3; j++) { V p = g.v[i * 3 + j].p; a0 = min(a0, dot(p, t)); a1 = max(a1, dot(p, t)); b0 = min(b0, dot(p, b)); b1 = max(b1, dot(p, b)); } Chart c; c.t = t; c.b = b; c.n = nn; c.o = t * a0 + b * b0 + nn * dot(nn, g.v[tl[0] * 3].p); c.w = a1 - a0; c.h = b1 - b0; float dist = max(0.f, hypotf(c.o.x, c.o.z) - 120), q = DEN * (dist > 60 ? .5f : 1); c.W = clampf(ceilf(c.w * q) + 3, 4, 700); c.H = clampf(ceilf(c.h * q) + 3, 4, 700); for (int i : tl) refs.push_back({gi, i, int(charts.size())}); charts.push_back(c); } } }
  vector<int> od(charts.size()); iota(od.begin(), od.end(), 0); sort(od.begin(), od.end(), [&](int a, int b) { return charts[a].H > charts[b].H; }); int cx = 0, cy = 0, rowh = 0; for (int i : od) { auto &c = charts[i]; if (cx + c.W > AT) cx = 0, cy += rowh, rowh = 0; c.x = cx; c.y = cy; cx += c.W; rowh = max(rowh, c.H); } int AH = (cy + rowh + 15) / 16 * 16; printf("%zu charts, atlas %dx%d\n", charts.size(), AT, AH);
  for (auto &r : refs) for (int j = 0; j < 3; j++) { auto &v = G[r.g].v[r.tri * 3 + j]; auto &c = charts[r.chart]; float a = dot(v.p - c.o, c.t) / max(c.w, .01f), b = dot(v.p - c.o, c.b) / max(c.h, .01f); v.lu = (c.x + 1.5f + a * (c.W - 3)) / AT; v.lv = (c.y + 1.5f + b * (c.H - 3)) / AH; }
  const float LM = 6; vector<V> atlas(AT * AH);
  parallel(charts.size(), 1, [&](int ci) { auto &c = charts[ci]; Rng r(ci + 100); vector<V> im(c.W * c.H); for (int y = 0; y < c.H; y++) for (int x = 0; x < c.W; x++) { float a = clampf((x + .5f - 1.5f) / (c.W - 3), .004f, .996f), b = clampf((y + .5f - 1.5f) / (c.H - 3), .004f, .996f); im[y * c.W + x] = gather(c.o + c.t * (a * c.w) + c.b * (b * c.h), c.n, S, r); }
    for (int go = 0; go < 24; go++) { bool any = false; vector<V> o = im; for (int y = 0; y < c.H; y++) for (int x = 0; x < c.W; x++) if (im[y * c.W + x].x < 0) { V s; int n = 0; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { int X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= c.W || Y >= c.H || im[Y * c.W + X].x < 0) continue; s = s + im[Y * c.W + X]; n++; } if (n) o[y * c.W + x] = s * (1.f / n); else any = true; } im.swap(o); if (!any) break; } for (auto &q : im) if (q.x < 0) q = {};
    for (int y = 0; y < c.H; y++) for (int x = 0; x < c.W; x++) { V s; float w = 0, l0 = dot(im[y * c.W + x], {.3f, .5f, .2f}); for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { int X = x + i, Y = y + j; if (X < 0 || Y < 0 || X >= c.W || Y >= c.H) continue; V q = im[Y * c.W + X]; float l = dot(q, {.3f, .5f, .2f}), k = (i ? .7f : 1) * (j ? .7f : 1) / (1 + 12 * fabsf(l - l0) / (l0 + .05f)); s = s + q * k; w += k; } atlas[(c.y + y) * AT + c.x + x] = s * (1 / w); } });
  ppm(out + "walls.ppm", AT, AH, atlas, LM); printf("walls %.1fs\n", now() - t0);
  // Ground light is one overhead picture.
  const int GN = 2048; const float GR = 256; vector<V> gm(GN * GN); vector<float> gy(GN * GN, -1e9); { for (auto &g : G) if (g.key == "road" || g.key == "walk" || g.key == "grass") for (size_t i = 0; i < g.v.size(); i += 3) { V p[3] = {g.v[i].p, g.v[i + 1].p, g.v[i + 2].p}; float s = GN / (2 * GR); float X[3], Z[3]; for (int j = 0; j < 3; j++) X[j] = (p[j].x + GR) * s, Z[j] = (p[j].z + GR) * s; int x0 = max(0.f, floorf(min({X[0], X[1], X[2]}) - 1)), x1 = min(GN - 1.f, ceilf(max({X[0], X[1], X[2]}) + 1)), z0 = max(0.f, floorf(min({Z[0], Z[1], Z[2]}) - 1)), z1 = min(GN - 1.f, ceilf(max({Z[0], Z[1], Z[2]}) + 1)); float ar = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]); if (fabsf(ar) < 1e-6f) continue; for (int z = z0; z <= z1; z++) for (int x = x0; x <= x1; x++) { float px = x + .5f, pz = z + .5f, a = ((X[1] - px) * (Z[2] - pz) - (X[2] - px) * (Z[1] - pz)) / ar, b = ((X[2] - px) * (Z[0] - pz) - (X[0] - px) * (Z[2] - pz)) / ar, c = 1 - a - b; if (a < -.01f || b < -.01f || c < -.01f) continue; gy[z * GN + x] = max(gy[z * GN + x], a * p[0].y + b * p[1].y + c * p[2].y); } } }
  parallel(GN, 2, [&](int z) { Rng r(z + 5000); for (int x = 0; x < GN; x++) { float y = gy[z * GN + x]; if (y < -1e8f) continue; V p{(x + .5f) / GN * 2 * GR - GR, y + .03f, (z + .5f) / GN * 2 * GR - GR}; gm[z * GN + x] = gather(p, {0, 1, 0}, S * 3 / 4, r); } });
  for (int go = 0; go < 16; go++) { vector<V> o = gm; parallel(GN, 8, [&](int z) { for (int x = 0; x < GN; x++) if (gm[z * GN + x].x < 0) { V s; int n = 0; for (int j = -1; j < 2; j++) for (int i = -1; i < 2; i++) { int X = x + i, Z = z + j; if (X < 0 || Z < 0 || X >= GN || Z >= GN || gm[Z * GN + X].x < 0 || gy[Z * GN + X] < -1e8f) continue; s = s + gm[Z * GN + X]; n++; } if (n) o[z * GN + x] = s * (1.f / n); } }); gm.swap(o); } for (auto &q : gm) if (q.x < 0) q = {};
  { vector<V> o = gm; parallel(GN, 8, [&](int z) { for (int x = 0; x < GN; x++) { V s; float w = 0, l0 = dot(gm[z * GN + x], {.3f, .5f, .2f}), y0 = gy[z * GN + x]; for (int j = -2; j < 3; j++) for (int i = -2; i < 3; i++) { int X = x + i, Z = z + j; if (X < 0 || Z < 0 || X >= GN || Z >= GN || gy[Z * GN + X] < -1e8f) continue; V q = gm[Z * GN + X]; float l = dot(q, {.3f, .5f, .2f}), k = expf(-(i * i + j * j) * .3f); if (y0 > -1e8f) k /= 1 + 9 * fabsf(l - l0) / (l0 + .05f) + 8 * fabsf(gy[Z * GN + X] - y0); s = s + q * k; w += k; } if (w > 0) o[z * GN + x] = s * (1 / w); } }); gm.swap(o); } ppm(out + "ground.ppm", GN, GN, gm, LM);
  { vector<uint8_t> cls(GN * GN); for (auto &g : G) { int c = g.key == "road" ? 1 : g.key == "walk" ? 2 : g.key == "grass" ? 3 : 0; if (!c) continue; for (size_t i = 0; i < g.v.size(); i += 3) { V *p[3] = {&g.v[i].p, &g.v[i + 1].p, &g.v[i + 2].p}; float s = GN / (2 * GR), X[3], Z[3]; for (int j = 0; j < 3; j++) X[j] = (p[j]->x + GR) * s, Z[j] = (p[j]->z + GR) * s; float ar = (X[1] - X[0]) * (Z[2] - Z[0]) - (X[2] - X[0]) * (Z[1] - Z[0]); if (fabsf(ar) < 1e-6f) continue; for (int z = max(0.f, min({Z[0], Z[1], Z[2]})); z <= min(GN - 1.f, max({Z[0], Z[1], Z[2]})); z++) for (int x = max(0.f, min({X[0], X[1], X[2]})); x <= min(GN - 1.f, max({X[0], X[1], X[2]})); x++) { float px = x + .5f, pz = z + .5f, a = ((X[1] - px) * (Z[2] - pz) - (X[2] - px) * (Z[1] - pz)) / ar, b = ((X[2] - px) * (Z[0] - pz) - (X[0] - px) * (Z[2] - pz)) / ar; if (a < 0 || b < 0 || a + b > 1) continue; float y = a * p[0]->y + b * p[1]->y + (1 - a - b) * p[2]->y; if (y > gy[z * GN + x] - .03f) cls[z * GN + x] = c; } } }
    const int barkMat = matOf({.17f, .14f, .115f}); // branches overhead do not block walking, trunks do
    ofstream hf(out + "ground.bin", ios::binary); for (int z = 0; z < GN; z += 4) for (int x = 0; x < GN; x += 4) { float y = gy[z * GN + x]; put(hf, int16_t(y < -1e8f ? -32768 : roundf(y * 200))); } for (int z = 0; z < GN; z += 4) for (int x = 0; x < GN; x += 4) { V a{(x + 2) / float(GN) * 2 * GR - GR, gy[z * GN + x] + .2f, (z + 2) / float(GN) * 2 * GR - GR}; Hit h; Rng r(1); bool in = trace(a, {0.001f, 1, 0.001f}, 60, h, false, r) && T[h.tri].mat >= 0 && !(T[h.tri].mat == barkMat && h.t > 7); hf.put(char(cls[z * GN + x] | (in ? 8 : 0))); } } printf("ground %.1fs\n", now() - t0);

  // Everything else carries its light on its corners. Shared corners are joined.
  ofstream mf(out + "scene.bin", ios::binary), js(out + "scene.txt"); size_t total = 0, tv = 0;
  for (auto &g : G) { bool ground = g.key == "road" || g.key == "walk" || g.key == "grass", fac = g.key.rfind("facade", 0) == 0, num = g.key.rfind("number", 0) == 0; if (g.v.empty()) continue; map<pair<int, int>, vector<int>> cells; for (size_t i = 0; i < g.v.size(); i += 3) { V m = (g.v[i].p + g.v[i + 1].p + g.v[i + 2].p) * (1 / 3.f); cells[{int(floorf(m.x / 110)), int(floorf(m.z / 110))}].push_back(i); }
    for (auto &[ck, tl] : cells) { unordered_map<string, uint32_t> id; vector<Vert> vs; vector<V> mid; vector<uint32_t> ix; for (int i : tl) for (int j = 0; j < 3; j++) { const Vert &v = g.v[i + j]; int32_t k[13] = {int(roundf(v.p.x * 400)), int(roundf(v.p.y * 400)), int(roundf(v.p.z * 400)), int(roundf(v.n.x * 30)), int(roundf(v.n.y * 30)), int(roundf(v.n.z * 30)), int(v.c.x * 255), int(v.c.y * 255), int(v.c.z * 255), int(v.lu * 65535), int(v.lv * 65535), fac || num || g.key == "glass" ? int(v.u * 2000) : 0, fac || num || g.key == "glass" ? int(v.v * 2000) : 0}; string s((char *)k, sizeof k); auto [f, nw] = id.try_emplace(s, vs.size()); if (nw) vs.push_back(v), mid.push_back((g.v[i].p + g.v[i + 1].p + g.v[i + 2].p) * (1 / 3.f)); ix.push_back(f->second); }
      if (!ground) parallel(vs.size(), 64, [&](int i) { Vert &v = vs[i]; if (v.lu > 0) return; Rng r(i * 31 + 7); float d = hypotf(v.p.x, v.p.z); int s = d < 170 ? S : d < 330 ? S / 2 : 16; V to = mid[i] - v.p; float l = len(to); v.light = gather(v.p + to * (min(.22f, l * .3f) / max(l, 1e-4f)) + v.n * .02f, v.n, max(16, s), r); });
      if (!ground) for (int go = 0; go < 3; go++) for (size_t i = 0; i < ix.size(); i += 3) { V s; int n = 0; for (int j = 0; j < 3; j++) if (vs[ix[i + j]].light.x >= 0) s = s + vs[ix[i + j]].light, n++; if (n && n < 3) for (int j = 0; j < 3; j++) if (vs[ix[i + j]].light.x < 0) vs[ix[i + j]].light = s * (1.f / n); }
      if (!ground) parallel(vs.size(), 64, [&](int i) { Vert &v = vs[i]; if (v.light.x >= 0) return; Rng r(i + 9); v.light = gather(mid[i] + v.n * .03f, v.n, 32, r); });
      if (!ground) { V s; int n = 0; for (auto &v : vs) if (v.light.x >= 0) s = s + v.light, n++; for (auto &v : vs) if (v.light.x < 0) v.light = n ? s * (.45f / n) : V{}; }
      if (g.key == "paint") { vector<V> o(vs.size()); parallel(vs.size(), 64, [&](int i) { V s; int n = 0; for (auto &w : vs) if (dot(w.n, vs[i].n) > .8f && dot(w.p - vs[i].p, w.p - vs[i].p) < 36) s = s + w.light, n++; o[i] = s * (1.f / n); }); for (size_t i = 0; i < vs.size(); i++) vs[i].light = o[i]; }
      if (ground) parallel(vs.size(), 64, [&](int i) { Vert &v = vs[i]; if (fabsf(v.p.x) < GR - 8 && fabsf(v.p.z) < GR - 8) return; Rng r(i + 3); v.light = gather(v.p + V{0, .1f, 0}, {0, 1, 0}, 25, r); });
      V lo{1e9, 1e9, 1e9}, hi{-1e9, -1e9, -1e9}; for (auto &v : vs) lo = {min(lo.x, v.p.x), min(lo.y, v.p.y), min(lo.z, v.p.z)}, hi = {max(hi.x, v.p.x), max(hi.y, v.p.y), max(hi.z, v.p.z)}; V c = (lo + hi) * .5f, h = (hi - lo) * .5f; float sc = max(.5f, max(h.x, max(h.y, h.z)));
      js << g.key << " " << vs.size() << " " << ix.size() << " " << size_t(mf.tellp()) << " " << c.x << " " << c.y << " " << c.z << " " << sc << "\n"; auto q = [&](float a, float b) { return int16_t(clampf(roundf((a - b) / sc * 32767), -32767, 32767)); };
      for (auto &v : vs) { put(mf, q(v.p.x, c.x)); put(mf, q(v.p.y, c.y)); put(mf, q(v.p.z, c.z)); put(mf, int16_t(0)); } for (auto &v : vs) for (float a : {v.n.x, v.n.y, v.n.z, 0.f}) put(mf, int8_t(roundf(a * 127))); for (auto &v : vs) { for (float a : {v.c.x, v.c.y, v.c.z}) put(mf, enc(a, 1)); put(mf, uint8_t(255)); } for (auto &v : vs) { put(mf, enc(v.light.x, LM)); put(mf, enc(v.light.y, LM)); put(mf, enc(v.light.z, LM)); put(mf, uint8_t(v.lu > 0 ? 255 : 0)); } for (auto &v : vs) { put(mf, uint16_t(v.lu * 65535)); put(mf, uint16_t(v.lv * 65535)); } for (auto &v : vs) { put(mf, v.u); put(mf, v.v); } for (auto i : ix) put(mf, i); total += ix.size() / 3; tv += vs.size(); } }
  printf("mesh %zu tris %zu points %.1fs\n", total, tv, now() - t0);
  // Trees: shapes once, then where each stands and the light it gets.
  ofstream tf(out + "trees.bin", ios::binary); for (int i = 0; i < VAR; i++) { auto &t = tr[i]; js << "tree " << t.pos.size() << " " << t.ind.size() << " " << t.cards.size() << " " << size_t(tf.tellp()) << " " << t.height << "\n"; for (size_t k = 0; k < t.pos.size(); k++) { put(tf, t.pos[k]); put(tf, t.nor[k]); put(tf, t.girth[k]); put(tf, t.along[k]); } for (auto k : t.ind) put(tf, k); for (auto &c : t.cards) { put(tf, c.p); put(tf, c.n); put(tf, c.u); put(tf, c.s); put(tf, c.ao); } }
  for (size_t i = 0; i < inst.size(); i++) { auto &q = inst[i]; Rng r(i + 40); V a = gather(q.p + V{0, 26 * q.s, 0} + SUN * 20, {0, 1, 0}, 144, r), b; if (a.x < 0) a = gather(q.p + V{0, 45 * q.s, 0}, {0, 1, 0}, 144, r); if (a.x < 0) a = {.5f, .6f, .7f}; int bn = 0; for (int k = 0; k < 8; k++) { V e = gather(q.p + V{cosf(k * .785f) * 3.5f, 3, sinf(k * .785f) * 3.5f}, {0, 1, 0}, 50, r); if (e.x >= 0) b = b + e, bn++; } b = bn ? b * (1.f / bn) : a * .5f; js << "at " << q.v << " " << q.p.x << " " << q.p.y << " " << q.p.z << " " << q.yaw << " " << q.s << " " << a.x << " " << a.y << " " << a.z << " " << b.x << " " << b.y << " " << b.z << "\n"; }
  js << "sun " << SUN.x << " " << SUN.y << " " << SUN.z << " " << sunColor.x << " " << sunColor.y << " " << sunColor.z << "\n"; js << "max " << skyMax << " " << LM << " " << AT << " " << AH << " " << GR << "\n"; printf("done %.1fs\n", now() - t0);
}
