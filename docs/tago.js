// GitHub Pages용: 브라우저가 국토교통부 TAGO API를 직접 부른다.
// 인증키는 사용자가 입력하며 이 기기의 localStorage에만 저장한다. 저장소에는 넣지 않는다.
const Tago = (() => {
const BASE = "https://apis.data.go.kr/1613000";
const CITY = "37050"; // 구미시
const ROUTE_IDS = ["급행110", "급행120", "급행1-110", "급행1-120", "급행1-210", "급행1-220", "급행210", "급행220"];

const KEY_STORE = "gumi-express-key";
const getKey = () => { try { return localStorage.getItem(KEY_STORE) || ""; } catch { return ""; } };
const setKey = (v) => { try { v ? localStorage.setItem(KEY_STORE, v) : localStorage.removeItem(KEY_STORE); localStorage.removeItem("gumi-express-routes"); return true; } catch { return false; } };

async function tago(path, params) {
  const key = getKey();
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
  const denied = data?.OpenAPI_ServiceResponse?.cmmMsgHeader;
  if (denied) throw new Error(denied.returnAuthMsg || denied.errMsg);
  const head = data?.response?.header;
  if (!head || String(head.resultCode) !== "00") throw new Error(head?.resultMsg || `HTTP ${res.status}`);
  const item = data.response.body?.items?.item; // 0건이면 items가 "", 1건이면 객체, 여러 건이면 배열
  return item == null ? [] : Array.isArray(item) ? item : [item];
}

async function routes() {
  try {
    const c = JSON.parse(localStorage.getItem("gumi-express-routes"));
    if (c && Date.now() - c.at < 6 * 3600e3) return { routes: c.routes };
  } catch {}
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
  if (!n && failed) throw failed.reason;
  if (n === ROUTE_IDS.length) try { localStorage.setItem("gumi-express-routes", JSON.stringify({ at: Date.now(), routes: found })); } catch {}
  return { routes: found };
}

async function live(ids, node) {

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
  return { at: Date.now(), buses, arrivals, errors };
}

return { getKey, setKey, routes, live };
})();
