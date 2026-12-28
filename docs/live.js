// 노선망 자료, 실시간 버스 위치, 도착 예정 시간
const Net = { routes: [], stops: {}, byStop: new Map(), byStd: new Map(), byId: new Map(), date: "" };
const KX = 111320 * Math.cos((36.13 * Math.PI) / 180), KY = 110950; // 구미 위도에서 1도당 미터
const meters = (a, b) => Math.hypot((a[1] - b[1]) * KX, (a[0] - b[0]) * KY);
const stopName = (n) => Net.stops[n]?.[0] ?? String(n);
const stopPos = (n) => { const s = Net.stops[n]; return s && [s[1], s[2]]; };

async function loadNet() {
  const r = await fetch("network.json");
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const d = await r.json();
  Net.date = d.date;
  Net.stops = d.stops;
  Net.routes = d.routes;
  d.routes.forEach((x) => {
    // 구미시 자료에 번호나 좌표가 빈 정류장이 섞여 있으면 뺀다
    const ok = x.s.map((n) => d.stops[n]?.[1] > 35);
    x.s = x.s.filter((_, k) => ok[k]); x.d = x.d.filter((_, k) => ok[k]);
    x.pts = [];
    for (let k = 0; k < x.line.length; k += 2) x.pts.push([x.line[k], x.line[k + 1]]);
    x.cum = [0];
    for (let k = 1; k < x.pts.length; k++) x.cum.push(x.cum[k - 1] + meters(x.pts[k - 1], x.pts[k]));
    Net.byStd.set(x.std, x);
    Net.byId.set(x.id, x);
    x.s.forEach((n, k) => { if (!Net.byStop.has(n)) Net.byStop.set(n, []); Net.byStop.get(n).push([x, k]); });
  });
}

// ── 한국 시각 ──
function kst(at = Date.now()) {
  const d = new Date(at + 9 * 3600e3), day = d.getUTCDay();
  return { min: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60, weekend: day === 0 || day === 6 };
}
const toMin = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
const clock = (m) => { const x = Math.round(m) % 1440; return `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`; };
const timesOf = (r) => (kst().weekend && r.we) || r.wd;

// 두 지점 사이 예상 운행 시간(분): 주행 시간 + 정류장마다 서는 시간
// 2026-12-28 구미시 도착 예측 124건에 맞춘 값 [분당 미터, 정류장당 분]
const CITY = [1190, 0.76], EXPRESS = [650, 0.6];
const rideMin = (r, from, k, fromK) => {
  const [run, dwell] = r.no.startsWith("급행") ? EXPRESS : CITY;
  return Math.max(0, r.d[k] - from) / run + Math.max(0, k - fromK) * dwell;
};

// 선 위의 a~b 미터 구간
function slice(r, a, b) {
  const at = (m) => {
    let i = 1;
    while (i < r.cum.length - 1 && r.cum[i] < m) i++;
    const L = r.cum[i] - r.cum[i - 1] || 1, t = Math.max(0, Math.min(1, (m - r.cum[i - 1]) / L));
    return [r.pts[i - 1][0] + t * (r.pts[i][0] - r.pts[i - 1][0]), r.pts[i - 1][1] + t * (r.pts[i][1] - r.pts[i - 1][1])];
  };
  return [at(a), ...r.pts.filter((_, i) => r.cum[i] > a && r.cum[i] < b), at(b)];
}
// 노선 위 m미터 지점의 좌표
function pointAt(r, m) {
  let lo = 1, hi = r.cum.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; r.cum[mid] < m ? (lo = mid + 1) : (hi = mid); }
  const L = r.cum[lo] - r.cum[lo - 1] || 1, t = Math.max(0, Math.min(1, (m - r.cum[lo - 1]) / L));
  return [r.pts[lo - 1][0] + t * (r.pts[lo][0] - r.pts[lo - 1][0]), r.pts[lo - 1][1] + t * (r.pts[lo][1] - r.pts[lo - 1][1])];
}
// a에서 b를 보는 방위각 (북쪽 0°, 시계 방향)
const bearing = (a, b) => (Math.atan2((b[1] - a[1]) * KX, (b[0] - a[0]) * KY) * 180) / Math.PI;
// GPS를 노선 위 거리로 바꾼다. 같은 길을 두 번 지나면 hint에 가까운 쪽을 고른다.
function project(r, p, hint) {
  const all = [];
  let best = Infinity;
  for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i];
    const dx = (b[1] - a[1]) * KX, dy = (b[0] - a[0]) * KY, L = dx * dx + dy * dy;
    const px = (p[1] - a[1]) * KX, py = (p[0] - a[0]) * KY;
    const t = L ? Math.max(0, Math.min(1, (px * dx + py * dy) / L)) : 0;
    const off = Math.hypot(px - t * dx, py - t * dy);
    all.push([off, r.cum[i - 1] + t * Math.sqrt(L)]);
    if (off < best) best = off;
  }
  if (best > 400) return null;
  const near = all.filter((x) => x[0] <= best + 25);
  return near.sort((x, y) => Math.abs(x[1] - hint) - Math.abs(y[1] - hint))[0][1];
}

