const $ = (id) => document.getElementById(id);
const POLL = 20000;

function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids.filter((k) => k != null));
  return e;
}

const store = {
  get() { try { return JSON.parse(localStorage.getItem("gumi-express")) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem("gumi-express", JSON.stringify(v)); } catch {} },
};

const saved = store.get();
const S = {
  line: LINES[saved.line] ? saved.line : "1",
  dir: saved.dir === 1 ? 1 : 0,
  stop: null,
  picks: saved.picks || {}, // 노선·방향마다 마지막으로 고른 정류장
  routes: {}, live: null, liveOn: null, error: null, map: null,
};

const dir = () => LINES[S.line].dirs[S.dir];
const nameOf = (no) => STOP_NAMES[no] || no;
const shortCar = (car) => car.slice(-4);

// ── 한국 시각 ──────────────────────────────
function kst() {
  const d = new Date(Date.now() + 9 * 3600e3);
  const day = d.getUTCDay();
  return { min: d.getUTCHours() * 60 + d.getUTCMinutes(), weekend: day === 0 || day === 6 };
}
const toMin = (s) => +s.slice(0, 2) * 60 + +s.slice(3);
function timesOf(id, weekend) {
  const v = VARIANTS[id];
  return weekend && v.weekend ? [...v.times.slice(0, -1), v.weekend.last].sort() : v.times;
}

// ── 정류장 ↔ TAGO 자료 연결 ─────────────────
const tagoStop = (id, no) => S.routes[id]?.find((s) => s.no === no);
function stopInfo(no) {
  for (const id of dir().routes) { const s = tagoStop(id, no); if (s) return s; }
  return null;
}
// 버스가 화면 노선도에서 어느 정류장까지 왔는지
function busStop(b) {
  let hit = null;
  for (const no of VARIANTS[b.route].stops) {
    const s = tagoStop(b.route, no);
    if (s && s.ord <= b.ord) hit = no;
  }
  return hit;
}
const coords = (s) => [s.lat, s.lng];
const valid = (o) => o && o.lat > 33 && o.lat < 39 && o.lng > 124 && o.lng < 132;

// ── 화면: 노선·방향 ─────────────────────────
function pressable(label, sub, on, fn) {
  const b = h("button", "", h("b", "", label), sub ? h("small", "", sub) : null);
  b.type = "button";
  b.setAttribute("aria-pressed", on);
  b.onclick = fn;
  return b;
}
function renderTabs() {
  $("lines").replaceChildren(...Object.entries(LINES).map(([k, l]) => pressable(l.name, l.sub, k === S.line, () => choose({ line: k, dir: 0 }))));
  $("dirs").replaceChildren(...LINES[S.line].dirs.map((d, i) => pressable(d.label, "", i === S.dir, () => choose({ dir: i }))));
}

// ── 화면: 도착 ──────────────────────────────
function nextDepartures() {
  const now = kst();
  return dir().routes
    .filter((id) => { const i = VARIANTS[id].stops.indexOf(S.stop); return i >= 0 && i < VARIANTS[id].stops.length - 1; })
    .map((id) => ({ id, time: timesOf(id, now.weekend).find((x) => toMin(x) >= now.min) }))
    .filter((x) => x.time)
    .sort((a, b) => toMin(a.time) - toMin(b.time));
}
function arrivalRow(a) {
  const v = VARIANTS[a.route];
  const sec = Math.max(0, a.sec - (Date.now() - S.live.at) / 1000);
  const min = Math.floor(sec / 60);
  const eta = min < 1 ? h("strong", "eta soon", "곧 도착") : h("strong", "eta", String(min), h("span", "", "분"));
  const me = tagoStop(a.route, S.stop);
  const bus = me && S.live.buses.find((b) => b.route === a.route && b.ord === me.ord - a.left);
  const where = bus ? ` · 지금 ${bus.at || nameOf(busStop(bus))}` : "";
  return h("li", "arrival", h("span", "badge", v.no),
    h("div", "what", h("b", "", v.stops.at(-1) === S.stop ? "여기가 종점" : `${v.to}행`), h("small", "", `${a.left}정류장 전${where}`)), eta);
}
function renderArrivals() {
  $("stopName").textContent = nameOf(S.stop);
  $("stopNo").textContent = S.stop;
  const box = $("arrivals");
  const fresh = S.live && S.liveOn === key();
  const list = fresh ? S.live.arrivals : [];
  const next = nextDepartures()[0];
  const nextLine = next
    ? h("p", "next", "다음 출발 ", h("b", "", next.time), ` · ${VARIANTS[next.id].no} · ${nameOf(VARIANTS[next.id].stops[0])}`)
    : h("p", "next", "오늘 남은 출발 편이 없어요.");
  if (list.length) box.replaceChildren(h("ul", "", ...list.map(arrivalRow)));
  else {
    let msg = "도착 정보를 불러오는 중이에요.";
    if (S.off) msg = "실시간 연결 전이라 시간표만 보여드려요.";
    else if (S.error || (fresh && S.live.errors.arrivals)) msg = `도착 정보를 불러오지 못했어요. (${S.error || S.live.errors.arrivals})`;
    else if (Object.keys(S.routes).length && !stopInfo(S.stop)) msg = "공공데이터에 이 정류장의 급행 정보가 아직 없어요.";
    else if (fresh) msg = "지금 이 정류장으로 오는 급행버스가 없어요.";
    box.replaceChildren(h("p", "empty", msg), nextLine);
  }
}
function renderStatus() {
  const el = $("status");
  if (S.off) { el.textContent = "시간표만 표시 중"; el.className = "bad"; return; }
  const err = S.error || (S.live && (S.live.errors.arrivals || S.live.errors.buses));
  const age = S.live ? Math.round((Date.now() - S.live.at) / 1000) : null;
  const ago = age == null ? "" : age < 60 ? `${Math.max(0, age)}초 전` : `${Math.floor(age / 60)}분 전`;
  el.className = err || age > 90 ? "bad" : "";
  el.textContent = err ? `연결 문제${ago ? ` · ${ago} 정보` : ""}` : ago ? `${ago} 갱신` : "불러오는 중";
  el.title = err || "";
}

