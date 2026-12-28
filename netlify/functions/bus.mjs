// 국토교통부 TAGO 버스 API 중계. 인증키는 서버(환경변수)에만 두고 브라우저로 보내지 않는다.
const BASE = "https://apis.data.go.kr/1613000";
const CITY = "37050"; // 구미시
const ROUTE_IDS = ["급행110", "급행120", "급행1-110", "급행1-120", "급행1-210", "급행1-220", "급행210", "급행220"];

const env = (k) => (globalThis.Netlify?.env.get(k) ?? process.env[k] ?? "").trim();

function json(body, { status = 200, cache = 0 } = {}) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  if (cache) {
    headers["netlify-cdn-cache-control"] = `public, s-maxage=${cache}`;
    headers["netlify-vary"] = "query";
  }
  return new Response(JSON.stringify(body), { status, headers });
}

async function tago(path, params) {
  const key = env("TAGO_KEY");
  // 포털이 주는 Encoding 키와 Decoding 키를 모두 받는다.
  const k = key.includes("%") ? key : encodeURIComponent(key);
  const q = new URLSearchParams({ _type: "json", cityCode: CITY, pageNo: "1", numOfRows: "300", ...params });
  const res = await fetch(`${BASE}/${path}?serviceKey=${k}&${q}`, { signal: AbortSignal.timeout(9000) });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    const reason = (text.match(/<returnAuthMsg>([^<]+)</) || text.match(/<(?:errMsg|resultMsg)>([^<]+)</))?.[1] || text.replace(/<[^>]+>/g, " ").trim().slice(0, 80);
    throw new Error(`HTTP ${res.status} ${reason}`);
  }
  const head = data?.response?.header;
  if (!head || String(head.resultCode) !== "00") throw new Error(head?.resultMsg || `HTTP ${res.status}`);
  const item = data.response.body?.items?.item; // 0건이면 items가 "", 1건이면 객체, 여러 건이면 배열
  return item == null ? [] : Array.isArray(item) ? item : [item];
}

async function routes() {
  const results = await Promise.allSettled(
    ROUTE_IDS.map((id) => tago("BusRouteInfoInqireService/getRouteAcctoThrghSttnList", { routeId: `GMB${id}` }))
  );
  const found = {};
  results.forEach((r, i) => {
    if (r.status !== "fulfilled" || !r.value.length) return;
    found[ROUTE_IDS[i]] = r.value
      .map((s) => ({ node: String(s.nodeid), no: String(s.nodeno ?? ""), name: s.nodenm, lat: +s.gpslati, lng: +s.gpslong, ord: +s.nodeord }))
      .sort((a, b) => a.ord - b.ord);
  });
  const failed = results.find((r) => r.status === "rejected");
  const n = Object.keys(found).length;
  if (!n && failed) return json({ error: String(failed.reason.message) }, { status: 502 });
  return json({ routes: found }, { cache: n === ROUTE_IDS.length ? 21600 : 120 });
}

async function live(url) {
  const ids = (url.searchParams.get("routes") || "").split(",").filter(Boolean);
  const node = url.searchParams.get("node") || "";
  if (!ids.length || ids.length > 3 || !ids.every((i) => ROUTE_IDS.includes(i)) || (node && !/^GMB[\w-]{1,24}$/.test(node)))
    return json({ error: "잘못된 요청" }, { status: 400 });

  const [arr, ...pos] = await Promise.allSettled([
    node ? tago("ArvlInfoInqireService/getSttnAcctoArvlPrearngeInfoList", { nodeId: node }) : Promise.resolve([]),
    ...ids.map((i) => tago("BusLcInfoInqireService/getRouteAcctoBusLcList", { routeId: `GMB${i}` })),
  ]);
  const buses = pos.flatMap((p, i) =>
    p.status === "fulfilled"
      ? p.value.map((b) => ({ route: ids[i], car: String(b.vehicleno ?? ""), lat: +b.gpslati, lng: +b.gpslong, ord: +b.nodeord, at: b.nodenm }))
      : []
  );
  const arrivals =
    arr.status === "fulfilled"
      ? arr.value
          .map((a) => ({ route: String(a.routeid).replace(/^GMB/, ""), sec: +a.arrtime, left: +a.arrprevstationcnt }))
          .filter((a) => ids.includes(a.route))
          .sort((a, b) => a.sec - b.sec)
      : [];
  const errors = {
    arrivals: arr.status === "rejected" ? String(arr.reason.message) : null,
    buses: pos.find((p) => p.status === "rejected")?.reason.message ?? null,
  };
  const bad = errors.arrivals || errors.buses;
  return json({ at: Date.now(), buses, arrivals, errors }, { cache: bad ? 0 : 10 });
}

export default async (req) => {
  const url = new URL(req.url);
  const action = url.pathname.split("/").pop();
  if (action === "config") return json({ live: !!env("TAGO_KEY"), kakaoKey: env("KAKAO_JS_KEY") });
  if (!env("TAGO_KEY")) return json({ error: "TAGO_KEY 미설정" }, { status: 503 });
  try {
    if (action === "routes") return await routes();
    if (action === "live") return await live(url);
  } catch (e) {
    return json({ error: String(e.message || e) }, { status: 502 });
  }
  return json({ error: "없는 주소" }, { status: 404 });
};

export const config = { path: ["/api/config", "/api/routes", "/api/live"], method: "GET" };
