const firebaseConfig = {
  apiKey: "AIzaSyCQ7gT6-qu-eSn8NM82ja4tahiz86RUeWg",
  authDomain: "badmintonbd.firebaseapp.com",
  databaseURL: "https://badmintonbd-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "badmintonbd",
  storageBucket: "badmintonbd.firebasestorage.app",
  messagingSenderId: "1089433382227",
  appId: "1:1089433382227:web:82a33bb6898f18f7db45a6"
};
firebase.initializeApp(firebaseConfig);

const FIREBASE_DB_URL = firebaseConfig.databaseURL;

let idToken = "";
let admEmail = "";
let admUid = "";
let allProfiles = {};
let allBanned = {};

const $ = (id) => document.getElementById(id);

async function fbFetch(path, method = "GET", body = null) {
  const sep = path.includes("?") ? "&" : "?";
  const url = `${FIREBASE_DB_URL}${path}${sep}auth=${encodeURIComponent(idToken)}`;
  const opts = { method, headers: { "Content-Type": "application/json" } };
  if (body !== null) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  if (res.status === 401) { logout(); throw new Error("Session expired, sign in again"); }
  const data = await res.json();
  if (!res.ok || (data && typeof data === "object" && data.error)) {
    throw new Error(data?.error || `Firebase error (${res.status})`);
  }
  return data;
}

async function login() {
  $("login-err").textContent = "";
  try {
    const provider = new firebase.auth.GoogleAuthProvider();
    const cred = await firebase.auth().signInWithPopup(provider);
    await handleAuthUser(cred.user);
  } catch (e) {
    $("login-err").textContent = e.message || "Google Sign-In failed";
  }
}

async function handleAuthUser(user) {
  if (!user) {
    $("dashboard").classList.add("hidden");
    $("login-screen").classList.remove("hidden");
    return;
  }
  idToken = await user.getIdToken();
  admEmail = user.email || "Admin";
  admUid = user.uid;
  const admRes = await fetch(`${FIREBASE_DB_URL}/admins/${encodeURIComponent(admUid)}.json?auth=${encodeURIComponent(idToken)}`);
  const admVal = await admRes.json();
  if (!admRes.ok || !admVal) {
    await firebase.auth().signOut();
    idToken = "";
    admUid = "";
    $("login-err").textContent = `Access Denied! Add UID (${user.uid}) to /admins in Firebase Database.`;
    $("dashboard").classList.add("hidden");
    $("login-screen").classList.remove("hidden");
    return;
  }
  showDashboard();
}

async function logout() {
  await firebase.auth().signOut();
  idToken = "";
  admUid = "";
  $("dashboard").classList.add("hidden");
  $("login-screen").classList.remove("hidden");
}