// ── 실시간 위치 (구미시 웹소켓) ──
// 계속 연결하면 1분에 2MB 넘게 받으므로, 5초마다 2.2초만 연결해 한 바퀴를 모은다.
const Live = { buses: new Map(), at: 0, error: null, onchange() {} };
let liveTimer, liveSock;
function pollLive() {
  clearTimeout(liveTimer);
  if (document.hidden || liveSock) return;
  let got = 0;
  const began = Date.now();
  const ws = (liveSock = new WebSocket("wss://bis.gumi.go.kr/websocket/kafkaReviver"));
  const stop = setTimeout(() => ws.close(), 7000);
  let settle;
  ws.onmessage = (e) => {
    let list;
    try { list = [].concat(JSON.parse(e.data)); } catch { return; }
    for (const b of list) {
      if (b.topicNm === "bus-end") { Live.buses.delete(String(b.busStandardId || b.busId)); continue; }
      const p = [+b.gpsY, +b.gpsX], r = Net.byStd.get(String(b.routeId));
      if (b.topicNm !== "bus-location" || !r || !(p[0] > 35 && p[0] < 37.5 && p[1] > 127 && p[1] < 130)) continue;
      got++;
      const id = String(b.busId), old = Live.buses.get(id);
      Live.buses.set(id, { id, r, p, seen: Date.now(), heading: +b.heading || 0, hint: old?.r === r && old.m != null ? old.m : +b.distance || 0 });
    }
    if (got && !settle) settle = setTimeout(() => ws.close(), 2200);
  };
  ws.onclose = () => {
    clearTimeout(stop); clearTimeout(settle);
    liveSock = null;
    const now = Date.now();
    if (got) { Live.at = now; Live.error = null; }
    else Live.error = "구미시 실시간 서버에 연결하지 못했어요.";
    for (const [id, b] of Live.buses) {
      if (now - b.seen > 120e3) { Live.buses.delete(id); continue; }
      if (b.seen > now - 9000) b.m = project(b.r, b.p, b.hint);
      if (b.m != null) { const k = b.r.d.findIndex((d) => d > b.m + 15); b.k = k < 0 ? b.r.s.length : k; } // 다음 정류장 순번
    }
    Live.onchange();
    liveTimer = setTimeout(pollLive, got ? Math.max(500, 5000 - (Date.now() - began)) : 15e3);
  };
}
const liveOk = () => Live.at && Date.now() - Live.at < 90e3;
const busesOn = (r) => (liveOk() ? [...Live.buses.values()].filter((b) => b.r === r) : []);

// 버스가 k번째 정류장에 닿기까지 남은 분
const busEta = (b, k) => rideMin(b.r, b.m, k, b.k - 1) - (Date.now() - b.seen) / 60e3;

// ── TAGO 공식 도착 예정 (인증키가 있을 때만) ──
const box = (name) => ({
  get: () => { try { return localStorage.getItem(name) || ""; } catch { return ""; } },
  set: (v) => { try { v ? localStorage.setItem(name, v) : localStorage.removeItem(name); return true; } catch { return false; } },
});
const TagoKey = box("gumi-express-key"), KakaoKey = box("gumi-express-kakao");
const Tago = { stop: null, at: 0, list: [] };
async function pollTago(stop) {
  const key = TagoKey.get();
  if (!key || !stop || (Tago.stop === stop && Date.now() - Tago.at < 30e3)) return;
  if (Tago.stop !== stop) Tago.list = [];
  Tago.stop = stop; Tago.at = Date.now();
  try {
    const q = new URLSearchParams({ _type: "json", cityCode: "37050", pageNo: "1", numOfRows: "100", nodeId: `GMB${stop - 10000}` });
    const r = await fetch(`https://apis.data.go.kr/1613000/ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList?serviceKey=${key.includes("%") ? key : encodeURIComponent(key)}&${q}`, { signal: AbortSignal.timeout(12000) });
    const it = (await r.json())?.response?.body?.items?.item;
    if (Tago.stop !== stop) return;
    Tago.at = Date.now();
    Tago.list = (it == null ? [] : [].concat(it)).map((a) => ({ id: String(a.routeid).replace(/^GMB/, ""), sec: +a.arrtime, left: +a.arrprevstationcnt }));
    Live.onchange();
  } catch { /* 공공데이터가 응답하지 않으면 위치로 계산한 값을 쓴다 */ }
}

// 한 정류장에 오는 버스 목록
function arrivalsAt(stop) {
  if (!stop) return [];
  const out = [];
  for (const [r, k] of Net.byStop.get(stop) || []) {
    if (k === 0) continue;
    for (const b of busesOn(r)) {
      if (b.m == null || b.k > k) continue;
      out.push({ r, k, bus: b, min: Math.max(0, busEta(b, k)), left: k - b.k + 1, est: true });
    }
  }
  if (Tago.stop === stop && Date.now() - Tago.at < 90e3) {
    const past = (Date.now() - Tago.at) / 60e3;
    for (const t of Tago.list) {
      const min = t.sec / 60 - past;
      if (min < -0.5) continue;
      const mine = out.filter((a) => a.r.id === t.id && a.est).sort((a, b) => a.min - b.min)[0];
      if (mine) { mine.min = Math.max(0, min); mine.est = false; }
      else {
        const r = Net.byId.get(t.id);
        if (r) out.push({ r, k: r.s.lastIndexOf(stop), bus: null, min: Math.max(0, min), left: t.left, est: false });
      }
    }
  }
  return out.sort((a, b) => a.min - b.min);
}