// ── 화면: 노선도 ────────────────────────────
function renderStops() {
  const buses = S.live && S.liveOn === key() ? S.live.buses : [];
  $("running").textContent = S.live && S.liveOn === key() && !S.live.errors.buses ? `${buses.length}대 운행 중` : "";
  $("stops").replaceChildren(...dir().stops.map((no) => {
    const here = buses.filter((b) => busStop(b) === no);
    const btn = h("button", "stop", h("i", "dot"), h("span", "nm", nameOf(no)),
      h("span", "here", ...here.map((b) => h("span", "badge", `${VARIANTS[b.route].no} · ${shortCar(b.car)}`))));
    btn.type = "button";
    btn.setAttribute("aria-pressed", no === S.stop);
    btn.onclick = () => { choose({ stop: no }); $("panel").scrollTo({ top: 0, behavior: "smooth" }); };
    return h("li", here.length ? "on" : "", btn);
  }));
}

// ── 화면: 시간표 ────────────────────────────
function renderTimes() {
  const now = kst();
  $("times").replaceChildren(...dir().routes.map((id) => {
    const v = VARIANTS[id];
    const list = timesOf(id, now.weekend);
    const nx = list.find((x) => toMin(x) >= now.min);
    return h("section", "tt",
      h("h3", "", h("span", "badge", v.no), `${nameOf(v.stops[0])} 출발 → ${v.to}`),
      h("div", "grid", ...list.map((x) => h("span", x === nx ? "nx" : toMin(x) < now.min ? "past" : "", x))));
  }));
  $("ttNote").textContent = `첫 정류장 출발 시각이에요. ${now.weekend ? "토·일" : "평일"} 기준 · 구미시 버스정보시스템 ${DATA_DATE} 자료` +
    (dir().routes.includes("급행220") ? " · 막차는 평일 22:03, 토·일·공휴일 21:03으로 안내돼 있어요." : "");
}

// ── 지도 ────────────────────────────────────
const stopPins = new Map();
const busPins = new Map();
function drawRoute(fit) {
  if (!S.map) return;
  stopPins.forEach((p) => p.pin.remove());
  stopPins.clear();
  const main = dir().stops.filter((no) => !(S.line === "1" && S.dir === 1 && no === "10079"));
  const pts = main.map(stopInfo).filter(valid).map(coords);
  S.map.line(pts);
  for (const no of dir().stops) {
    const s = stopInfo(no);
    if (!valid(s)) continue;
    const el = h("button", "mk", h("i"), h("span", "", nameOf(no)));
    el.type = "button";
    el.setAttribute("aria-label", nameOf(no));
    el.onclick = () => choose({ stop: no });
    stopPins.set(no, { el, pin: S.map.pin(coords(s), el, 1) });
  }
  markStop();
  if (fit) S.map.fit(pts);
}
function markStop() {
  stopPins.forEach((p, no) => { p.el.classList.toggle("sel", no === S.stop); p.pin.z(no === S.stop ? 2 : 1); });
}
function drawBuses() {
  if (!S.map) return;
  const buses = S.live && S.liveOn === key() ? S.live.buses.filter(valid) : [];
  const seen = new Set();
  for (const b of buses) {
    const k = `${b.route}|${b.car}`;
    seen.add(k);
    if (busPins.has(k)) busPins.get(k).move(coords(b));
    else busPins.set(k, S.map.pin(coords(b), h("div", "busmk", VARIANTS[b.route].no.replace("급행", "급")), 3));
  }
  busPins.forEach((p, k) => { if (!seen.has(k)) { p.remove(); busPins.delete(k); } });
}