function todayKey(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

async function loadAll() {
  try {
    const [profiles, banned, live, daily, cfg] = await Promise.all([
      fbFetch("/public_profiles.json"),
      fbFetch("/banned.json"),
      fbFetch("/live_rooms.json"),
      fbFetch("/analytics/daily.json"),
      fbFetch("/app_config.json"),
    ]);
    allProfiles = profiles || {};
    allBanned = banned || {};
    const liveCount = live ? Object.keys(live).length : 0;
    const totalCount = Object.keys(allProfiles).length;
    const banCount = Object.values(allBanned).filter((b) => b && b.banned).length;
    const today = todayKey(0);
    const dauCount = daily && daily[today] ? Object.keys(daily[today]).length : 0;

    $("stat-total").textContent = totalCount;
    $("stat-dau").textContent = dauCount;
    $("stat-live").textContent = liveCount;
    $("stat-banned").textContent = banCount;

    renderChart(daily || {});
    renderUsers();

    if (cfg) {
      $("cfg-ver").value = cfg.latest_version || "";
      $("cfg-url").value = cfg.update_url || "";
      $("cfg-msg").value = cfg.update_message || "";
      $("cfg-notice").value = cfg.notice || "";
      $("cfg-force").checked = !!cfg.force_update;
    }
  } catch (e) {
    alert("Error loading data: " + e.message);
  }
}

function renderChart(daily) {
  const box = $("dau-chart");
  box.innerHTML = "";
  const days = [];
  let maxVal = 1;
  for (let i = -6; i <= 0; i++) {
    const k = todayKey(i);
    const c = daily[k] ? Object.keys(daily[k]).length : 0;
    if (c > maxVal) maxVal = c;
    days.push({ label: k.slice(5), count: c });
  }
  for (const d of days) {
    const col = document.createElement("div");
    col.className = "bar-col";
    const pct = Math.max(4, Math.round((d.count / maxVal) * 100));
    col.innerHTML = `<div class="dim">${d.count}</div><div class="bar-fill" style="height:${pct}%"></div><div class="bar-lbl">${d.label}</div>`;
    box.appendChild(col);
  }
}

function renderUsers() {
  const q = $("user-search").value.trim().toLowerCase();
  const tbody = $("users-tbody");
  tbody.innerHTML = "";
  const list = Object.values(allProfiles).filter((u) => {
    if (!u) return false;
    return !q || (u.name || "").toLowerCase().includes(q) || (u.code || "").toLowerCase().includes(q);
  });
  for (const u of list) {
    const code = u.code || "";
    const isBan = !!(allBanned[code] && allBanned[code].banned);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td><strong>${u.name || "Player"}</strong></td>
      <td>${code}</td>
      <td>Lv ${u.level || 1} • ${u.wins || 0}W</td>
      <td>${u.coins || 0}</td>
      <td><span class="pill ${isBan ? "ban" : "ok"}">${isBan ? "BANNED" : "ACTIVE"}</span></td>
      <td class="actions">
        <button class="btn ${isBan ? "primary" : "danger"}" onclick="toggleBan('${code}', ${isBan})">${isBan ? "Unban" : "Ban"}</button>
        <button class="btn gold" onclick="editCoins('${code}')">+/- Coins</button>
      </td>`;
    tbody.appendChild(tr);
  }
}

window.toggleBan = async (code, isCurrentlyBanned) => {
  if (isCurrentlyBanned) {
    await fbFetch(`/banned/${code}.json`, "DELETE");
  } else {
    const reason = prompt("Reason for ban:", "Cheating / Toxic behavior");
    if (reason === null) return;
    await fbFetch(`/banned/${code}.json`, "PUT", { banned: true, reason, at: Date.now() });
  }
  await loadAll();
};

window.editCoins = async (code) => {
  const amtStr = prompt(`Enter coins to GIVE (e.g. 500) or TAKE (e.g. -200) for ${code}:`, "100");
  if (amtStr === null) return;
  const delta = parseInt(amtStr, 10);
  if (!delta || isNaN(delta)) return;
  const existing = await fbFetch(`/gifts/${code}.json`);
  const prevDelta = (existing && existing.coins) ? parseInt(existing.coins, 10) : 0;
  await fbFetch(`/gifts/${code}.json`, "PUT", { coins: prevDelta + delta, ts: Date.now() });
  const curCoins = allProfiles[code]?.coins || 0;
  const nextCoins = Math.max(0, curCoins + delta);
  await fbFetch(`/public_profiles/${code}.json`, "PATCH", { coins: nextCoins });
  if (allProfiles[code]) allProfiles[code].coins = nextCoins;
  renderUsers();
  alert(`${delta > 0 ? "Gave +" + delta : "Took " + delta} coins ${delta > 0 ? "to" : "from"} ${code}!`);
};

async function saveConfig() {
  const cfg = {
    latest_version: $("cfg-ver").value.trim(),
    update_url: $("cfg-url").value.trim(),
    update_message: $("cfg-msg").value.trim(),
    notice: $("cfg-notice").value.trim(),
    force_update: $("cfg-force").checked,
    updated_at: Date.now(),
  };
  await fbFetch("/app_config.json", "PUT", cfg);
  $("cfg-status").textContent = "Published!";
  setTimeout(() => ($("cfg-status").textContent = ""), 2500);
}

// ---------- APK direct upload -> GitHub Releases ----------
// Token শুধু admin-এর নিজের browser localStorage-এ থাকে, code/repo-তে কখনো নয়।
const GH_OWNER = "bangla-badmintonbd";
const GH_REPO = "3d-badminton-bd";
const GH_TOKEN_KEY = "bbd_github_token";
// uploads.github.com browser CORS দেয় না; Worker proxy থাকলে তার URL এখানে বসাও (worker-upload-proxy.js দেখো)।
const GH_UPLOAD_PROXY = "https://badminton-upload-proxy.mamungamingbdteam.workers.dev";

function ghHeaders(token) {
  return {
    "Authorization": `Bearer ${token}`,
    "Accept": "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function fmtMB(bytes) {
  return (bytes / 1048576).toFixed(1) + " MB";
}

async function ghApi(token, path, opts = {}, step = "GitHub API") {
  let res;
  try {
    res = await fetch(`https://api.github.com${path}`, {
      ...opts,
      headers: { ...ghHeaders(token), "Content-Type": "application/json", ...(opts.headers || {}) },
    });
  } catch (e) {
    throw new Error(`${step}: browser থেকে GitHub-এ পৌঁছানো যায়নি (${e.message})`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${step}: HTTP ${res.status} — ${data.message || "GitHub error"}${res.status===401?" (Token ভুল/মেয়াদ শেষ)":res.status===403?" (Token permission: Contents Read and write দরকার)":""}`);
  return data;
}

async function refreshTotalDownloads() {
  try {
    const res = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases?per_page=100`);
    if (!res.ok) throw new Error("releases fetch failed");
    const releases = await res.json();
    let total = 0;
    for (const r of releases) for (const a of (r.assets || [])) total += a.download_count || 0;
    $("apk-total-downloads").textContent = total.toLocaleString("en-US");
  } catch (e) {
    $("apk-total-downloads").textContent = "—";
  }
}

