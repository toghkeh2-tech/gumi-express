// 입체 버스 아이콘. 바닥 모양을 진행 방향으로 돌린 뒤 위로 세워서 그린다.
const BUS_RED = { roof: "#ef4a52", side: "#c8232c", dark: "#8e141c", line: "#6d0d14" };
const BUS_GRAY = { roof: "#8290ab", side: "#5a6784", dark: "#3b465f", line: "#2b3347" };

function busSvg(deg, c) {
  const rad = (deg * Math.PI) / 180, sin = Math.sin(rad), cos = Math.cos(rad), TILT = 0.74, H = 13;
  // x는 오른쪽, f는 앞쪽. 화면은 북쪽이 위이고 살짝 비스듬히 내려다본다.
  const at = (x, f, z = 0) => [32 + x * cos + f * sin, 38 + (x * sin - f * cos) * TILT - z];
  const poly = (pts, fill, more = "") => `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join()).join(" ")}" fill="${fill}" ${more}/>`;
  const foot = [[-6, 21], [6, 21], [10, 17], [10, -19], [8, -21], [-8, -21], [-10, -19], [-10, 17]];
  const flat = (list, z) => list.map(([x, f]) => at(x, f, z));
  let out = poly(flat(foot, 0).map(([x, y]) => [x + 3, y + 3]), "#000", `opacity=".28"`);

  // 보이는 옆면만, 먼 것부터
  const faces = foot.map((a, i) => {
    const b = foot[(i + 1) % foot.length];
    let nx = b[1] - a[1], nf = a[0] - b[0];
    if (nx * (a[0] + b[0]) + nf * (a[1] + b[1]) < 0) { nx = -nx; nf = -nf; }
    const len = Math.hypot(nx, nf), sx = (nx * cos + nf * sin) / len, sy = (nx * sin - nf * cos) / len;
    return { a, b, sx, sy, y: (at(...a)[1] + at(...b)[1]) / 2, front: nf / len > 0.9, back: nf / len < -0.9, long: Math.abs(nx) / len > 0.9 };
  }).filter((f) => f.sy > 0.02).sort((p, q) => p.y - q.y);
  for (const f of faces) {
    const along = (t, z) => at(f.a[0] + (f.b[0] - f.a[0]) * t, f.a[1] + (f.b[1] - f.a[1]) * t, z);
    const quad = (t0, t1, z0, z1, fill) => poly([along(t0, z0), along(t1, z0), along(t1, z1), along(t0, z1)], fill);
    out += poly([along(0, 0), along(1, 0), along(1, H), along(0, H)], f.sx < -0.3 ? c.side : c.dark, `stroke="${c.line}" stroke-width=".8" stroke-linejoin="round"`);
    if (f.long) {
      for (let k = 0; k < 5; k++) out += quad(0.05 + k * 0.19, 0.19 + k * 0.19, 6, 11, "#cfeaff");
      for (const t of [0.2, 0.8]) { const [x, y] = along(t, 1); out += `<ellipse cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" rx="3.2" ry="3" fill="#1b1d22"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.1" fill="#aab"/>`; }
    } else if (f.front) out += quad(0.06, 0.94, 5, 11.5, "#e6f6ff") + quad(0.08, 0.28, 1.5, 3.5, "#ffe45c") + quad(0.72, 0.92, 1.5, 3.5, "#ffe45c");
    else if (f.back) out += quad(0.12, 0.88, 7, 11, "#9fc3dd") + quad(0.08, 0.26, 1.5, 3.5, "#ff9d2e") + quad(0.74, 0.92, 1.5, 3.5, "#ff9d2e");
  }

  out += poly(flat(foot, H), c.roof, `stroke="#fff" stroke-width="1.5" stroke-linejoin="round"`);
  out += poly(flat([[-6, 19], [6, 19], [8, 15], [-8, 15]], H), "#1f3b57"); // 앞유리
  out += poly(flat([[0, 14], [5, 8], [-5, 8]], H), "#fff"); // 진행 방향 표시
  out += poly(flat([[-5, -11], [5, -11], [5, -18], [-5, -18]], H + 1.5), "#e9ecf2"); // 냉방기
  return `<svg viewBox="0 0 64 64" width="64" height="64" aria-hidden="true">${out}</svg>`;
}
