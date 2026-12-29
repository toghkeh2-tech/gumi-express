// 새 버전이 올라오면 알려준다. 고칠 때마다 APP_VERSION과 version.json의 v를 같이 올린다.
const APP_VERSION = 23;

async function checkUpdate() {
  if (document.hidden) return;
  try {
    const r = await fetch(`version.json?t=${Date.now()}`, { cache: "no-store" });
    const { v, note } = await r.json();
    if (!(v > APP_VERSION)) return;
    const box = document.getElementById("update");
    document.getElementById("updateNote").textContent = note || "";
    document.getElementById("updateBtn").onclick = () => location.replace(`?v=${v}`);
    box.hidden = false;
  } catch { /* 확인에 실패하면 다음에 다시 본다 */ }
}
checkUpdate();
setInterval(checkUpdate, 60e3);
document.addEventListener("visibilitychange", checkUpdate);
