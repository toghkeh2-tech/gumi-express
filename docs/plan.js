// 길찾기: 걷기 + 버스 1~2대. 실시간 위치와 시간표로 가장 빨리 도착하는 조합을 찾는다.
const WALK = 67; // 분당 미터
const walkMin = (m) => (m * 1.3) / WALK;
const NEAR = 550, CHANGE = 250, SLACK = 1.5;

let grid;
const cell = (p) => `${Math.floor((p[0] * KY) / 300)},${Math.floor((p[1] * KX) / 300)}`;
function stopsNear(p, radius) {
  if (!grid) {
    grid = new Map();
    for (const n of Net.byStop.keys()) { const q = stopPos(n); if (!q) continue; const c = cell(q); if (!grid.has(c)) grid.set(c, []); grid.get(c).push(n); }
  }
  const R = Math.ceil(radius / 300), a = Math.floor((p[0] * KY) / 300), b = Math.floor((p[1] * KX) / 300), out = [];
  for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++)
    for (const n of grid.get(`${a + i},${b + j}`) || []) { const m = meters(p, stopPos(n)); if (m <= radius) out.push([n, m]); }
  return out.sort((x, y) => x[1] - y[1]);
}

// k번째 정류장에서 t분 이후 처음 탈 수 있는 버스
function boarding(ctx, r, k, t) {
  let e = ctx.cache.get(r);
  if (!e) {
    const live = busesOn(r).filter((b) => b.m != null);
    // 실시간이 끊기면 이미 떠난 편도 시간표로 계산한다
    const deps = timesOf(r).map(toMin).filter((m) => !ctx.live || m >= ctx.now);
    ctx.cache.set(r, (e = { live, deps }));
  }
  let best = null;
  for (const b of e.live) {
    if (b.k > k) continue;
    const at = ctx.now + Math.max(0, busEta(b, k));
    if (at >= t && (!best || at < best.at)) best = { at, live: true };
  }
  const run = rideMin(r, 0, k, 0);
  for (const m of e.deps) {
    const at = m + run;
    if (at >= t) { if (!best || at < best.at) best = { at, live: false }; break; }
  }
  return best;
}

function findPlans(from, to) {
  const ctx = { now: kst().min, live: liveOk(), cache: new Map() };
  const A = stopsNear(from, NEAR), B = new Map(stopsNear(to, NEAR));
  const found = [];
  const direct = meters(from, to);
  if (direct < 1500) found.push({ legs: [], walkOnly: direct, start: ctx.now, end: ctx.now + walkMin(direct), sig: "walk" });

  const reach = new Map(); // 첫 버스로 닿는 정류장마다 가장 이른 도착
  for (const [o, m] of A) {
    const t0 = ctx.now + walkMin(m);
    for (const [r, k] of Net.byStop.get(o)) {
      if (k >= r.s.length - 1) continue;
      const on = boarding(ctx, r, k, t0);
      if (!on) continue;
      for (let j = k + 1; j < r.s.length; j++) {
        const n = r.s[j], at = on.at + rideMin(r, r.d[k], j, k), leg = { r, a: k, b: j, on: on.at, off: at, live: on.live };
        if (B.has(n)) found.push({ legs: [leg], w0: m, w1: B.get(n), start: ctx.now, end: at + walkMin(B.get(n)), sig: r.no });
        const old = reach.get(n);
        if (!old || at < old.at) reach.set(n, { at, leg, w0: m });
      }
    }
  }
  const last = new Map(); // 목적지 근처에 서는 노선
  for (const [n, m] of B) for (const [r, k] of Net.byStop.get(n)) { if (!last.has(r)) last.set(r, []); last.get(r).push([k, m]); }
  const around = new Map();
  for (const [r, ends] of last) {
    const maxK = Math.max(...ends.map((e) => e[0]));
    for (let k = 0; k < maxK; k++) {
      const s = r.s[k];
      if (!around.has(s)) { const p = stopPos(s); around.set(s, p ? stopsNear(p, CHANGE) : []); }
      let best = null;
      for (const [n, m] of around.get(s)) {
        const x = reach.get(n);
        if (!x || x.leg.r.no === r.no) continue;
        const ready = x.at + walkMin(m) + SLACK;
        if (!best || ready < best.ready) best = { ready, x, m };
      }
      if (!best) continue;
      const on = boarding(ctx, r, k, best.ready);
      if (!on) continue;
      for (const [j, w] of ends) {
        if (j <= k) continue;
        const at = on.at + rideMin(r, r.d[k], j, k);
        found.push({ legs: [best.x.leg, { r, a: k, b: j, on: on.at, off: at, live: on.live }], w0: best.x.w0, wt: best.m, w1: w, start: ctx.now, end: at + walkMin(w), sig: `${best.x.leg.r.no}>${r.no}` });
      }
    }
  }
  const score = (p) => p.end + (p.legs.length > 1 ? 6 : 0) + (walkMin((p.w0 || 0) + (p.wt || 0) + (p.w1 || 0)) * 0.6);
  const bySig = new Map();
  for (const p of found) { p.score = score(p); const o = bySig.get(p.sig); if (!o || p.score < o.score) bySig.set(p.sig, p); }
  const all = [...bySig.values()].sort((a, b) => a.score - b.score);
  // 직행이 있으면 그보다 늦게 도착하는 환승은 뺀다
  const oneRide = Math.min(...all.filter((p) => p.legs.length === 1).map((p) => p.end));
  return all.filter((p) => p.legs.length < 2 || p.end < oneRide).filter((p) => p.end - p.start < 240).slice(0, 6);
}
