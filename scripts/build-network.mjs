// 구미시 버스정보시스템에서 전체 노선·정류장·시간표를 받아 docs/network.json을 만든다.
// GitHub Actions가 매주 실행한다. 서버에 부담을 주지 않도록 한 번에 3개씩, 사이를 두고 요청한다.
import fs from "node:fs";
const BASE = "https://bis.gumi.go.kr/realtime/";
const OUT = new URL("../docs/network.json", import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function post(path, data = {}) {
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(BASE + path, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded; charset=UTF-8", "x-requested-with": "XMLHttpRequest" },
        body: new URLSearchParams(data),
        signal: AbortSignal.timeout(20000),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (!Array.isArray(d.rows)) throw new Error("rows 없음");
      return d.rows;
    } catch (e) {
      if (n === 4) throw new Error(`${path} ${JSON.stringify(data)}: ${e.message}`);
      await wait(1500 * n);
    }
  }
}

// ── 좌표 계산 (미터) ──
const KX = 111320 * Math.cos((36.13 * Math.PI) / 180), KY = 110950;
const xy = ([lat, lng]) => [lng * KX, lat * KY];
const dist = (a, b) => { const p = xy(a), q = xy(b); return Math.hypot(p[0] - q[0], p[1] - q[1]); };
function simplify(pts, tol) {
  const P = pts.map(xy), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let best = tol, at = -1;
    const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const t = L ? Math.max(0, Math.min(1, ((P[i][0] - P[a][0]) * dx + (P[i][1] - P[a][1]) * dy) / L)) : 0;
      const d = Math.hypot(P[i][0] - P[a][0] - t * dx, P[i][1] - P[a][1] - t * dy);
      if (d > best) { best = d; at = i; }
    }
    if (at > 0) { keep[at] = 1; st.push([a, at], [at, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
// 정류장마다 선 위의 누적 거리를 구한다. 정류장 순서대로만 나아가는 가장 가까운 배치를 찾는다(DP).
function along(line, stops) {
  const P = line.map(xy), cum = [0];
  for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
  const segs = P.length - 1;
  const cost = [], pos = [];
  for (const s of stops) {
    const q = xy(s), c = new Float64Array(segs), d = new Float64Array(segs);
    for (let i = 0; i < segs; i++) {
      const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((q[0] - P[i][0]) * dx + (q[1] - P[i][1]) * dy) / L)) : 0;
      c[i] = Math.hypot(q[0] - P[i][0] - t * dx, q[1] - P[i][1] - t * dy);
      d[i] = cum[i] + t * (cum[i + 1] - cum[i]);
    }
    cost.push(c); pos.push(d);
  }
  let prev = Float64Array.from(cost[0]);
  const back = [];
  for (let k = 1; k < stops.length; k++) {
    const cur = new Float64Array(segs), b = new Int32Array(segs);
    let m = Infinity, mi = 0;
    for (let i = 0; i < segs; i++) {
      if (prev[i] < m) { m = prev[i]; mi = i; }
      cur[i] = m + cost[k][i]; b[i] = mi;
    }
    back.push(b); prev = cur;
  }
  let i = prev.indexOf(Math.min(...prev));
  const out = new Array(stops.length);
  for (let k = stops.length - 1; k >= 0; k--) { out[k] = pos[k][i]; if (k) i = back[k - 1][i]; }
  for (let k = 1; k < out.length; k++) out[k] = Math.max(out[k], out[k - 1]);
  return out.map(Math.round);
}

const routes = await post("selectRealtimeRouteList");
const allStops = await post("selectRealtimeBusstopList");
console.log(`노선 ${routes.length}, 정류장 ${allStops.length}`);
const stops = {};
for (const s of allStops) stops[s.stopServiceid] = [s.stopKname, +(+s.stopY).toFixed(5), +(+s.stopX).toFixed(5)];

const result = new Array(routes.length);
const failed = [];
let next = 0, straight = 0;
async function worker() {
  while (next < routes.length) {
    const i = next++, r = routes[i];
    try {
      const list = (await post("getRealtimeRoute", { routeId: r.routeId })).sort((a, b) => a.brsSeqno - b.brsSeqno);
      const draw = await post("selectDrawRouteList", { routeId: r.routeId });
      const t0 = await post("getTimetableInfo", { routeId: r.routeId, brtId: r.brtId, bType: "0" });
      const t2 = await post("getTimetableInfo", { routeId: r.routeId, brtId: r.brtId, bType: "2" });
      if (list.length < 2) { failed.push(`${r.routeId}: 정류장 ${list.length}개`); continue; }
      const pts = list.map((s) => [+s.stopY, +s.stopX]);
      list.forEach((s) => { stops[s.serviceId] ??= [s.stopName, +(+s.stopY).toFixed(5), +(+s.stopX).toFixed(5)]; });
      let line = draw.map((v) => [+v.vertexY, +v.vertexX]).filter((p, k, a) => p[0] > 33 && (!k || dist(p, a[k - 1]) > 0.5));
      if (line.length < 2) { line = pts; straight++; }
      line = simplify(line, 12).map((p) => [+p[0].toFixed(5), +p[1].toFixed(5)]);
      const times = (t) => [...new Set(t.map((x) => x.starttime).filter((x) => /^\d\d:\d\d$/.test(x)))].sort();
      const wd = times(t0), we = times(t2);
      result[i] = {
        id: String(r.routeId), std: String(r.brtStandardid), no: String(r.brtId).trim(), via: r.remark || "",
        s: list.map((s) => +s.serviceId), d: along(line, pts), line: line.flat(), wd,
        ...(we.join() !== wd.join() ? { we } : {}),
      };
    } catch (e) { failed.push(e.message); }
    if (i % 40 === 0) console.log(`${i}/${routes.length}`);
    await wait(150);
  }
}
await Promise.all([worker(), worker(), worker()]);
const ok = result.filter(Boolean);
console.log(`성공 ${ok.length}, 실패 ${failed.length}, 직선 처리 ${straight}`);
failed.forEach((f) => console.log("  실패:", f));
if (ok.length < routes.length * 0.9) throw new Error("받지 못한 노선이 너무 많아 기존 파일을 유지합니다");
const date = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
fs.writeFileSync(OUT, JSON.stringify({ date, stops, routes: ok }));
console.log(`network.json ${Math.round(fs.statSync(OUT).size / 1024)}KB`);
