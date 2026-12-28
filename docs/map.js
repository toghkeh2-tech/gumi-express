// 카카오맵 연결. 정류장·버스 표시와 경로 선, 장소 검색을 맡는다.
const GUMI = [36.1285, 128.3305];

function loadScript(src) {
  return new Promise((ok, no) => {
    const s = document.createElement("script");
    s.src = src;
    s.onload = ok;
    s.onerror = () => no(new Error("load"));
    document.head.append(s);
  });
}

async function kakaoMap(el, key) {
  await loadScript(`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false&libraries=services`);
  await new Promise((ok, no) => {
    kakao.maps.load(ok);
    setTimeout(() => no(new Error("timeout")), 8000);
  });
  const K = kakao.maps;
  const ll = (p) => new K.LatLng(p[0], p[1]);
  const map = new K.Map(el, { center: ll(GUMI), level: 7 });
  let drawn = [];
  return {
    kind: "kakao",
    lines(list) {
      drawn.forEach((l) => l.setMap(null));
      drawn = list.map((l) => new K.Polyline({ map, path: l.pts.map(ll), strokeWeight: l.dash ? 4 : 5, strokeColor: l.color, strokeOpacity: 0.75, strokeStyle: l.dash ? "shortdash" : "solid" }));
    },
    search: (q) => new Promise((ok) => {
      if (!K.services) return ok([]);
      new K.services.Places().keywordSearch(q, (d, st) => ok(st === K.services.Status.OK ? d.slice(0, 6).map((x) => ({ name: x.place_name, sub: x.road_address_name || x.address_name, pos: [+x.y, +x.x] })) : []), { location: ll(GUMI), radius: 20000 });
    }),
    pin(pt, node, z) {
      const o = new K.CustomOverlay({ map, position: ll(pt), content: node, xAnchor: 0.5, yAnchor: 0.5, zIndex: z, clickable: true });
      return { move: (p) => o.setPosition(ll(p)), z: (n) => o.setZIndex(n), remove: () => o.setMap(null) };
    },
    fit(pts) {
      if (!pts.length) return;
      const b = new K.LatLngBounds();
      pts.forEach((p) => b.extend(ll(p)));
      map.setBounds(b, 36, 36, 36, 36);
    },
    pan: (p) => map.panTo(ll(p)),
    resize: () => map.relayout(),
  };
}

async function createMap(el, key) {
  try {
    if (!key) throw new Error("카카오맵 키를 넣으면 지도가 나와요.");
    return await kakaoMap(el, key).catch(() => {
      throw new Error("카카오맵이 연결을 거부했어요. 키가 JavaScript 키인지, 카카오에 이 주소가 등록돼 있는지, 카카오맵 사용 설정이 켜져 있는지 확인해 주세요.");
    });
  } catch (e) {
    const p = document.createElement("p");
    p.className = "nomap";
    p.textContent = e.message;
    el.replaceChildren(p);
    return null;
  }
}