async function getOrCreateRelease(token, version) {
  const tag = "v" + version;
  try {
    return await ghApi(token, `/repos/${GH_OWNER}/${GH_REPO}/releases/tags/${encodeURIComponent(tag)}`, {}, "Release খোঁজা");
  } catch (e) {
    if (!/HTTP 404|Not Found/i.test(e.message)) throw e;
  }
  return ghApi(token, `/repos/${GH_OWNER}/${GH_REPO}/releases`, {
    method: "POST",
    body: JSON.stringify({
      tag_name: tag,
      name: `3D Badminton BD ${tag}`,
      body: `3D Badminton BD Android APK ${tag} — website থেকে download করো।`,
      draft: false,
      prerelease: false,
    }),
  }, "Release তৈরি");
}

// Cloudflare free-তে এক request-এ 100 MB-র বেশি যায় না, তাই 20 MB chunk করে proxy-তে পাঠানো হয়।
async function uploadAssetWithProgress(token, release, file, onProgress) {
  const CHUNK = 20 * 1048576;
  const chunks = Math.ceil(file.size / CHUNK);
  const uploadId = (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2));
  for (let i = 0; i < chunks; i++) {
    const part = file.slice(i * CHUNK, Math.min(file.size, (i + 1) * CHUNK));
    const res = await fetch(`${GH_UPLOAD_PROXY}/chunk?upload_id=${uploadId}&index=${i}`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: part,
    }).catch((e) => { throw new Error(`APK upload chunk ${i + 1}/${chunks}: proxy-তে পৌঁছানো যায়নি (${e.message})`); });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      throw new Error(`APK upload chunk ${i + 1}/${chunks}: HTTP ${res.status} — ${d.message || "proxy error"}`);
    }
    onProgress(Math.round(((i + 1) / chunks) * 90));
  }
  const fin = await fetch(
    `${GH_UPLOAD_PROXY}/finalize?upload_id=${uploadId}&release_id=${release.id}&name=${encodeURIComponent(file.name)}&chunks=${chunks}&size=${file.size}`,
    { method: "POST", headers: { "Authorization": `Bearer ${token}` } }
  ).catch((e) => { throw new Error(`APK upload শেষ ধাপ: proxy-তে পৌঁছানো যায়নি (${e.message})`); });
  const data = await fin.json().catch(() => ({}));
  if (!fin.ok) throw new Error(`APK upload: HTTP ${fin.status} — ${data.message || "GitHub upload failed"}${fin.status===401?" (Token ভুল/মেয়াদ শেষ)":fin.status===403?" (Token permission: Contents Read and write দরকার)":""}`);
  onProgress(100);
  return data;
}

