// 카카오맵 키가 있으면 카카오맵, 없거나 실패하면 OpenStreetMap으로 그린다. 둘 다 같은 함수를 제공한다.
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
  await loadScript(`https://dapi.kakao.com/v2/maps/sdk.js?appkey=${encodeURIComponent(key)}&autoload=false`);
  await new Promise((ok, no) => {
    kakao.maps.load(ok);
    setTimeout(() => no(new Error("timeout")), 8000);
  });
  const K = kakao.maps;
  const ll = (p) => new K.LatLng(p[0], p[1]);
  const map = new K.Map(el, { center: ll(GUMI), level: 7 });
  let line;
  return {
    kind: "kakao",
    line(pts) {
      line?.setMap(null);
      line = pts.length ? new K.Polyline({ map, path: pts.map(ll), strokeWeight: 4, strokeColor: "#c8232c", strokeOpacity: 0.55, strokeStyle: "shortdash" }) : null;
    },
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

async function osmMap(el) {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "vendor/leaflet.css";
  document.head.append(css);
  await loadScript("vendor/leaflet.js");
  const map = L.map(el, { zoomControl: false }).setView(GUMI, 12);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(map);
  let line;
  return {
    kind: "osm",
    line(pts) {
      line?.remove();
      line = pts.length ? L.polyline(pts, { color: "#c8232c", weight: 4, opacity: 0.55, dashArray: "6 7" }).addTo(map) : null;
    },
    pin(pt, node, z) {
      const icon = L.divIcon({ html: node, className: "pin", iconSize: [0, 0] });
      const m = L.marker(pt, { icon, zIndexOffset: z * 1000, keyboard: false }).addTo(map);
      return { move: (p) => m.setLatLng(p), z: (n) => m.setZIndexOffset(n * 1000), remove: () => m.remove() };
    },
    fit: (pts) => pts.length && map.fitBounds(pts, { padding: [32, 32] }),
    pan: (p) => map.panTo(p),
    resize: () => map.invalidateSize(),
  };
}

async function createMap(el, key) {
  if (key) {
    try {
      return await kakaoMap(el, key);
    } catch {
      el.replaceChildren();
      const m = await osmMap(el);
      m.warning = "카카오맵을 불러오지 못해 기본 지도로 표시했어요. JavaScript 키와 등록한 도메인을 확인해 주세요.";
      return m;
    }
  }
  return osmMap(el);
}
