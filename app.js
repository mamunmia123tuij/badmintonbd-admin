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

// ---------- APK direct upload -> GitHub Actions (Worker/R2 ছাড়া) ----------
// Token শুধু admin-এর নিজের browser localStorage-এ থাকে, code/repo-তে কখনো নয়।
const GH_OWNER = "mamunmia123tuij";
const GH_REPO = "badmintonbd-download";
const GH_TOKEN_KEY = "bbd_github_token";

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
  // GitHub Releases-এর সব APK-র download_count যোগ করে দেখায়।
  try {
    const res = await fetch(`https://api.github.com/repos/${GH_OWNER}/${GH_REPO}/releases?per_page=100`);
    if (!res.ok) throw new Error("releases fetch failed");
    const releases = await res.json();
    let total = 0, latest = null;
    for (const r of releases) for (const a of (r.assets || [])) {
      total += a.download_count || 0;
      if (/\.apk$/i.test(a.name) && !latest) latest = { r, a };
    }
    $("apk-total-downloads").textContent = total.toLocaleString("en-US");
    // Drag-drop system: GitHub Release-এ APK তুললেই panel নিজে ধরে publish করে।
    if (latest) {
      const ver = (latest.r.tag_name || "").replace(/^v/i, "");
      const url = latest.a.browser_download_url;
      const st = $("apk-upload-status");
      if (st) st.textContent = `✅ GitHub থেকে APK পাওয়া গেছে: ${latest.a.name} (${fmtMB(latest.a.size)}) — Version ${ver}`;
      if ($("cfg-url").value.trim() !== url || $("cfg-ver").value.trim() !== ver) {
        $("cfg-url").value = url;
        if (ver) $("cfg-ver").value = ver;
        await saveConfig();
        if (st) st.textContent += " — link নিজে থেকে publish হয়ে গেছে।";
      }
    }
  } catch (e) {
    $("apk-total-downloads").textContent = "—";
  }
}

const WORKFLOW_FILE = "publish-apk.yml";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1]);
    r.onerror = () => reject(new Error("ফাইল পড়া যায়নি"));
    r.readAsDataURL(blob);
  });
}

// ২০MB করে টুকরো -> GitHub Blob API -> অস্থায়ী branch -> Actions workflow জোড়া লাগিয়ে Release বানায়
async function uploadViaActions(token, version, file, onProgress, status) {
  const repo = `/repos/${GH_OWNER}/${GH_REPO}`;
  const safeName = file.name.replace(/[^0-9A-Za-z._-]+/g, "-");
  const branch = `apk-upload-${Date.now()}`;

  status.textContent = "Repo-র তথ্য নেওয়া হচ্ছে…";
  const info = await ghApi(token, repo, {}, "Repo তথ্য");
  const base = info.default_branch;
  if (info.permissions && info.permissions.push === false) {
    throw new Error("এই Token-এ repo-তে লেখার অনুমতি নেই — Contents: Read and write দিয়ে নতুন Token বানাও");
  }
  const ref = await ghApi(token, `${repo}/git/ref/heads/${base}`, {}, "Base branch");
  const baseSha = ref.object.sha;
  const baseCommit = await ghApi(token, `${repo}/git/commits/${baseSha}`, {}, "Base commit");

  const PART = 4 * 1048576; // ছোট টুকরো: GitHub বড় request-এ ভুল 401 দিতে পারে
  const count = Math.ceil(file.size / PART);
  const tree = [];
  for (let i = 0; i < count; i++) {
    const content = await blobToBase64(file.slice(i * PART, Math.min(file.size, (i + 1) * PART)));
    let blob = null;
    for (let attempt = 1; attempt <= 3 && !blob; attempt++) {
      try {
        blob = await ghApi(token, `${repo}/git/blobs`, {
          method: "POST",
          body: JSON.stringify({ content, encoding: "base64" }),
        }, `Part ${i + 1}/${count}`);
      } catch (e) {
        if (attempt === 3 || /HTTP (401|403)/.test(e.message)) throw e;
        status.textContent = `Part ${i + 1}/${count} আবার চেষ্টা হচ্ছে (${attempt}/3)…`;
      }
    }
    tree.push({ path: `parts/part-${String(i).padStart(4, "0")}`, mode: "100644", type: "blob", sha: blob.sha });
    onProgress(Math.round(((i + 1) / count) * 80));
    status.textContent = `Upload হচ্ছে: ${i + 1}/${count} টুকরো…`;
  }

  status.textContent = "অস্থায়ী branch বানানো হচ্ছে…";
  const newTree = await ghApi(token, `${repo}/git/trees`, {
    method: "POST",
    body: JSON.stringify({ base_tree: baseCommit.tree.sha, tree }),
  }, "Tree তৈরি");
  const commit = await ghApi(token, `${repo}/git/commits`, {
    method: "POST",
    body: JSON.stringify({ message: `APK parts v${version}`, tree: newTree.sha, parents: [baseSha] }),
  }, "Commit তৈরি");
  await ghApi(token, `${repo}/git/refs`, {
    method: "POST",
    body: JSON.stringify({ ref: `refs/heads/${branch}`, sha: commit.sha }),
  }, "Branch তৈরি");

  status.textContent = "GitHub Actions চালু হচ্ছে…";
  const t0 = Date.now();
  await ghApi(token, `${repo}/actions/workflows/${WORKFLOW_FILE}/dispatches`, {
    method: "POST",
    body: JSON.stringify({
      ref: base,
      inputs: { version, branch, filename: safeName, size: String(file.size) },
    }),
  }, "Workflow চালু (Actions permission আর workflow ফাইল লাগে)");

  let pct = 80;
  for (let n = 0; n < 150; n++) {
    await sleep(6000);
    const runs = await ghApi(token,
      `${repo}/actions/workflows/${WORKFLOW_FILE}/runs?event=workflow_dispatch&per_page=10`, {}, "Workflow অবস্থা");
    const run = (runs.workflow_runs || []).find((r) => Date.parse(r.created_at) >= t0 - 20000);
    if (run && run.status === "completed") {
      if (run.conclusion !== "success") {
        throw new Error(`Workflow ব্যর্থ (${run.conclusion}) — দেখো: ${run.html_url}`);
      }
      break;
    }
    pct = Math.min(99, pct + 1);
    onProgress(pct);
    status.textContent = "GitHub সার্ভারে APK জোড়া লাগিয়ে Release বানানো হচ্ছে…";
    if (n === 149) throw new Error("Workflow-এ অনেক সময় লাগছে, GitHub → Actions ট্যাবে দেখো");
  }

  const rel = await ghApi(token, `${repo}/releases/tags/v${version}`, {}, "Release খোঁজা");
  const asset = (rel.assets || []).find((a) => a.name === safeName);
  if (!asset) throw new Error("Release-এ APK পাওয়া যায়নি");
  return asset.browser_download_url;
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
    status.textContent = `Upload শুরু: ${file.name} (${fmtMB(file.size)})…`;
    const downloadUrl = await uploadViaActions(token, version, file, setProgress, status);
    setProgress(100);
    if (!downloadUrl) throw new Error("Upload হয়েছে কিন্তু download link পাওয়া যায়নি");
    $("cfg-url").value = downloadUrl;
    status.textContent = "Upload হয়ে গেছে! Link নিজে থেকে panel + site-এ বসানো হচ্ছে…";
    await saveConfig();
    status.textContent = "✅ হয়ে গেছে! নতুন APK link panel আর download site-এ নিজে থেকে বসে গেছে — আলাদা করে Save চাপতে হবে না।";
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