async function uploadApk() {
  const file = $("apk-file").files[0];
  const version = $("cfg-ver").value.trim().replace(/^v/i, "");
  const token = $("gh-token").value.trim();
  const status = $("apk-upload-status");
  if (!file) { status.textContent = "আগে APK ফাইল বাছাই করো"; return; }
  if (!/\.apk$/i.test(file.name)) { status.textContent = "শুধু .apk ফাইল upload করা যাবে"; return; }
  if (!version) { status.textContent = "Latest Version ঘরে version লেখো (যেমন 1.2)"; return; }
  if (!token) { status.textContent = "GitHub Token দাও (শুধু এই browser-এ save থাকবে)"; return; }
  localStorage.setItem(GH_TOKEN_KEY, token);

  const btn = $("apk-upload-btn");
  btn.disabled = true;
  $("apk-progress-wrap").classList.remove("hidden");
  const setProgress = (pct) => {
    $("apk-progress-bar").style.width = pct + "%";
    $("apk-progress-text").textContent = pct + "%";
  };
  setProgress(0);
  try {
    status.textContent = `Release v${version} তৈরি/খোঁজা হচ্ছে…`;
    const release = await getOrCreateRelease(token, version);
    const existing = (release.assets || []).find((a) => a.name === file.name);
    if (existing) {
      status.textContent = "একই নামের APK এই release-এ আগেই আছে, পুরনোটা মুছে আবার upload হচ্ছে…";
      await ghApi(token, `/repos/${GH_OWNER}/${GH_REPO}/releases/assets/${existing.id}`, { method: "DELETE" }, "পুরনো APK মোছা");
    }
    status.textContent = `Upload হচ্ছে: ${file.name} (${fmtMB(file.size)})…`;
    const asset = await uploadAssetWithProgress(token, release, file, setProgress);
    setProgress(100);
    if (asset.browser_download_url) $("cfg-url").value = asset.browser_download_url;
    status.textContent = "Upload হয়ে গেছে! এখন Save & Publish Update চাপো।";
    await refreshTotalDownloads();
  } catch (e) {
    status.textContent = "ভুল: " + e.message;
  } finally {
    btn.disabled = false;
  }
}

function initApkUpload() {
  const saved = localStorage.getItem(GH_TOKEN_KEY);
  if (saved) $("gh-token").value = saved;
  $("gh-token").addEventListener("change", () => {
    const v = $("gh-token").value.trim();
    if (v) localStorage.setItem(GH_TOKEN_KEY, v);
    else localStorage.removeItem(GH_TOKEN_KEY);
  });
  $("apk-file").addEventListener("change", () => {
    const f = $("apk-file").files[0];
    $("apk-file-info").textContent = f
      ? `${f.name} — ${fmtMB(f.size)}`
      : "APK ফাইল বাছাই করো (প্রায় 200 MB হলেও চলবে)";
  });
  $("apk-upload-btn").onclick = uploadApk;
  refreshTotalDownloads();
}

function showDashboard() {
  $("login-screen").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  $("adm-user").textContent = admEmail;
  loadAll();
  refreshTotalDownloads();
}

$("login-btn").onclick = login;
$("logout-btn").onclick = logout;
$("refresh-btn").onclick = loadAll;
$("save-cfg-btn").onclick = saveConfig;
$("user-search").oninput = renderUsers;
initApkUpload();

firebase.auth().onAuthStateChanged((user) => {
  if (user) handleAuthUser(user);
});
