const $ = (id) => document.getElementById(id);
function h(tag, cls, ...kids) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (tag === "button") e.type = "button";
  e.append(...kids.filter((k) => k != null));
  return e;
}
function btn(cls, fn, ...kids) { const b = h("button", cls, ...kids); b.onclick = fn; return b; }
const RED = "#c8232c", NAVY = "#24508f";
const LINE = "#4a9be0"; // 지도 노선 색: 버스 아이콘과 맞춘다
const isExpress = (r) => r.no.includes("급행"); // 급행은 버스와 노선을 빨간색으로
const MAIN = ["급행1", "급행1-1", "급행1-2", "급행2"];
const mem = box("gumi-bus");
let saved = {};
try { saved = JSON.parse(mem.get()) || {}; } catch {}
const S = { mode: "bus", rid: null, stop: null, picked: false, recent: saved.recent || [], all: false, map: null, from: null, to: null, plans: null, pick: 0 };
const route = () => Net.byId.get(S.rid);
const family = (no) => Net.routes.filter((r) => r.no === no);
const save = () => mem.set(JSON.stringify({ rid: S.rid, stop: S.stop, picked: S.picked, recent: S.recent }));
function notice(text) { $("notice").textContent = text; $("notice").hidden = !text; }
const short = (no) => no.replace(/\s*\(.*/, "");
const note = (no) => no.match(/\((.*)\)/)?.[1];
const ends = (r) => [stopName(r.s[0]), stopName(r.s.at(-1))];

// ── 노선 고르기 ──
function choose({ rid, stop, fit = true }) {
  const before = S.rid;
  if (rid) S.rid = rid;
  const r = route();
  if (stop) { S.stop = stop; S.picked = true; }
  if (S.stop && !r.s.includes(S.stop)) {
    // 방면을 바꾸면 가장 가까운(대개 길 건너) 정류장으로 옮긴다
    const p = stopPos(S.stop);
    S.stop = p ? r.s.reduce((a, b) => (meters(stopPos(b), p) < meters(stopPos(a), p) ? b : a)) : null;
  }
  if (!MAIN.includes(r.no)) S.recent = [r.no, ...S.recent.filter((x) => x !== r.no)].slice(0, 6);
  save();
  renderChips(); renderTimes(); drawRoute(fit && before !== S.rid);
  if (S.map && stop && before === S.rid) S.map.pan(stopPos(S.stop));
  paint();
  pollTago(S.stop);
}
function pickNo(no) {
  const list = family(no);
  // 지금 보던 정류장을 지나거나, 운행 중이거나, 시간표가 있는 편을 먼저
  const score = (r) => (r.s.includes(S.stop) ? 4 : 0) + (busesOn(r).length ? 2 : 0) + (timesOf(r).length ? 1 : 0);
  choose({ rid: list.reduce((a, b) => (score(b) > score(a) ? b : a)).id });
}
function pickStop(n) {
  setMode("bus");
  const here = Net.byStop.get(n);
  const r = here.find(([x]) => x.id === S.rid)?.[0] || arrivalsAt(n)[0]?.r || here[0][0];
  choose({ rid: r.id, stop: n, fit: false });
  S.map?.pan(stopPos(n));
  $("panel").scrollTo({ top: 0 });
}
function renderChips() {
  const r = route();
  const names = [...new Set([...MAIN, ...S.recent])].filter((n) => family(n).length);
  $("chips").replaceChildren(...names.map((n) => { const b = btn("", () => pickNo(n), n); b.setAttribute("aria-pressed", n === r.no); return b; }));
  $("dirs").replaceChildren(...family(r.no).map((x) => {
    const b = btn("", () => choose({ rid: x.id }), `${ends(x)[1]} 방면`, h("small", "", x.via.replaceAll("_", " · ") || ends(x).join(" → ")));
    b.setAttribute("aria-pressed", x === r);
    return b;
  }));
  document.querySelectorAll('.scroll [aria-pressed="true"]').forEach((b) => { const p = b.parentElement; p.scrollLeft = b.offsetLeft - p.offsetLeft - 40; });
}

// ── 버스 화면 ──
function eta(min) {
  return min < 1 ? h("strong", "eta soon", "곧 도착") : h("strong", "eta", String(Math.floor(min)), h("span", "", "분"));
}
function renderArrivals() {
  $("goHere").hidden = !S.stop;
  $("stopName").textContent = S.stop ? stopName(S.stop) : "정류장을 골라주세요";
  $("stopNo").textContent = S.stop || "";
  if (!S.stop) return $("arrivals").replaceChildren(h("p", "empty", "도착 시간을 볼 정류장을 눌러주세요."), h("p", "next", "아래 정류장 목록이나 지도, 검색, 가까운 정류장에서 고를 수 있어요."));
  const list = arrivalsAt(S.stop);
  const mine = list.filter((a) => a.r.no === route().no), other = list.filter((a) => a.r.no !== route().no);
  const rows = [...mine, ...other].slice(0, 12).map((a) => btn("arrival", () => choose({ rid: a.r.id }),
    h("span", a.r.no === route().no ? "badge" : "badge gray", short(a.r.no)),
    h("span", "what", h("b", "", a.k === a.r.s.length - 1 ? "여기가 종점" : `${ends(a.r)[1]} 방면`),
      h("small", "", a.left <= 1 ? "이번 정류장 차례" : `${a.left}정류장 전`, a.bus && a.bus.k < a.r.s.length ? ` · ${stopName(a.r.s[a.bus.k])} 향하는 중` : "", a.est ? " · 예상" : "", note(a.r.no) ? ` · ${note(a.r.no)}` : "")),
    eta(a.min)));
  const kids = [];
  if (!mine.length) {
    const r = route(), k = r.s.indexOf(S.stop), now = kst().min, run = rideMin(r, 0, k, 0);
    const nx = timesOf(r).find((t) => toMin(t) >= now);
    kids.push(h("p", "empty", !Live.at && !Live.error ? "실시간 위치를 불러오는 중이에요." : !liveOk() ? "실시간 위치를 받지 못해 시간표로 보여드려요." : `지금 오는 ${r.no} 버스가 없어요.`),
      nx ? h("p", "next", `${stopName(r.s[0])} 출발 `, h("b", "", nx), k > 0 ? ` · 여기는 ${clock(toMin(nx) + run)}쯤` : "") : h("p", "next", "오늘 남은 출발 편이 없어요."));
  }
  $("arrivals").replaceChildren(...kids, ...rows);
}
function renderStatus() {
  const age = Live.at ? Math.round((Date.now() - Live.at) / 1000) : null, el = $("status");
  el.className = Live.error || age > 60 ? "bad" : "";
  el.textContent = Live.error ? `실시간 연결 문제${age != null ? ` · ${age}초 전 위치` : ""}` : age == null ? "불러오는 중" : `${age}초 전 위치`;
}
// 구미시 시스템에 지금 버스 위치가 뜨는지 알려주는 안내창
function liveState() {
  const age = Live.at ? Math.round((Date.now() - Live.at) / 1000) : null;
  if (navigator.onLine === false) return ["bad", "인터넷 연결이 끊겼어요", "연결되면 다시 받아올게요"];
  if (!liveOk()) return !Live.at && !Live.error
    ? ["wait", "구미시 실시간 위치 연결 중", ""]
    : ["bad", "구미시 시스템에서 버스 위치가 안 오고 있어요", "지도에 버스를 표시할 수 없어요. 시간표를 확인하세요"];
  if (Live.error || age > 30) return ["warn", "구미시 위치 갱신이 늦어지고 있어요", `${age}초 전 위치를 보여드려요`];
  if (!Live.buses.size) return ["warn", "구미시에 지금 위치가 뜨는 버스가 없어요", "운행 시간이 아닐 수 있어요"];
  if (S.mode !== "bus" || !S.rid) return ["ok", "구미시 버스 위치 연동 중", `전체 ${Live.buses.size}대 · ${age}초 전`];
  const r = route(), list = busesOn(r), name = short(r.no);
  if (!list.length) return ["zero", `${name} 0대 운행 중`, ""]; // 연동은 정상이고 이 방면에 뜬 버스만 없다
  const fresh = Math.round((Date.now() - Math.max(...list.map((b) => b.seen))) / 1000);
  if (fresh > 30) return ["warn", `${name} 위치가 갱신되지 않고 있어요`, `마지막 위치 ${fresh}초 전`];
  return ["ok", "구미시 버스 위치 연동 중", `${name} ${list.length}대 표시 · ${fresh}초 전`];
}
let liveShown = "";
function renderLive() {
  const [kind, title, sub] = liveState(), key = `${kind}|${title}|${sub}`;
  if (key === liveShown) return;
  liveShown = key;
  const el = $("live");
  el.className = kind;
  // 화면 낭독기가 초마다 읽지 않도록 상태가 바뀔 때만 알린다
  if (el.dataset.title !== title) { el.dataset.title = title; $("liveSay").textContent = title; }
  el.replaceChildren(h("i"), h("span", "", h("b", "", title), sub ? h("small", "", sub) : null));
}
function renderStops() {
  const r = route(), buses = busesOn(r).filter((b) => b.m != null);
  $("lineName").textContent = `${r.no} · ${ends(r).join(" → ")}`;
  $("running").textContent = liveOk() ? `${busesOn(r).length}대 운행 중` : "";
  $("stops").replaceChildren(...r.s.map((n, k) => {
    const here = buses.filter((b) => Math.min(b.k, r.s.length - 1) === k);
    const b = btn("stop", () => { choose({ stop: n }); $("panel").scrollTo({ top: 0, behavior: "smooth" }); }, h("i", "dot"), h("span", "nm", stopName(n)),
      here.length ? h("span", "badge", here.length > 1 ? `${here.length}대 오는 중` : "오는 중") : null);
    b.setAttribute("aria-pressed", n === S.stop);
    return h("li", here.length ? "on" : "", b);
  }));
}
function renderTimes() {
  const r = route(), now = kst(), list = timesOf(r), nx = list.find((t) => toMin(t) >= now.min);
  $("times").replaceChildren(...list.map((t) => h("span", t === nx ? "nx" : toMin(t) < now.min ? "past" : "", t)));
  $("ttNote").textContent = list.length
    ? `${stopName(r.s[0])} 출발 시각이에요. ${now.weekend ? "토·일" : "평일"} 기준이고 공휴일은 다를 수 있어요. ${Net.date} 자료`
    : "구미시 자료에 등록된 시간표가 없어요.";
}

// ── 길찾기 화면 ──
function setMode(m) {
  S.mode = m;
  $("mBus").setAttribute("aria-pressed", m === "bus");
  $("mPlan").setAttribute("aria-pressed", m === "plan");
  $("busTop").hidden = $("busView").hidden = m !== "bus";
  $("planTop").hidden = $("planView").hidden = m !== "plan";
  closeFound();
  if (m === "plan") { fillEnds(); runPlan(); } else if (S.rid) { drawRoute(true); paint(); }
}
const fillEnds = () => { $("from").value = S.from?.name || ""; $("to").value = S.to?.name || ""; };
function runPlan() {
  if (!S.from || !S.to) {
    S.plans = null;
    $("plans").replaceChildren(h("p", "empty", "출발과 도착을 골라 주세요."), h("p", "next", S.map ? "정류장이나 장소 이름으로 찾을 수 있어요." : "정류장 이름으로 찾을 수 있어요. 카카오맵이 연결되면 장소 이름으로도 찾아요."));
    S.map?.lines([]); clearStops(); drawEnds(); drawBuses();
    return;
  }
  S.plans = findPlans(S.from.pos, S.to.pos);
  S.pick = 0;
  renderPlans(); drawPlan(true); drawBuses();
}
const mins = (m) => Math.max(1, Math.round(m));
function renderPlans() {
  if (!S.plans.length) {
    $("plans").replaceChildren(h("p", "empty", "지금 갈 수 있는 버스 경로를 찾지 못했어요."), h("p", "next", "걸어서 약 10분 안의 정류장과 환승 1번까지만 찾아요. 막차가 끝났을 수도 있어요."));
    return;
  }
  $("plans").replaceChildren(...S.plans.map((p, i) => {
    const flow = [], legs = [];
    if (p.walkOnly) flow.push(`걷기 ${mins(walkMin(p.walkOnly))}분`);
    p.legs.forEach((l, j) => {
      const w = walkMin(j ? p.wt : p.w0);
      if (w >= 1) { flow.push(`걷기 ${mins(w)}분`); legs.push(h("li", "", `${stopName(l.r.s[l.a])}까지 걷기 ${mins(w)}분`)); }
      flow.push(h("span", "badge", short(l.r.no)));
      legs.push(h("li", "", h("b", "", `${clock(l.on)} ${stopName(l.r.s[l.a])}`), ` 에서 ${l.r.no} 타기 (${ends(l.r)[1]} 방면) `, l.live ? h("span", "live", "실시간") : "시간표 기준"),
        h("li", "", h("b", "", `${clock(l.off)} ${stopName(l.r.s[l.b])}`), ` 에서 내리기 · ${l.b - l.a}정류장`));
    });
    if (p.legs.length && walkMin(p.w1) >= 1) { flow.push(`걷기 ${mins(walkMin(p.w1))}분`); legs.push(h("li", "", `${S.to.name}까지 걷기 ${mins(walkMin(p.w1))}분`)); }
    const b = btn("plan", () => { S.pick = i; renderPlans(); drawPlan(true); drawBuses(); },
      h("span", "top", h("b", "", `${mins(p.end - p.start)}분`), h("span", "", `${clock(p.end)} 도착`)),
      h("span", "flow", ...flow.flatMap((x, n) => (n ? ["›", x] : [x]))));
    b.setAttribute("aria-pressed", i === S.pick);
    return i === S.pick && legs.length ? h("div", "", b, h("ul", "legs", ...legs)) : b;
  }), h("p", "next", "소요 시간은 버스 위치, 시간표, 평균 속도로 계산한 예상값이에요."));
}

// ── 검색 ──
let target = null, searchSeq = 0;
function closeFound() { target = null; searchSeq++; $("found").hidden = true; $(S.mode === "bus" ? "busView" : "planView").hidden = false; }
const norm = (s) => s.replace(/\s/g, "").toLowerCase();
function nextOf(n) { const x = Net.byStop.get(n)?.find(([r, k]) => k < r.s.length - 1); return x ? `${stopName(x[0].s[x[1] + 1])} 방향` : "종점"; }
function setEnd(which, v) {
  S[which] = v; $(which).value = v.name; $(which).blur(); closeFound(); runPlan();
}
function myPlace(cb) {
  if (!navigator.geolocation) return notice("이 브라우저에서는 위치를 쓸 수 없어요.");
  navigator.geolocation.getCurrentPosition(({ coords: c }) => { notice(""); cb([c.latitude, c.longitude]); }, () => notice("위치 권한을 허용하면 내 위치를 쓸 수 있어요."), { timeout: 10000, enableHighAccuracy: true });
}
async function search(which) {
  target = which;
  const q = norm($(which).value), my = ++searchSeq;
  if (!q && which === "q") return closeFound();
  const kids = [];
  const head = (t) => kids.push(h("h2", "", t));
  if (which !== "q") kids.push(btn("row", () => myPlace((pos) => setEnd(which, { name: "내 위치", pos })), h("b", "", "내 위치")));
  if (q) {
    if (which === "q") {
      const nos = [...new Set(Net.routes.map((r) => r.no))].filter((n) => norm(n).includes(q))
        .sort((a, b) => (norm(b).startsWith(q) - norm(a).startsWith(q)) || a.length - b.length || a.localeCompare(b, "ko", { numeric: true })).slice(0, 15);
      if (nos.length) head("노선");
      nos.forEach((n) => { const f = family(n); kids.push(btn("row", () => { $("q").value = ""; closeFound(); pickNo(n); }, h("span", "badge", n), h("span", "what", h("small", "", f[0].via.replaceAll("_", " · ") || ends(f[0]).join(" → "))))); });
    }
    const st = [...Net.byStop.keys()].filter((n) => stopPos(n) && (norm(stopName(n)).includes(q) || String(n) === q))
      .sort((a, b) => (norm(stopName(b)).startsWith(q) - norm(stopName(a)).startsWith(q)) || stopName(a).length - stopName(b).length || Net.byStop.get(b).length - Net.byStop.get(a).length).slice(0, 20);
    if (st.length) head("정류장");
    st.forEach((n) => kids.push(btn("row", () => { if (which === "q") { $("q").value = ""; pickStop(n); } else setEnd(which, { name: stopName(n), pos: stopPos(n) }); },
      h("span", "what", h("b", "", stopName(n)), h("small", "", `${n} · ${nextOf(n)}`)))));
  }
  const show = () => {
    if (my !== searchSeq) return;
    $("busView").hidden = $("planView").hidden = true;
    $("found").hidden = false;
    $("found").replaceChildren(...(kids.length ? kids : [h("p", "empty", "찾는 노선이나 정류장이 없어요.")]));
  };
  show();
  if (q && which !== "q" && S.map) {
    const places = await S.map.search($(which).value.trim());
    if (places.length) { head("장소"); places.forEach((p) => kids.push(btn("row", () => setEnd(which, p), h("span", "what", h("b", "", p.name), h("small", "", p.sub))))); show(); }
  }
}
let typing;
for (const id of ["q", "from", "to"]) {
  $(id).oninput = () => { clearTimeout(typing); typing = setTimeout(() => search(id), 200); };
  $(id).onfocus = () => { if (id !== "q") { $(id).select(); if (!$(id).value) search(id); } };
}

// ── 지도 ──
const stopPins = new Map(), busPins = new Map();
let endPins = [];
function clearStops() { stopPins.forEach((p) => p.pin.remove()); stopPins.clear(); }
function addStop(n) {
  if (stopPins.has(n) || !stopPos(n)) return;
  const el = btn("mk", () => (S.mode === "bus" ? choose({ stop: n }) : pickStop(n)), h("i"), h("span", "", stopName(n)));
  el.setAttribute("aria-label", stopName(n));
  stopPins.set(n, { el, pin: S.map.pin(stopPos(n), el, 1) });
}
function drawRoute(fit) {
  if (!S.map || S.mode !== "bus") return;
  endPins.forEach((p) => p.remove()); endPins = [];
  const r = route();
  clearStops();
  S.map.lines([{ pts: r.pts, color: isExpress(r) ? RED : LINE }]);
  r.s.forEach(addStop);
  if (fit) S.map.fit(r.pts);
}
function drawEnds() {
  endPins.forEach((p) => p.remove()); endPins = [];
  for (const [k, t] of [["from", "출발"], ["to", "도착"]]) if (S[k] && S.map) endPins.push(S.map.pin(S[k].pos, h("div", "endmk", t), 4));
}
function drawPlan(fit) {
  if (!S.map) return;
  clearStops(); drawEnds();
  const p = S.plans?.[S.pick];
  if (!p) { S.map.lines([]); return S.map.fit([S.from.pos, S.to.pos]); }
  const lines = [], walk = (a, b) => lines.push({ pts: [a, b], color: "#45506a", dash: true });
  let at = S.from.pos;
  p.legs.forEach((l, i) => {
    walk(at, stopPos(l.r.s[l.a]));
    lines.push({ pts: slice(l.r, l.r.d[l.a], l.r.d[l.b]), color: isExpress(l.r) ? RED : i ? NAVY : LINE });
    for (const k of [l.a, l.b]) addStop(l.r.s[k]);
    at = stopPos(l.r.s[l.b]);
  });
  walk(at, S.to.pos);
  S.map.lines(lines);
  stopPins.forEach((x) => x.el.classList.add("sel"));
  if (fit) S.map.fit(lines.flatMap((l) => l.pts));
}
function drawBuses() {
  if (!S.map) return;
  const on = S.mode === "bus" ? [route()] : (S.plans?.[S.pick]?.legs || []).map((l) => l.r);
  const list = liveOk() ? [...Live.buses.values()].filter((b) => S.all || on.includes(b.r)) : [];
  const seen = new Set(), now = performance.now();
  for (const b of list) {
    const id = `${b.id}|${b.r.id}`, main = on.includes(b.r);
    seen.add(id);
    let p = busPins.get(id);
    if (!p) {
      const el = h("div", "busmk");
      el.onclick = () => { if (S.mode !== "bus") setMode("bus"); choose({ rid: b.r.id, fit: false }); };
      el.setAttribute("aria-label", `${b.r.no} 버스`);
      p = { el, r: b.r, m: b.m, pos: b.m != null ? pointAt(b.r, b.m) : b.p, deg: null, look: "", anim: null, goal: "", moved: now };
      p.pin = S.map.pin(p.pos, el, main ? 3 : 2);
      busPins.set(id, p);
    }
    aim(p, b, now);
    p.main = main;
    paintBus(p);
    p.pin.z(main ? 3 : 2);
  }
  busPins.forEach((p, id) => { if (!seen.has(id)) { p.pin.remove(); busPins.delete(id); } });
  glide();
}
// 새 위치를 받으면, 직전 위치가 바뀐 간격(5~20초)에 걸쳐 노선을 따라 옮긴다
function aim(p, b, now) {
  const goal = b.m != null ? String(Math.round(b.m)) : b.p.join();
  if (p.deg == null) p.deg = b.m != null ? courseAt(b.r, b.m) : b.heading;
  if (goal === p.goal) return;
  const first = !p.goal;
  p.goal = goal;
  if (first) return;
  const dur = Math.max(5000, Math.min(20000, now - p.moved));
  p.moved = now;
  const onLine = b.m != null && p.m != null;
  if (onLine && b.m < p.m && p.m - b.m < 60) return; // GPS가 조금 뒤로 튄 것은 무시
  const to = onLine ? pointAt(b.r, b.m) : b.p;
  if (meters(p.pos, to) > 1500) { p.m = b.m; p.pos = to; p.anim = null; p.pin.move(to); p.deg = b.m != null ? courseAt(b.r, b.m) : b.heading; return; }
  p.anim = { start: now, dur, m0: onLine ? p.m : null, m1: b.m, a: p.pos, b: to };
  if (!onLine) { p.m = b.m; if (meters(p.pos, to) > 8) p.deg = bearing(p.pos, to); }
}
const courseAt = (r, m) => bearing(pointAt(r, Math.max(0, m - 15)), pointAt(r, m + 35));
let gliding = 0, lastFrame = 0;
function glide() {
  if (gliding) return;
  const step = (now) => {
    gliding = 0;
    let busy = false;
    const draw = now - lastFrame >= 50;
    if (draw) lastFrame = now;
    busPins.forEach((p) => {
      const a = p.anim;
      if (!a) return;
      busy = true;
      if (!draw) return;
      const t = Math.max(0, Math.min(1, (now - a.start) / a.dur));
      if (a.m0 != null) { p.m = a.m0 + (a.m1 - a.m0) * t; p.pos = pointAt(p.r, p.m); p.deg = courseAt(p.r, p.m); paintBus(p); }
      else p.pos = [a.a[0] + (a.b[0] - a.a[0]) * t, a.a[1] + (a.b[1] - a.a[1]) * t];
      p.pin.move(p.pos);
      if (t === 1) p.anim = null;
    });
    if (busy) gliding = requestAnimationFrame(step);
  };
  gliding = requestAnimationFrame(step);
}
// 방향이나 색이 달라졌을 때만 다시 그린다
function paintBus(p) {
  const deg = (Math.round(p.deg / 6) * 6 + 360) % 360, look = `${deg}|${p.main}`;
  if (look === p.look) return;
  p.look = look;
  p.el.classList.toggle("dim", !p.main);
  p.el.classList.toggle("express", isExpress(p.r));
  p.el.innerHTML = busSvg(deg, isExpress(p.r) ? BUS_RED : p.main ? BUS_BLUE : BUS_GRAY);
  p.el.append(h("span", "", short(p.r.no)));
}
function markStop() { if (S.mode === "bus") stopPins.forEach((p, n) => { p.el.classList.toggle("sel", n === S.stop); p.pin.z(n === S.stop ? 2 : 1); }); }

function paint() {
  renderStatus();
  renderLive();
  if (S.mode === "bus" && S.rid) { renderArrivals(); renderStops(); markStop(); }
  drawBuses();
}

// ── 버튼 ──
$("mBus").onclick = () => setMode("bus");
$("mPlan").onclick = () => setMode("plan");
$("swap").onclick = () => { [S.from, S.to] = [S.to, S.from]; closeFound(); fillEnds(); runPlan(); };
$("all").onclick = () => { S.all = !S.all; $("all").setAttribute("aria-pressed", S.all); drawBuses(); };
$("near").onclick = () => myPlace((pos) => { const n = stopsNear(pos, 3000)[0]; n ? pickStop(n[0]) : notice("가까운 곳에 구미 버스 정류장이 없어요."); });
$("goHere").onclick = () => {
  S.to = { name: stopName(S.stop), pos: stopPos(S.stop) };
  setMode("plan");
  if (!S.from) myPlace((pos) => { S.from = { name: "내 위치", pos }; fillEnds(); runPlan(); });
};
document.addEventListener("visibilitychange", () => { if (!document.hidden) pollLive(); });
addEventListener("resize", () => S.map?.resize());
setInterval(renderLive, 1000);
addEventListener("offline", renderLive);
let lastMin = -1;
setInterval(() => {
  if (!S.rid) return;
  renderStatus();
  const m = Math.floor(kst().min);
  if (m !== lastMin) { lastMin = m; renderTimes(); }
  if (S.mode === "bus" && !document.hidden) { pollTago(S.stop); if ($("found").hidden) renderArrivals(); }
}, 5000);

function keyForm(name, store) {
  const has = !!store.get();
  $(`${name}State`).textContent = has ? "· 저장됨" : "";
  $(`${name}Clear`).hidden = !has;
  const set = (v) => (store.set(v) ? location.reload() : notice("이 브라우저에서는 키를 저장할 수 없어요."));
  $(`${name}Form`).onsubmit = (e) => { e.preventDefault(); const v = $(`${name}Input`).value.trim(); if (v) set(v); };
  $(`${name}Clear`).onclick = () => set("");
}

(async () => {
  keyForm("kakao", KakaoKey); keyForm("tago", TagoKey);
  $("mBus").setAttribute("aria-pressed", true); $("mPlan").setAttribute("aria-pressed", false);
  try { await loadNet(); } catch { return notice("노선 자료를 불러오지 못했어요. 새로고침해 주세요."); }
  const first = Net.byId.get(saved.rid) || Net.byId.get("급행110") || Net.routes[0];
  S.picked = !!(saved.picked && Net.stops[saved.stop]);
  S.stop = S.picked ? saved.stop : null;
  Live.onchange = paint;
  choose({ rid: first.id });
  pollLive();
  try {
    S.map = await createMap($("map"), KakaoKey.get() || KAKAO_JS_KEY);
    if (!S.map) { $("keys").open = !KakaoKey.get(); $("all").hidden = true; return; }
    if (S.mode === "bus") drawRoute(true); else runPlan();
    paint();
  } catch { $("map").textContent = "지도를 불러오지 못했어요."; }
})();