// ── 데이터 ──────────────────────────────────
const key = () => `${S.line}/${S.dir}/${S.stop}`;
let seq = 0;
let timer;
async function refresh() {
  clearTimeout(timer);
  if (!S.ready || S.off || document.hidden) return;
  const my = ++seq;
  const k = key();
  try {
    if (!Object.keys(S.routes).length) {
      S.routes = (await Tago.routes()).routes;
      if (my !== seq) return;
      drawRoute(true);
    }
    const s = stopInfo(S.stop);
    const d = await Tago.live(dir().routes, s?.node);
    if (my !== seq) return;
    S.live = d; S.liveOn = k; S.error = null;
  } catch (e) {
    if (my !== seq) return;
    S.error = e.message;
  }
  paintLive();
  timer = setTimeout(refresh, POLL);
}
function paintLive() { renderArrivals(); renderStops(); renderStatus(); drawBuses(); }

function choose(next) {
  const moved = "line" in next || "dir" in next;
  Object.assign(S, next);
  const k = `${S.line}/${S.dir}`;
  if (next.stop) S.picks[k] = next.stop;
  else S.stop = dir().stops.includes(S.picks[k]) ? S.picks[k] : dir().home;
  store.set({ line: S.line, dir: S.dir, picks: S.picks });
  renderTabs(); paintLive(); renderTimes();
  if (moved) drawRoute(true);
  else { markStop(); const s = stopInfo(S.stop); if (S.map && valid(s)) S.map.pan(coords(s)); }
  refresh();
}

function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }

$("near").onclick = () => {
  const cands = dir().stops.map((no) => ({ no, s: stopInfo(no) })).filter((x) => valid(x.s));
  if (!cands.length) return notice("정류장 위치를 아직 불러오지 못했어요.");
  if (!navigator.geolocation) return notice("이 브라우저에서는 위치를 쓸 수 없어요.");
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    const d = (s) => Math.hypot(s.lat - c.latitude, (s.lng - c.longitude) * 0.81);
    cands.sort((a, b) => d(a.s) - d(b.s));
    notice("");
    choose({ stop: cands[0].no });
  }, () => notice("위치 권한을 허용하면 가까운 정류장을 찾아드려요."), { timeout: 10000 });
};
$("reload").onclick = refresh;
document.addEventListener("visibilitychange", () => { if (!document.hidden) refresh(); });
addEventListener("resize", () => S.map?.resize());
let lastMin = kst().min;
setInterval(() => {
  renderStatus();
  if (S.live && S.liveOn === key()) renderArrivals();
  if (kst().min !== lastMin) { lastMin = kst().min; renderTimes(); renderArrivals(); }
}, 5000);

function renderKey() {
  const has = !!Tago.getKey();
  $("keyState").textContent = has ? "이 기기에 저장돼 있어요" : "입력 전";
  $("keyBox").open = !has;
  $("keyClear").hidden = !has;
}
function applyKey(value) {
  if (!Tago.setKey(value)) return notice("이 브라우저에서는 키를 저장할 수 없어요. 시크릿 모드인지 확인해 주세요.");
  $("keyInput").value = "";
  seq++;
  S.routes = {}; S.live = null; S.liveOn = null; S.error = null;
  S.off = !value;
  notice("");
  renderKey(); paintLive(); drawRoute(false); refresh();
}
$("keyForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("keyInput").value.trim();
  if (v) applyKey(v);
};
$("keyClear").onclick = () => applyKey("");

const KAKAO_STORE = "gumi-express-kakao";
const kakaoKey = () => { try { return localStorage.getItem(KAKAO_STORE) || ""; } catch { return ""; } };
function saveKakao(v) {
  try { v ? localStorage.setItem(KAKAO_STORE, v) : localStorage.removeItem(KAKAO_STORE); }
  catch { return notice("이 브라우저에서는 키를 저장할 수 없어요."); }
  location.reload(); // 지도 SDK는 한 번만 불러올 수 있어 새로 연다
}
$("kakaoForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("kakaoInput").value.trim();
  if (v) saveKakao(v);
};
$("kakaoClear").onclick = () => saveKakao("");
$("kakaoState").textContent = kakaoKey() ? "이 기기에 저장돼 있어요" : "선택";
$("kakaoClear").hidden = !kakaoKey();

(async () => {
  choose({});
  S.off = !Tago.getKey();
  S.ready = true;
  renderKey();
  if (S.off) notice("실시간 위치와 도착 시간을 보려면 아래 '인증키'에 공공데이터 키를 입력해 주세요.");
  paintLive();
  refresh();
  try {
    S.map = await createMap($("map"), kakaoKey());
    if (S.map.warning) notice(S.map.warning);
    drawRoute(true); drawBuses();
  } catch { $("map").textContent = "지도를 불러오지 못했어요."; }
})();
