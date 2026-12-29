// 작고 길쭉한 입체 버스 아이콘. 지붕을 진행 방향으로 돌리고, 오른쪽 아래로 옆면이 보이게 두께를 준다.
const BUS_BLUE = { roof: "#4ea3ea", side: "#2f7fc9", line: "#1d5c96" };
const BUS_RED = { roof: "#ee4750", side: "#c8232c", line: "#7d1118" }; // 급행
const BUS_GRAY = { roof: "#97a3b8", side: "#6b778f", line: "#47516a" };

function busSvg(deg, c) {
  const rad = (deg * Math.PI) / 180, sin = Math.sin(rad), cos = Math.cos(rad);
  const DX = 4, DY = 3; // 지붕에서 바닥까지 화면상 이동량
  // x는 오른쪽, f는 앞쪽. z=1은 지붕, z=0은 바닥. 화면은 북쪽이 위.
  const at = (x, f, z = 1) => [20 + x * cos + f * sin - DX * (z - 0.5), 20 + x * sin - f * cos - DY * (z - 0.5)];
  const poly = (pts, fill, more = "") => `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join()).join(" ")}" fill="${fill}" ${more}/>`;
  const foot = [[-4.5, 15], [4.5, 15], [6.5, 13], [6.5, -13], [4.5, -15], [-4.5, -15], [-6.5, -13], [-6.5, 13]];
  const flat = (list, z) => list.map(([x, f]) => at(x, f, z));
  const edge = `stroke="${c.line}" stroke-width=".8" stroke-linejoin="round"`;
  let out = `<circle cx="20" cy="20" r="15" fill="transparent"/>`; // 누르는 영역
  out += poly(flat(foot, 0).map(([x, y]) => [x + 1.5, y + 2]), "#000", `opacity=".25"`);

  // 오른쪽 아래를 향한 옆면만 보인다
  foot.forEach((a, i) => {
    const b = foot[(i + 1) % foot.length];
    let nx = b[1] - a[1], nf = a[0] - b[0];
    if (nx * (a[0] + b[0]) + nf * (a[1] + b[1]) < 0) { nx = -nx; nf = -nf; }
    const len = Math.hypot(nx, nf), sx = (nx * cos + nf * sin) / len, sy = (nx * sin - nf * cos) / len;
    if (sx * DX + sy * DY <= 0) return;
    const along = (t, z) => at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z);
    const quad = (t0, t1, z0, z1, fill) => poly([along(t0, z0), along(t1, z0), along(t1, z1), along(t0, z1)], fill);
    out += poly([along(0, 0), along(1, 0), along(1, 1), along(0, 1)], c.side, edge);
    if (Math.abs(nx) / len > 0.9) { // 긴 옆면: 창문과 바퀴
      for (let k = 0; k < 4; k++) out += quad(0.06 + k * 0.235, 0.24 + k * 0.235, 0.4, 0.88, "#1c2733");
      for (const t of [0.18, 0.82]) { const [x, y] = along(t, 0.05); out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="1.9" fill="#1b1d22"/>`; }
    } else if (Math.abs(nf) / len > 0.9) out += quad(0.05, 0.95, 0.3, 0.9, "#1c2733"); // 앞뒤 유리
  });

  out += poly(flat(foot, 1), c.roof, edge);
  out += poly(flat([[-4.5, 13.5], [4.5, 13.5], [5, 10], [-5, 10]], 1), "#1c2733"); // 앞유리: 진행 방향
  out += poly(flat([[-3, 4], [3, 4], [3, -8], [-3, -8]], 1), "#fff", `opacity=".28"`); // 지붕 장치
  return `<svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">${out}</svg>`;
}
