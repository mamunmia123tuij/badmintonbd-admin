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

function showDashboard() {
  $("login-screen").classList.add("hidden");
  $("dashboard").classList.remove("hidden");
  $("adm-user").textContent = admEmail;
  loadAll();
}

$("login-btn").onclick = login;
$("logout-btn").onclick = logout;
$("refresh-btn").onclick = loadAll;
$("save-cfg-btn").onclick = saveConfig;
$("user-search").oninput = renderUsers;

firebase.auth().onAuthStateChanged((user) => {
  if (user) handleAuthUser(user);
});
