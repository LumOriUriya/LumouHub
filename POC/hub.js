// LumOU Hub: a private landing page for Uriya and Ori.
// The page holds no site list. After Google sign-in it calls public.lumou_hub() in "LumOU DB",
// which returns the sites only to a verified Gmail account on lumou_hub.members (see supabase/hub.sql).
"use strict";

const DB = {
  url: "https://hjlxuihsfsmnypzvrpwr.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhqbHh1aWhzZnNtbnlwenZycHdyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMTUwMjMsImV4cCI6MjExMTg5MTAyM30.Y1mDdNGX3MtqXDED7kO2zLrP9juIHU2zxB2YaG1a4V4",
};
const $ = (id) => document.getElementById(id);

/* ---------------- stay up to date ---------------- */
// GitHub Pages lets browsers keep the page up to 10 minutes. version.json is fetched fresh: when it is newer
// than this file, reload once (when the page opens and whenever it comes back to the screen).
const BUILD = 40;
async function checkVersion() {
  try {
    const v = (await (await fetch("version.json", { cache: "no-store" })).json()).v;
    if (v > BUILD && sessionStorage.getItem("hubReloadedFor") !== String(v)) {
      // Someone is typing in a dialog: reload only after it closes, never under their hands.
      const open = document.querySelector("dialog[open]");
      if (open) { open.addEventListener("close", () => setTimeout(checkVersion, 300), { once: true }); return; }
      sessionStorage.setItem("hubReloadedFor", String(v));
      location.reload();
    }
  } catch (e) {}
}
checkVersion();
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkVersion(); });
const root = document.documentElement;
const motionOn = () => root.dataset.motion !== "off";

/* ---------------- auth ---------------- */
// Local tests inject window.__HUB_MOCK__ = { email, sites } and never reach Supabase.
const MOCK = window.__HUB_MOCK__ || null;
const sb = MOCK ? null : window.supabase.createClient(DB.url, DB.key, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true } });

function setView(v) {
  document.body.dataset.view = v;
  $("gate").hidden = v !== "gate";
  $("app").hidden = v !== "app";
}
function gate(msg = "") {
  $("loginMsg").textContent = msg;
  setView("gate");
}

async function start() {
  if (MOCK) return MOCK.email ? enter({ email: MOCK.email, user_metadata: MOCK.meta || {} }, { member: true, name: MOCK.name || "LumOU", role: MOCK.role, sites: MOCK.sites, tasks: MOCK.tasks, calls: MOCK.calls }) : gate();

  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, "", location.pathname);
  if (!user) return gate();

  const email = (user.email || "").toLowerCase();
  if (!email.endsWith("@gmail.com")) {
    await sb.auth.signOut();
    return gate(`${email} אינו חשבון Gmail. הכניסה רק עם Gmail מורשה.`);
  }
  const { data: res, error } = await sb.rpc("lumou_hub");
  if (error) return gate("המרכז עוד לא הוגדר במסד הנתונים (צריך להריץ את supabase/hub.sql).");
  if (!res?.member) {
    await sb.auth.signOut();
    return gate(`${email} לא מורשה להיכנס.` + (res?.reason ? ` (${res.reason})` : ""));
  }
  // opens the lock at the server for the demo sites and their pictures
  await fetch("/_gate", { method: "POST", headers: { authorization: "Bearer " + data.session.access_token } }).catch(() => {});
  loadShots();
  enter(user, res);
}

$("googleBtn").addEventListener("click", async () => {
  if (MOCK) return;
  $("loginMsg").textContent = "";
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
  });
  if (error) $("loginMsg").textContent = "ההתחברות נכשלה: " + error.message;
});
$("logoutBtn").addEventListener("click", async () => {
  if (sb) { await fetch("/_gate", { method: "DELETE" }).catch(() => {}); await sb.auth.signOut(); }
  $("grid").replaceChildren();
  $("taskDays").replaceChildren();
  $("callList").replaceChildren();
  $("userList").replaceChildren();
  CALLS = [];
  gate("יצאתם. להתראות!");
});

/* ---------------- render ---------------- */
function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "לילה טוב" : h < 12 ? "בוקר טוב" : h < 17 ? "צהריים טובים" : h < 22 ? "ערב טוב" : "לילה טוב";
}
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let SITES = [];
let SHOTS = {};   // repo -> version, from shots/manifest.json
let shotsReady = Promise.resolve();
const loadShots = () => (shotsReady = fetch("shots/manifest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((m) => (SHOTS = m || {})).catch(() => {}));
if (MOCK) loadShots();
let filter = "הכול";

function enter(user, res) {
  const meta = user.user_metadata || {};
  const first = (meta.full_name || meta.name || "").trim().split(/\s+/)[0];
  const name = res.name && res.name !== "LumOU" && res.name !== "Lumgate" ? res.name : first || "צוות Lumgate";
  $("meMail").textContent = user.email || "";
  const av = safeUrl(meta.avatar_url || meta.picture);
  if (av) { $("avatar").src = av; $("avatar").referrerPolicy = "no-referrer"; $("avatar").hidden = false; }
  $("year").textContent = new Date().getFullYear();

  setRole(res.role);
  SITES = Array.isArray(res.sites) ? res.sites : [];
  shotsReady.then(() => { addAutoSites(); renderStats(); renderChips(); renderGrid(); });
  TASKS = Array.isArray(res.tasks) ? res.tasks : [];
  renderStats();
  renderChips();
  renderGrid();
  renderTasks();
  CALLS = Array.isArray(res.calls) ? res.calls : [];
  renderCalls();
  if (!MOCK && ROLE !== "viewer") { loadCalls(); flushPending(); }
  showTab(TABS[location.hash] || "sites", false);
  setView("app");
  if (location.hash === "" && document.activeElement === document.body) $("main").focus({ preventScroll: true });
}

function renderStats() {}   // the stats row was removed (client, 2026-12-18)

function renderChips() {
  const groups = ["הכול", ...new Set(SITES.map((s) => s.grp))];
  $("chips").replaceChildren(...groups.map((g) => {
    const b = el("button", "chip", g);
    b.type = "button";
    b.setAttribute("aria-pressed", String(g === filter));
    b.addEventListener("click", () => { filter = g; renderChips(); renderGrid(); });
    return b;
  }));
}

// Every public site in the org shows here even before anyone adds its row to the DB: the nightly
// screenshot job lists them in shots/manifest.json. A DB row (title, group, admin link) replaces the auto card.
// Redirect hubs and sites Uriya asked to keep off the hub (JewelsSimplePOC, 2026-12-17).
const NOT_SITES = new Set(["JewelsPOC", "JewelsSimplePOC", "OutInZion"]);
const repoOf = (u) => (String(u || "").match(/^https:\/\/(?:lumoriuriya\.github\.io|lumgate\.com)\/([A-Za-z0-9._-]+)\//) || [])[1];
function addAutoSites() {
  // Rows saved before 2027-01-01 still hold the old host; every site now lives on lumgate.com.
  for (const s of SITES) for (const k of ["url", "admin_url", "image"])
    if (s[k]) s[k] = String(s[k]).replace(/^https:\/\/lumoriuriya\.github\.io\//, "https://lumgate.com/");
  for (let i = SITES.length - 1; i >= 0; i--) if (NOT_SITES.has(repoOf(SITES[i].url))) SITES.splice(i, 1);
  const known = new Set(SITES.map((s) => repoOf(s.url)).filter(Boolean));
  for (const repo of Object.keys(SHOTS).sort()) {
    if (known.has(repo) || NOT_SITES.has(repo)) continue;
    SITES.push({ id: "auto-" + repo, grp: "חדשים", title: repo, subtitle: "נוסף אוטומטית מהארגון",
      url: `https://lumgate.com/${repo}/`, status: "POC" });
  }
}
function renderGrid() {
  const list = SITES.filter((s) => filter === "הכול" || s.grp === filter);
  $("dataMsg").hidden = SITES.length > 0;
  $("dataMsg").textContent = SITES.length ? "" : "אין עדיין אתרים ברשימה.";
  $("grid").replaceChildren(...list.map((s, i) => card(s, i)));
}

function card(s, i) {
  const url = safeUrl(s.url);
  const li = el("li", "card");
  li.style.setProperty("--i", i);

  const shot = el("div", "shot");
  // Prefer tonight's screenshot of the live site (shots/<Repo>.webp, made by the "Site screenshots"
  // workflow), then the image set in the DB, then the initials.
  const repo = repoOf(s.url);
  const e = repo && SHOTS[repo] ? (typeof SHOTS[repo] === "string" ? { v: SHOTS[repo] } : SHOTS[repo]) : {};
  const fresh = e.v ? `shots/${repo}${e.s ? "-s" : ""}.webp?v=${e.v}` : null;
  const img = fresh || safeUrl(s.image);
  if (img) {
    if (!fresh && s.image_fit === "contain") shot.classList.add("contain");
    const im = el("img");
    im.src = img; im.alt = ""; im.decoding = "async";
    if (fresh && e.s) { im.srcset = `shots/${repo}-s.webp?v=${e.v} 1600w, shots/${repo}.webp?v=${e.v} 3840w`; im.sizes = "(min-width: 1100px) 33vw, (min-width: 700px) 50vw, 100vw"; }
    const initialsOnly = () => { im.remove(); shot.classList.remove("contain"); shot.classList.add("gen"); shot.append(el("span", "mono", initials(s.title))); };
    im.onerror = () => {
      const db = safeUrl(s.image);
      if (fresh && db && im.src.indexOf("/shots/") > -1) { im.src = db; if (s.image_fit === "contain") shot.classList.add("contain"); }
      else initialsOnly();
    };
    shot.append(im);
    // the site itself, in motion: a silent looping clip of the live site, played only while the card is in view
    if (e.clip) {
      const v = el("video", "clip");
      v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.preload = "none";
      v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.setAttribute("aria-hidden", "true"); v.tabIndex = -1;
      v.dataset.src = `shots/clips/${repo}.webm?v=${e.clip}`;
      if (e.clipMp4) v.dataset.mp4 = `shots/clips/${repo}.mp4?v=${e.clip}`;
      if (e.clipP) v.poster = `shots/clips/${repo}-p.webp?v=${e.clipP}`;   // the fullest frame 1.5-3.5 s in, never a loading screen
      v.addEventListener("playing", () => v.classList.add("on"));
      shot.append(v); clipIO.observe(v);
    }
  } else {
    shot.classList.add("gen");
    shot.append(el("span", "mono", initials(s.title)));
  }
  const num = el("span", "num", String(SITES.indexOf(s) + 1).padStart(2, "0"));
  num.setAttribute("aria-hidden", "true");
  const pill = el("span", "pill" + (s.status === "לקוח" ? " client" : ""), s.status || "POC");
  shot.append(num, pill);

  const body = el("div", "body");
  body.append(el("span", "grp", s.grp));
  const h3 = el("h2");
  const a = el("a", null, s.title);
  if (url) { a.href = url; a.target = "_blank"; a.rel = "noopener"; }
  h3.append(a);
  body.append(h3);
  if (s.subtitle) body.append(el("p", "sub", s.subtitle));
  if (url) {
    const host = el("p", "host", url.replace(/^https:\/\//, "").replace(/\/$/, ""));
    host.dir = "ltr";
    body.append(host);
  }

  const actions = el("div", "actions");
  if (url) {
    const go = el("a", "btn");
    go.href = url; go.target = "_blank"; go.rel = "noopener";
    go.append(document.createTextNode("לאתר"));
    go.setAttribute("aria-label", `לאתר ${s.title} (נפתח בכרטיסייה חדשה)`);
    actions.append(go);
  }
  const adm = safeUrl(s.admin_url);
  if (adm) {
    const ad = el("a", "btn-line", "ניהול");
    ad.href = adm; ad.target = "_blank"; ad.rel = "noopener";
    ad.setAttribute("aria-label", `ניהול ${s.title} (נפתח בכרטיסייה חדשה)`);
    actions.append(ad);
  }
  body.append(actions);
  li.append(shot, body);
  return li;
}
const initials = (t) => (t || "L").replace(/[^A-Za-z֐-׿]/g, "").slice(0, 1) || "L";


// Clips play only while in view and never with the motion button off (the screenshot stays as the poster).
const clipIO = new IntersectionObserver((es) => { for (const x of es) { x.target._seen = x.isIntersecting; syncClip(x.target); } }, { threshold: 0.3 });
function syncClip(v) {
  if (v._seen && motionOn() && !document.hidden) {
    if (!v.querySelector("source")) {
      for (const [src, type] of [[v.dataset.src, "video/webm"], [v.dataset.mp4, "video/mp4"]]) {
        if (!src) continue;
        const so = document.createElement("source"); so.src = src; so.type = type; v.append(so);
      }
      v.load();
    }
    v.play().catch(() => {});
  } else v.pause();
}
const syncClips = () => document.querySelectorAll("video.clip").forEach(syncClip);
document.addEventListener("visibilitychange", syncClips);

/* ---------------- the red laser line ---------------- */
// One path down the page, behind the content: it runs in the side margin and crosses only in the empty gaps
// between the rows of cards, so it never passes over a card's text. It keeps drawing as you scroll.
let PATH = null, PATH_LEN = 1;
function drawThread() {
  const main = $("main"), svg = $("thread");
  if (document.body.dataset.view !== "app" || !main.offsetHeight) return;
  const W = main.clientWidth, H = main.scrollHeight;
  svg.setAttribute("width", W); svg.setAttribute("height", H);
  const mr = main.getBoundingClientRect();
  const rtl = document.documentElement.dir === "rtl";
  const m = Math.max(10, Math.min(30, (W - ($("grid").clientWidth || W)) / 4));
  const A = rtl ? W - m : m, B = rtl ? m : W - m;           // the two margins
  const y = (r) => r - mr.top;
  const cards = [...$("grid").children].filter((c) => c.offsetParent);
  const rows = [];
  // measured from the layout (offsetTop), not getBoundingClientRect: the cards' entrance animation moves and scales them
  for (const c of cards) { const t = c.offsetParent.getBoundingClientRect().top + c.offsetTop, r = { top: t, bottom: t + c.offsetHeight }; if (!rows.length || Math.abs(rows[rows.length - 1].top - r.top) > 4) rows.push({ top: r.top, bottom: r.bottom }); else rows[rows.length - 1].bottom = Math.max(rows[rows.length - 1].bottom, r.bottom); }
  const pts = [[A, 0]];
  let side = A;
  rows.forEach((r, i) => {
    const gap = i < rows.length - 1 ? (r.bottom + rows[i + 1].top) / 2 : r.bottom + 30;
    pts.push([side, y(gap)]);
    side = side === A ? B : A;
    pts.push([side, y(gap)]);
  });
  pts.push([side, H - 20]);
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    if (y0 === y1) d += ` L${x1.toFixed(1)} ${y1.toFixed(1)}`;   // the crossing: straight along the gap
    else { const k = Math.min(60, (y1 - y0) / 2); d += ` L${x0.toFixed(1)} ${(y1 - k).toFixed(1)} Q${x0.toFixed(1)} ${y1.toFixed(1)} ${x0.toFixed(1)} ${y1.toFixed(1)}`; }
  }
  $("thGlow").setAttribute("d", d); $("thCore").setAttribute("d", d);
  const p = $("thCore");
  PATH_LEN = p.getTotalLength() || 1; PATH = [];
  for (let i = 0; i <= 500; i++) { const l = (PATH_LEN * i) / 500, q = p.getPointAtLength(l); PATH.push({ l, x: q.x, y: q.y }); }
  scrollThread();
}
function scrollThread() {
  if (!PATH) return;
  const target = innerHeight * 0.7 - $("main").getBoundingClientRect().top;
  let q = PATH[PATH.length - 1];
  if (motionOn()) { q = PATH[0]; for (const s of PATH) { if (s.y > target) break; q = s; } }
  const off = 1 - q.l / PATH_LEN;
  $("thCore").style.strokeDashoffset = off; $("thGlow").style.strokeDashoffset = off;
  const hd = $("thHead");
  if (motionOn() && off > 0.002) { hd.setAttribute("cx", q.x); hd.setAttribute("cy", q.y); hd.style.opacity = 1; } else hd.style.opacity = 0;
}
let thTick = false;
addEventListener("scroll", () => { if (!thTick) { thTick = true; requestAnimationFrame(() => { thTick = false; scrollThread(); }); } }, { passive: true });
addEventListener("resize", () => { clearTimeout(drawThread.t); drawThread.t = setTimeout(drawThread, 150); });
new ResizeObserver(() => { clearTimeout(drawThread.t); drawThread.t = setTimeout(drawThread, 150); }).observe(document.body);

/* ---------------- users and roles ---------------- */
// The DB decides what each role may do (site-methods/LumouHub/supabase/users.sql). This only shows the right screen.
let ROLE = "editor";
const ROLES = {
  viewer: ["צופה", "רואה את רשימת האתרים ונכנס אליהם. בלי משימות, שיחות וקישורי ניהול."],
  editor: ["עורך", "רואה הכול, וכותב במשימות ובסיכומי השיחות."],
  owner: ["מנהל", "כמו עורך, וגם מוסיף ומסיר משתמשים."],
};
const USER_SITES = { POC: "POC (כל אתרי הדמו)" };
function setRole(r) {
  ROLE = ROLES[r] ? r : "editor";   // before users.sql was run there are no roles: everyone is as they were
  const staff = ROLE !== "viewer";
  $("tabTasks").hidden = $("tabCalls").hidden = $("toolbox").hidden = !staff;
  document.querySelector(".tools-top").hidden = !staff;
  $("tabUsers").hidden = ROLE !== "owner";
  document.querySelector(".tabs").hidden = !staff;
  document.querySelector(".tabs").classList.toggle("four", ROLE === "owner");
}
const options = (sel, map) => sel.replaceChildren(...Object.entries(map).map(([v, t]) => { const o = el("option", null, Array.isArray(t) ? t[0] : t); o.value = v; return o; }));
options($("uRole"), ROLES); options($("uSite"), USER_SITES);
$("rolesHelp").replaceChildren(...Object.values(ROLES).flatMap(([n, d]) => { const w = el("div"); w.append(el("dt", null, n), el("dd", null, d)); return [w]; }));
const U_ERR = { email: "צריך כתובת Gmail מלאה, למשל name@gmail.com.", self: "אי אפשר להסיר את עצמך או להוריד לעצמך תפקיד.", role: "התפקיד לא מוכר.", site: "האתר לא מוכר." };
const uSay = (bad, good = "") => { $("uMsg").textContent = bad; $("uLive").textContent = good; };
async function userCall(fn, args) {
  if (MOCK) { (MOCK.saves = MOCK.saves || []).push([fn, args]); return MOCK.reply(fn, args); }
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  return data;
}
async function userChange(fn, args, done) {
  uSay("");
  try {
    const r = await userCall(fn, args);
    if (!r?.ok) { uSay(U_ERR[r?.reason] || "השינוי לא נשמר. רק מנהל יכול לשנות משתמשים."); await loadUsers(); return false; }
    await loadUsers(); uSay("", done); return true;
  } catch (e) { uSay("השינוי לא נשמר. בדקו את החיבור ונסו שוב."); return false; }
}
async function loadUsers() {
  let list;
  try { list = await userCall("lumou_hub_users", {}); } catch (e) { uSay("רשימת המשתמשים לא נטענה. רעננו את הדף."); return; }
  if (!Array.isArray(list)) return;
  $("userList").replaceChildren(...list.map((u) => {
    const li = el("li", "user"), who = el("div", "who"), mail = el("span", "u-mail", u.email), sel = el("select");
    mail.dir = "ltr"; who.append(el("b", null, u.name + (u.me ? " (אני)" : "")), mail);
    options(sel, ROLES); sel.value = u.role; sel.disabled = !!u.me; sel.setAttribute("aria-label", "תפקיד של " + u.name);
    sel.addEventListener("change", async () => { await userChange("lumou_hub_user_save", { p_email: u.email, p_name: "", p_role: sel.value, p_site: u.site }, "התפקיד נשמר"); [...document.querySelectorAll(".user")].find((x) => x.dataset.mail === u.email)?.querySelector("select")?.focus(); });
    li.dataset.mail = u.email;
    li.append(who, el("span", "u-site", u.site), sel);
    if (!u.me) {
      const rm = el("button", "btn-line", "הסרה"); rm.type = "button"; rm.setAttribute("aria-label", "הסרה של " + u.name);
      rm.addEventListener("click", async () => { if (!confirm(`להסיר את ${u.name} (${u.email})? הכניסה שלו תיחסם.`)) return; if (await userChange("lumou_hub_user_remove", { p_email: u.email, p_site: u.site }, "המשתמש הוסר")) $("uMail").focus(); });
      li.append(rm);
    } else li.append(el("span"));
    return li;
  }));
}
$("userForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const mail = $("uMail").value.trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@gmail\.com$/.test(mail)) { uSay(U_ERR.email); $("uMail").focus(); return; }
  $("uAdd").disabled = true;
  const ok = await userChange("lumou_hub_user_save", { p_email: mail, p_name: $("uName").value.trim(), p_role: $("uRole").value, p_site: $("uSite").value }, "המשתמש נוסף");
  $("uAdd").disabled = false;
  if (ok) { $("uMail").value = $("uName").value = ""; $("uMail").focus(); }
});

/* ---------------- tabs ---------------- */
const TABS = { "#tasks": "tasks", "#calls": "calls", "#users": "users" };
function showTab(tab, push = true) {
  if (tab !== "sites" && $("tab" + tab[0].toUpperCase() + tab.slice(1)).hidden) tab = "sites";
  for (const b of document.querySelectorAll(".tab")) b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
  $("viewSites").hidden = tab !== "sites";
  $("viewTasks").hidden = tab !== "tasks";
  $("viewCalls").hidden = tab !== "calls";
  $("viewUsers").hidden = tab !== "users";
  if (tab === "users") loadUsers();
  if (push) history.replaceState(null, "", tab === "sites" ? location.pathname : "#" + tab);
}
for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => showTab(b.dataset.tab));

/* ---------------- tasks ---------------- */
// Rows come only from public.lumou_hub() (never from the page source). Ticks and notes are saved through
// public.lumou_hub_task_save / lumou_hub_stop_save, which accept members only.
let TASKS = [];
const DAYS = ["ראשון", "שני", "שלישי", "רביעי", "חמישי", "שישי", "שבת"];
function dayTitle(iso) {
  const [y, m, d] = iso.split("-").map(Number), dt = new Date(y, m - 1, d);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((dt - today) / 864e5);
  const rel = diff === 0 ? " · היום" : diff === 1 ? " · מחר" : diff < 0 ? " · עבר" : "";
  return `יום ${DAYS[dt.getDay()]} · ${d}/${m}${rel}`;
}
function say(t) { $("saveLive").textContent = ""; setTimeout(() => ($("saveLive").textContent = t), 30); }

async function saveTask(t, patch, status) {
  Object.assign(t, patch);
  return persist("lumou_hub_task_save", { p_id: t.id, p_done: t.done, p_note: t.note }, status);
}
async function saveStop(s, patch, status) {
  Object.assign(s, patch);
  return persist("lumou_hub_stop_save", { p_id: s.id, p_visited: s.visited, p_note: s.note }, status);
}
// A phone that slept for a while comes back with an expired login: refresh it and try again.
// A save that still fails is kept on this device and sent again later, and a clear banner says so.
const PENDING = "hubPending";
const pendingAll = () => { try { return JSON.parse(localStorage.getItem(PENDING) || "{}"); } catch (e) { return {}; } };
function pendingSet(fn, args, keep) {
  const all = pendingAll(), k = fn + ":" + args.p_id;
  if (keep) all[k] = [fn, args]; else delete all[k];
  try { localStorage.setItem(PENDING, JSON.stringify(all)); } catch (e) {}
}
let LAST_SAVE = 0;   // a data refresh that was under way during a save is thrown away (it holds the old copy)
async function rpcSave(fn, args) {
  LAST_SAVE = Date.now();
  if (MOCK) { if (MOCK.failSave) throw new Error("mock fail"); (MOCK.saves = MOCK.saves || []).push([fn, args]); return MOCK.reply ? MOCK.reply(fn, args) : true; }
  for (let i = 0; i < 2; i++) {
    if (i) await sb.auth.refreshSession();
    else await sb.auth.getSession();
    const { data, error } = await sb.rpc(fn, args);
    if (!error && data) return data;
    // The function is not in the DB yet: a script was not run. Say so, not "no connection".
    if (error && error.code === "PGRST202") { const e = new Error("missing"); e.missing = true; throw e; }
  }
  throw new Error("not saved");
}
function banner(text) {
  const b = $("saveBanner");
  b.textContent = text; b.hidden = !text;
}
async function persist(fn, args, status) {
  status.textContent = "שומר…"; status.className = "save";
  pendingSet(fn, args, true);
  try {
    await rpcSave(fn, args);
    pendingSet(fn, args, false);
    status.textContent = "נשמר ✓"; status.className = "save ok"; say("נשמר");
    if (!Object.keys(pendingAll()).length) banner("");
  } catch (e) {
    status.textContent = "לא נשמר"; status.className = "save err"; say("השמירה נכשלה");
    banner("ההערה לא נשמרה במסד הנתונים (כנראה החיבור התנתק). היא שמורה בטלפון הזה ותישלח שוב אוטומטית. אם ההודעה לא נעלמת, רעננו את הדף.");
  }
}
// Send again what failed earlier on this device, then load fresh data from the DB.
async function flushPending() {
  for (const [fn, args] of Object.values(pendingAll())) {
    try { await rpcSave(fn, args); pendingSet(fn, args, false); } catch (e) { banner("יש הערות שלא נשמרו עדיין. רעננו את הדף כשיש קליטה."); return; }
  }
  banner("");
}
async function refreshData() {
  if (MOCK || ROLE === "viewer" || document.body.dataset.view !== "app" || document.querySelector("dialog[open]")) return;
  await flushPending();
  const t0 = Date.now();
  const { data: res, error } = await sb.rpc("lumou_hub");
  if (error || !res?.member || LAST_SAVE >= t0 || document.querySelector("dialog[open]")) return;
  SITES = Array.isArray(res.sites) ? res.sites : SITES; addAutoSites();
  TASKS = Array.isArray(res.tasks) ? res.tasks : TASKS;
  rerenderTasks();
  loadCalls();
}
// Back to the tab (e.g. after writing on the phone): show what the other device saved.
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refreshData(); });
// A note is a button ("כתוב הערה" or the note itself); clicking it opens a dialog to type the text.
function noteButton(title, value, onSave) {
  const wrap = el("div", "note-cell");
  const btn = el("button", "note-btn"); btn.type = "button";
  const st = el("span", "save"); st.setAttribute("aria-hidden", "true");
  const show = (v) => {
    btn.classList.toggle("empty", !v);
    btn.textContent = v || "כתוב הערה";
    btn.setAttribute("aria-label", (v ? "עריכת הערה: " : "כתיבת הערה: ") + title);
  };
  show(value);
  btn.addEventListener("click", () => openNote(title, value, (v) => { value = v; show(v); onSave(v, st); }, btn));
  wrap.append(btn, st);
  return wrap;
}
let noteCb = null, noteFrom = null;
function openNote(title, value, cb, from) {
  noteCb = cb; noteFrom = from;
  $("noteTitle").textContent = title;
  $("noteText").value = value || "";
  $("noteDlg").showModal();
  $("noteText").focus();
}
$("noteForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const v = $("noteText").value.trim();
  $("noteDlg").close();
  if (noteCb) noteCb(v);
});
$("noteCancel").addEventListener("click", () => $("noteDlg").close());
$("noteDlg").addEventListener("close", () => { if (noteFrom) noteFrom.focus(); noteCb = null; });
function check(id, label, checked, onChange, cls) {
  const lab = el("label", "check " + (cls || ""));
  const cb = el("input"); cb.type = "checkbox"; cb.id = id; cb.checked = !!checked;
  const box = el("span", "box"); box.setAttribute("aria-hidden", "true");
  lab.append(cb, box, el("span", "check-txt", label));
  cb.addEventListener("change", () => onChange(cb.checked));
  return lab;
}

// Status filter: "open" (לביצוע, the default) or "done" (בוצע). Done tasks stay in the DB.
// Each chip turns on and off by itself; both on = every task. At least one stays on.
// Three statuses: לביצוע (open), עתידי (later: put aside), בוצע (done). Any mix of chips can be on.
const STATUS_NAMES = { open: "לביצוע", later: "עתידי", done: "בוצע" };
let STATUS = (() => {
  try {
    const v = localStorage.getItem("hubTaskStatus") || "open";
    const set = new Set((v === "all" ? "open,done" : v).split(",").filter((k) => k in STATUS_NAMES));
    return set.size ? set : new Set(["open"]);
  } catch (e) { return new Set(["open"]); }
})();
const saveStatus = () => { try { localStorage.setItem("hubTaskStatus", [...STATUS].join(",")); } catch (e) {} };
for (const b of document.querySelectorAll("#statusFilter .chip")) b.addEventListener("click", () => {
  const k = b.dataset.status;
  if (STATUS.has(k)) { if (STATUS.size === 1) return; STATUS.delete(k); } else STATUS.add(k);
  saveStatus(); rerenderTasks();
  say("מוצגות משימות: " + [...STATUS].map((k) => STATUS_NAMES[k]).join(", "));
});
// A task may have subtasks (table rows; for a city tour they are the businesses). A task with subtasks is
// done when all of them are done; ticking the task itself ticks all its subtasks (and unticking, unticks).
// Subtasks nest: a subtask may have its own subtasks (parent_id), to any depth, with the same rules.
const allStops = (t) => (Array.isArray(t.stops) ? t.stops : []);
const kids = (t, parentId) => allStops(t).filter((x) => !x.removed && (x.parent_id || null) === (parentId || null));
const liveStops = (t) => kids(t, null);
const subDone = (t, s) => !!s.visited || (kids(t, s.id).length > 0 && kids(t, s.id).every((c) => subDone(t, c)));
const below = (t, s) => kids(t, s.id).flatMap((c) => [c, ...below(t, c)]);
const above = (t, s) => { const out = []; let p = s.parent_id; while (p) { const x = allStops(t).find((y) => y.id === p); if (!x) break; out.push(x); p = x.parent_id; } return out; };
const isTour = (t) => liveStops(t).length > 0;
// Done = marked done, or (with subtasks) every subtask done. A task marked done before it had subtasks stays done.
const isDone = (t) => !!t.done || (isTour(t) && liveStops(t).every((s) => subDone(t, s)));
const liveTasks = () => TASKS.filter((t) => !t.removed);
const statusOf = (t) => (isDone(t) ? "done" : t.later ? "later" : "open");
const matches = (t) => STATUS.has(statusOf(t));
function renderTasks() {
  const all = liveTasks();
  const n = { open: 0, later: 0, done: 0 };
  for (const t of all) n[statusOf(t)]++;
  const open = n.open;
  $("tasksCount").textContent = all.length ? `(${open})` : "";
  $("tasksMsg").hidden = TASKS.length > 0;
  $("tasksMsg").textContent = TASKS.length ? "" : "המשימות עוד לא נטענו: צריך להריץ ב-SQL Editor את הקובץ שבלוח (מבנה המשימות והנתונים). אחרי ההרצה מרעננים את הדף.";
  $("statusFilter").hidden = !TASKS.length;
  for (const b of document.querySelectorAll("#statusFilter .chip")) {
    b.setAttribute("aria-pressed", String(STATUS.has(b.dataset.status)));
    b.textContent = STATUS_NAMES[b.dataset.status] + ` (${n[b.dataset.status]})`;
  }
  const shown = all.filter(matches);
  $("allDoneMsg").hidden = !(all.length && !shown.length);
  $("allDoneMsg").textContent = "אין משימות בסטטוס " + [...STATUS].map((k) => STATUS_NAMES[k]).join(" / ") + ".";
  // One flat list (no day headings); order stays as the DB returns it (day, then sort).
  $("taskDays").replaceChildren(...shown.map(taskCard));
  loadThumbs();
}

function taskCard(t) {
  const art = el("article", "task" + (isDone(t) ? " done" : ""));
  const head = el("div", "task-head");
  const st = el("span", "save"); st.setAttribute("aria-hidden", "true");
  head.append(check("t-" + t.id, t.title, isDone(t), async (v) => {
    art.classList.toggle("done", v);
    // Ticking the task ticks every subtask under it (unticking unticks them). Remember the old state for undo.
    const before = allStops(t).filter((x) => !x.removed).map((x) => [x, !!x.visited]);
    for (const [x, was] of before) if (was !== v) saveStop(x, { visited: v }, el("span"));
    await saveTask(t, { done: v }, st);
    // The task no longer fits the filter: let the tick show for a moment, then hide it, with a way back.
    setTimeout(() => {
      rerenderTasks(); say(v ? "המשימה סומנה כבוצעה" : "המשימה חזרה לביצוע");
      undoBar(`"${t.title}" ${v ? "סומנה כבוצעה" : "חזרה לביצוע"}.`, async () => {
        for (const [x, was] of before) if (was !== v) saveStop(x, { visited: was }, el("span"));
        await saveTask(t, { done: !v }, el("span")); rerenderTasks();
      }, "ביטול");
    }, 700);
  }, "task-check"), st);
  art.append(head);
  const stops = liveStops(t);
  const body = el("div", "task-body"); body.id = "tb-" + t.id;
  {
    // Every task starts collapsed; the arrow beside its name opens it.
    const tg = el("button", "fold-btn");
    tg.type = "button"; tg.setAttribute("aria-controls", body.id);
    const sync = (open) => { tg.setAttribute("aria-expanded", String(open)); tg.setAttribute("aria-label", (open ? "סגירת " : "פתיחת ") + t.title); body.hidden = !open; art.classList.toggle("folded", !open); };
    tg.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    tg.addEventListener("click", () => sync(body.hidden));
    head.querySelector(".task-check").after(tg);
    sync(false);
  }
  const marks = el("span", "sub-marks"); marks.setAttribute("aria-hidden", "true");
  if (t.later && !isDone(t)) marks.append(el("span", "tag tag-later", "עתידי"));
  if (t.tag) marks.append(el("span", "tag", t.tag));
  if (t.note) marks.append(el("span", "sub-mark", "📝"));
  if ((t.photos || []).length) marks.append(el("span", "sub-mark", "📷 " + t.photos.length));
  head.append(marks);
  art.append(body);
  if (t.detail) body.append(el("p", "task-detail", t.detail));
  // A shop (a task with an address or phone): its facts, like on a subtask.
  const facts = el("div", "sub-facts");
  if (t.address) {
    const a = el("a", "stop-link", t.address + (t.city ? ", " + t.city : "") + " ↗");
    a.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([t.title, t.address, t.city].filter(Boolean).join(" "));
    a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", t.title + ", " + t.address + ", בגוגל מפות (נפתח בכרטיסייה חדשה)");
    facts.append(a);
  }
  if (t.phone) { const ph = el("a", "phone", t.phone); ph.href = "tel:" + t.phone.replace(/\D/g, ""); ph.dir = "ltr"; facts.append(ph); }
  if (t.rating != null) facts.append(el("span", "score", "★ " + Number(t.rating).toFixed(1) + (t.reviews != null ? ` · ${t.reviews === 0 ? "אין ביקורות" : t.reviews + " ביקורות"}` : "")));
  if (facts.childNodes.length) body.append(facts);
  const link = safeUrl(t.link);
  if (link) {
    const a = el("a", "btn-line task-link", (t.link_label || "קישור") + " ↗");
    a.href = link; a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", (t.link_label || "קישור") + " (נפתח בכרטיסייה חדשה)");
    body.append(a);
  }
  if (stops.length) {
    const prog = el("p", "progress");
    const mini = el("span", "fold-count"); mini.setAttribute("aria-hidden", "true");
    const upd = () => {
      const n = stops.filter((x) => subDone(t, x)).length;
      prog.textContent = `בוצעו ${n} מתוך ${stops.length}`;
      mini.textContent = `${n}/${stops.length}`;
    };
    upd();
    head.append(mini);
    body.append(prog, subtaskList(t, stops, upd));
  }
  const add = el("button", "btn-line add-stop", "+ הוספת תת-משימה"); add.type = "button";
  add.setAttribute("aria-label", "הוספת תת-משימה ל" + t.title);
  add.addEventListener("click", () => openAdd(t, add));
  body.append(add);
  const tn = el("div", "task-note");
  tn.append(el("span", "task-note-lbl", "הערות למשימה:"), noteButton(t.title, t.note, (v, s2) => saveTask(t, { note: v }, s2)));
  const del = el("button", "del-btn task-del", "מחיקת המשימה"); del.type = "button";
  del.setAttribute("aria-label", "מחיקת המשימה " + t.title);
  del.addEventListener("click", async () => {
    if (!confirm(`למחוק את המשימה "${t.title}"${stops.length ? " ואת כל תתי המשימות שלה" : ""}?`)) return;
    try {
      await rpcSave("lumou_hub_task_remove", { p_id: t.id, p_removed: true });
      t.removed = true; rerenderTasks(); say("המשימה נמחקה");
      undoBar(`"${t.title}" נמחקה.`, async () => {
        await rpcSave("lumou_hub_task_remove", { p_id: t.id, p_removed: false }); t.removed = false; rerenderTasks();
      });
    } catch (e) { banner("המחיקה לא נשמרה (כנראה אין חיבור). נסו שוב."); }
  });
  // Put a task aside for later (עתידי) and back.
  const lat = el("button", "btn-line later-btn", t.later ? "החזרה ללביצוע" : "העברה לעתידי"); lat.type = "button";
  lat.setAttribute("aria-label", (t.later ? "החזרה ללביצוע: " : "העברה לעתידי: ") + t.title);
  lat.addEventListener("click", async () => {
    const v = !t.later;
    try {
      await rpcSave("lumou_hub_task_later", { p_id: t.id, p_later: v });
      t.later = v; rerenderTasks(); say(v ? "המשימה הועברה לעתידי" : "המשימה חזרה ללביצוע");
      undoBar(`"${t.title}" ${v ? "הועברה לעתידי" : "חזרה ללביצוע"}.`, async () => {
        await rpcSave("lumou_hub_task_later", { p_id: t.id, p_later: !v }); t.later = !v; rerenderTasks();
      }, "ביטול");
    } catch (e) { banner(e.missing ? "הסטטוס 'עתידי' עוד לא הופעל במסד הנתונים: צריך להריץ את הסקריפט ב-SQL Editor ולרענן." : "השינוי לא נשמר (כנראה אין חיבור). נסו שוב."); }
  });
  const foot = el("div", "task-foot"); foot.append(tn, photoCell(t, "task"), lat, editButton(t, "task", "עריכת המשימה"), del);
  body.append(foot);
  return art;
}
// Re-draw the tasks, keeping open the tours that were open.
function rerenderTasks() {
  const open = [...document.querySelectorAll("#taskDays .task-head > .fold-btn[aria-expanded=true]")].map((b) => b.getAttribute("aria-controls"));
  renderTasks();
  for (const id of open) document.querySelector(`#taskDays .task-head > .fold-btn[aria-controls="${id}"]`)?.click();
}
function renderCount() { $("tasksCount").textContent = `(${liveTasks().filter((t) => statusOf(t) === "open").length})`; }

// Each subtask (for a tour: each business) is its own row: a tick, its name, and an arrow that opens it
// with everything else (details, address, phone, rating, note, photos, delete).
const ARROW = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const OPEN_SUBS = new Set();   // subtasks left open survive a re-draw
function subtaskList(t, stops, upd, ofName) {
  const city = (t.title.split("·").pop() || "").trim();
  const ul = el("ul", "subtasks");
  ul.setAttribute("aria-label", "תתי משימות של: " + (ofName || t.title));
  ul.append(...stops.map((s) => subtaskItem(s, city, upd, t)));
  return ul;
}
// Tick or untick a subtask: its own subtasks follow; unticking also unticks the ones above it and the task.
async function setSub(t, s, v, st) {
  const snap = [...allStops(t).map((x) => [x, !!x.visited]), [t, !!t.done]];
  const was = isDone(t);
  for (const x of [s, ...below(t, s)]) if (!!x.visited !== v) await saveStop(x, { visited: v }, x === s ? st : el("span"));
  if (!v) {
    for (const x of above(t, s)) if (x.visited) await saveStop(x, { visited: false }, el("span"));
    if (t.done) await saveTask(t, { done: false }, el("span"));
  }
  const now = isDone(t);
  if (now !== was && !t.done && now) saveTask(t, { done: true }, el("span"));
  const restore = async () => {
    for (const [x, old] of snap) {
      if (x === t) { if (!!t.done !== old) await saveTask(t, { done: old }, el("span")); }
      else if (!!x.visited !== old) await saveStop(x, { visited: old }, el("span"));
    }
    rerenderTasks();
  };
  if (now === was) { rerenderTasks(); return; }
  // The task changes status, and moves to that list: show the tick for a moment, then move it, with a way back.
  setTimeout(() => {
    rerenderTasks(); say(now ? "המשימה בוצעה" : "המשימה חזרה לביצוע");
    undoBar(`"${t.title}" ${now ? "בוצעה" : "חזרה לביצוע"}.`, restore, "ביטול");
  }, 700);
}
function subtaskItem(s, city, upd, t) {
  const done = subDone(t, s);
  const li = el("li", "subtask" + (done ? " visited" : ""));
  const head = el("div", "sub-head");
  const st = el("span", "save"); st.setAttribute("aria-hidden", "true");
  // The tick is only the box; the name (and the arrow beside it) opens the subtask.
  const lab = el("label", "check sub-check");
  const cb = el("input"); cb.type = "checkbox"; cb.className = "visit-cb"; cb.checked = done;
  cb.setAttribute("aria-label", "בוצע: " + s.name);
  const box = el("span", "box"); box.setAttribute("aria-hidden", "true");
  lab.append(cb, box);
  const nameBtn = el("button", "sub-name"); nameBtn.type = "button";
  nameBtn.append(el("span", "check-txt", s.name));
  cb.addEventListener("change", () => { li.classList.toggle("visited", cb.checked); setSub(t, s, cb.checked, st); });
  const marks = el("span", "sub-marks"); marks.setAttribute("aria-hidden", "true");
  if (s.tag) marks.append(el("span", "tag", s.tag));
  if (s.note) marks.append(el("span", "sub-mark", "📝"));
  if ((s.photos || []).length) marks.append(el("span", "sub-mark", "📷 " + s.photos.length));
  const ch = kids(t, s.id);
  if (ch.length) marks.append(el("span", "sub-mark sub-count", `${ch.filter((c) => subDone(t, c)).length}/${ch.length}`));
  const body = el("div", "sub-body"); body.id = "sb-" + s.id;
  const tg = el("button", "fold-btn sub-fold"); tg.type = "button"; tg.innerHTML = ARROW;
  tg.setAttribute("aria-controls", body.id);
  const sync = (open) => {
    tg.setAttribute("aria-expanded", String(open)); nameBtn.setAttribute("aria-expanded", String(open));
    tg.setAttribute("aria-label", (open ? "סגירת " : "פתיחת ") + s.name);
    body.hidden = !open; li.classList.toggle("open", open);
    if (open) OPEN_SUBS.add(s.id); else OPEN_SUBS.delete(s.id);
  };
  tg.addEventListener("click", () => sync(body.hidden));
  nameBtn.setAttribute("aria-controls", body.id);
  nameBtn.addEventListener("click", () => sync(body.hidden));
  
  head.append(lab, nameBtn, tg, marks, st);

  // Inside: details, then the business facts that exist, note, photos, delete.
  if (s.info) body.append(el("p", "sub-info", s.info));
  const facts = el("div", "sub-facts");
  if (s.address) {
    const a = el("a", "stop-link", s.address + (city ? ", " + city : "") + " ↗");
    a.href = "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent([s.name, s.address, city].filter(Boolean).join(" "));
    a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", s.name + ", " + s.address + ", בגוגל מפות (נפתח בכרטיסייה חדשה)");
    facts.append(a);
  }
  if (s.phone) { const ph = el("a", "phone", s.phone); ph.href = "tel:" + s.phone.replace(/\D/g, ""); ph.dir = "ltr"; facts.append(ph); }
  if (s.rating != null) facts.append(el("span", "score", "★ " + Number(s.rating).toFixed(1) + (s.reviews != null ? ` · ${s.reviews === 0 ? "אין ביקורות" : s.reviews + " ביקורות"}` : "")));
  if (facts.childNodes.length) body.append(facts);
  const note = el("div", "task-note");
  note.append(el("span", "task-note-lbl", "הערה:"), noteButton(s.name, s.note, (v, s2) => saveStop(s, { note: v }, s2)));
  if (ch.length) body.append(subtaskList(t, ch, upd, s.name));
  const addSub = el("button", "btn-line add-stop add-sub", "+ תת-משימה ל" + s.name); addSub.type = "button";
  addSub.addEventListener("click", () => openAdd(t, addSub, s));
  const tools = el("div", "sub-tools"); tools.append(photoCell(s), editButton(s, "stop", "עריכה"), removeButton(s, t));
  body.append(addSub, note, tools);
  sync(OPEN_SUBS.has(s.id));
  li.append(head, body);
  return li;
}

/* ---------------- add / delete a business ---------------- */
let addTask = null, addFrom = null, addParent = null, addEdit = null;
function openAdd(t, from, parent) {
  addTask = t; addFrom = from; addParent = parent || null; addEdit = null;
  $("addTitle").textContent = "הוספת תת-משימה · " + (parent ? parent.name : t.title);
  $("addSubmit").textContent = "הוספה"; $("addNameLbl").textContent = "מה צריך לעשות, או שם העסק (חובה)";
  for (const id of ["addName", "addAddress", "addPhone", "addInfo"]) $(id).value = "";
  $("addMsg").textContent = "";
  $("addDlg").showModal();
  $("addName").focus();
}
// Edit a task's or a subtask's name and details, in the same form.
function openEdit(obj, kind, from) {
  addEdit = { obj, kind }; addFrom = from;
  const name = kind === "task" ? obj.title : obj.name;
  $("addTitle").textContent = (kind === "task" ? "עריכת המשימה · " : "עריכת תת-המשימה · ") + name;
  $("addSubmit").textContent = "שמירה"; $("addNameLbl").textContent = (kind === "task" ? "שם המשימה" : "שם תת-המשימה") + " (חובה)";
  $("addName").value = name || ""; $("addAddress").value = obj.address || ""; $("addPhone").value = obj.phone || "";
  $("addInfo").value = (kind === "task" ? obj.detail : obj.info) || "";
  $("addMsg").textContent = "";
  $("addDlg").showModal(); $("addName").focus(); $("addName").select();
}
function editButton(obj, kind, label) {
  const b = el("button", "btn-line edit-btn", label); b.type = "button";
  b.setAttribute("aria-label", label + ": " + (kind === "task" ? obj.title : obj.name));
  b.addEventListener("click", () => openEdit(obj, kind, b));
  return b;
}
async function saveEdit() {
  const { obj, kind } = addEdit;
  const name = $("addName").value.trim();
  if (!name) { $("addMsg").textContent = "השם לא יכול להיות ריק."; $("addName").focus(); return; }
  const f = { address: $("addAddress").value.trim() || null, phone: $("addPhone").value.trim() || null };
  const info = $("addInfo").value.trim() || null;
  $("addMsg").textContent = "שומר…";
  try {
    const r = kind === "task"
      ? await rpcSave("lumou_hub_task_edit", { p_id: obj.id, p_title: name, p_detail: info || "", p_address: f.address || "", p_phone: f.phone || "" })
      : await rpcSave("lumou_hub_stop_edit", { p_id: obj.id, p_name: name, p_info: info || "", p_address: f.address || "", p_phone: f.phone || "" });
    if (!r) throw new Error("not saved");
    const cur = kind === "task" ? TASKS.find((x) => x.id === obj.id) : TASKS.flatMap(allStops).find((x) => x.id === obj.id);
    const patch = Object.assign({}, f, kind === "task" ? { title: name, detail: info } : { name, info });
    for (const o of new Set([obj, cur].filter(Boolean))) Object.assign(o, patch);
    if (kind !== "task") OPEN_SUBS.add(obj.id);
    $("addDlg").close(); addFrom = null;
    rerenderTasks(); say("נשמר");
  } catch (err) { $("addMsg").textContent = err.missing ? "העריכה עוד לא הופעלה במסד הנתונים: צריך להריץ את הסקריפט ב-SQL Editor (run-now-9) ולרענן." : "השמירה נכשלה (כנראה אין חיבור). נסו שוב."; }
}
$("addForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (addEdit) return saveEdit();
  const name = $("addName").value.trim();
  if (!name) { $("addMsg").textContent = "צריך לכתוב מה התת-משימה."; $("addName").focus(); return; }
  $("addMsg").textContent = "מוסיף…";
  try {
    const row = await rpcSave("lumou_hub_stop_add", { p_task_id: addTask.id, p_name: name, p_address: $("addAddress").value,
      p_phone: $("addPhone").value, p_info: $("addInfo").value, p_parent_id: addParent ? addParent.id : null });
    if (!Array.isArray(addTask.stops)) addTask.stops = [];
    addTask.stops.push(typeof row === "object" ? row : { id: "m-" + Date.now(), parent_id: addParent ? addParent.id : null, name, address: $("addAddress").value.trim(),
      phone: $("addPhone").value.trim(), info: $("addInfo").value.trim(), tag: null, note: "", photos: [] });
    // Adding under a subtask un-does it (and the ones above it, and the task): there is new work.
    if (addParent) { for (const x of [addParent, ...above(addTask, addParent)]) if (x.visited) saveStop(x, { visited: false }, el("span")); OPEN_SUBS.add(addParent.id); }
    if (addTask.done) saveTask(addTask, { done: false }, el("span"));
    $("addDlg").close();
    rerenderTasks(); say("התת-משימה נוספה");
    document.querySelector(`#taskDays .fold-btn[aria-controls="tb-${addTask.id}"][aria-expanded=false]`)?.click();
  } catch (err) {
    $("addMsg").textContent = "ההוספה נכשלה (כנראה אין חיבור). נסו שוב.";
  }
});
$("addCancel").addEventListener("click", () => $("addDlg").close());

/* ---------------- new task ---------------- */
$("newTaskBtn").addEventListener("click", () => {
  $("ntTitle").value = ""; $("ntDetail").value = ""; $("ntMsg").textContent = "";
  $("taskDlg").showModal(); $("ntTitle").focus();
});
$("ntCancel").addEventListener("click", () => $("taskDlg").close());
$("taskDlg").addEventListener("close", () => $("newTaskBtn").focus());
$("taskForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = $("ntTitle").value.trim();
  if (!title) { $("ntMsg").textContent = "צריך לכתוב את שם המשימה."; $("ntTitle").focus(); return; }
  $("ntMsg").textContent = "מוסיף…";
  try {
    const row = await rpcSave("lumou_hub_task_add", { p_title: title, p_detail: $("ntDetail").value });
    TASKS.push(typeof row === "object" ? row : { id: "m-" + Date.now(), day: "2026-12-13", title, detail: $("ntDetail").value.trim(), done: false, note: "", stops: [] });
    $("taskDlg").close();
    if (!STATUS.has("open")) { STATUS.add("open"); saveStatus(); }
    rerenderTasks(); say("המשימה נוספה");
  } catch (err) { $("ntMsg").textContent = "ההוספה נכשלה (כנראה אין חיבור). נסו שוב."; }
});
$("addDlg").addEventListener("close", () => { if (addFrom?.isConnected) addFrom.focus(); });

function removeButton(s, t) {
  const b = el("button", "del-btn", "מחיקה"); b.type = "button";
  b.setAttribute("aria-label", "מחיקת " + s.name + " מהרשימה");
  b.addEventListener("click", async () => {
    if (!confirm(`למחוק את "${s.name}" מהרשימה?`)) return;
    try {
      await rpcSave("lumou_hub_stop_remove", { p_id: s.id, p_removed: true });
      s.removed = true; rerenderTasks(); say(s.name + " נמחק");
      undoBar(`"${s.name}" נמחק מהרשימה.`, async () => {
        await rpcSave("lumou_hub_stop_remove", { p_id: s.id, p_removed: false });
        s.removed = false; rerenderTasks(); say(s.name + " חזר");
      });
    } catch (err) { banner("המחיקה לא נשמרה (כנראה אין חיבור). נסו שוב."); }
  });
  return b;
}
function undoBar(text, undo, label = "ביטול המחיקה") {
  const bar = $("undoBar");
  bar.replaceChildren(el("span", null, text));
  const u = el("button", "btn-line", label); u.type = "button";
  u.addEventListener("click", async () => { bar.hidden = true; try { await undo(); } catch (e) { banner("השחזור נכשל. נסו שוב."); } });
  bar.append(u); bar.hidden = false;
  clearTimeout(undoBar.t); undoBar.t = setTimeout(() => (bar.hidden = true), 12000);
}

/* ---------------- photos ---------------- */
// Private bucket "lumou-hub": members only, shown through signed links that expire after an hour.
const BUCKET = "lumou-hub", URLS = {};
const PHOTO_RPC = { stop: "lumou_hub_stop_photo", task: "lumou_hub_task_photo" };
function photoCell(s, kind = "stop") {
  const wrap = el("div", "photo-cell");
  const list = el("div", "thumbs");
  for (const path of s.photos || []) {
    const fig = el("div", "thumb");
    const a = el("a"); a.target = "_blank"; a.rel = "noopener"; a.dataset.path = path;
    a.setAttribute("aria-label", "תמונה של " + s.name + " (נפתחת בכרטיסייה חדשה)");
    const img = el("img"); img.alt = ""; img.dataset.path = path; img.loading = "lazy";
    if (URLS[path]) { img.src = URLS[path]; a.href = URLS[path]; }
    a.append(img);
    const x = el("button", "thumb-del", "×"); x.type = "button";
    x.setAttribute("aria-label", "מחיקת התמונה של " + s.name);
    x.addEventListener("click", async () => {
      if (!confirm("למחוק את התמונה?")) return;
      try {
        await rpcSave(PHOTO_RPC[kind], { p_id: s.id, p_path: path, p_add: false });
        s.photos = s.photos.filter((q) => q !== path);
        if (sb) sb.storage.from(BUCKET).remove([path]);
        rerenderTasks();
      } catch (e) { banner("מחיקת התמונה נכשלה. נסו שוב."); }
    });
    fig.append(a, x); list.append(fig);
  }
  const lab = el("label", "photo-add");
  const inp = el("input"); inp.type = "file"; inp.accept = "image/*"; inp.multiple = true; inp.className = "sr";
  inp.setAttribute("aria-label", "הוספת תמונה ל" + s.name);
  const st = el("span", "save"); st.setAttribute("aria-live", "polite");
  lab.append(inp, el("span", null, "📷 הוספת תמונה"));
  inp.addEventListener("change", async () => {
    const files = [...inp.files]; inp.value = "";
    for (const f of files) {
      st.textContent = "מעלה…"; st.className = "save";
      try { await uploadPhoto(s, f, kind); st.textContent = "עלתה ✓"; st.className = "save ok"; }
      catch (e) { st.textContent = "לא עלתה"; st.className = "save err"; banner("התמונה לא עלתה (כנראה אין קליטה). נסו שוב."); return; }
    }
    rerenderTasks(); say("התמונה עלתה");
  });
  wrap.append(list, lab, st);
  return wrap;
}
// Shrink to 1600px JPEG; drawing on a canvas also drops the EXIF data (GPS location, phone model).
async function shrink(file) {
  let src;
  try { src = await createImageBitmap(file, { imageOrientation: "from-image" }); }
  catch (e) {
    src = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = URL.createObjectURL(file); });
  }
  const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight, k = Math.min(1, 1600 / Math.max(w0, h0));
  const c = document.createElement("canvas"); c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
  c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
  return new Promise((ok, bad) => c.toBlob((b) => (b ? ok(b) : bad(new Error("encode"))), "image/jpeg", 0.82));
}
async function uploadPhoto(s, file, kind = "stop") {
  const blob = await shrink(file);
  const path = `stops/${s.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
  if (MOCK) { (MOCK.saves = MOCK.saves || []).push(["upload", path, blob.size]); URLS[path] = URL.createObjectURL(blob); }
  else {
    await sb.auth.getSession();
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
    if (error) throw error;
  }
  await rpcSave(PHOTO_RPC[kind], { p_id: s.id, p_path: path, p_add: true });
  s.photos = [...(s.photos || []), path];
}
async function loadThumbs() {
  const need = [...new Set([...document.querySelectorAll("#taskDays img[data-path]")].map((i) => i.dataset.path))].filter((p) => !URLS[p]);
  if (need.length && sb) {
    const { data } = await sb.storage.from(BUCKET).createSignedUrls(need, 3600);
    for (const d of data || []) if (d.signedUrl) URLS[d.path] = d.signedUrl;
  }
  for (const img of document.querySelectorAll("#taskDays img[data-path]")) {
    const u = URLS[img.dataset.path]; if (u) { img.src = u; img.parentElement.href = u; }
  }
}

/* ---------------- call summaries ---------------- */
// Rows come only from public.lumou_hub_calls() (never from the page source). The note is saved through
// public.lumou_hub_call_save, which accepts members only.
let CALLS = [];
async function loadCalls() {
  const { data, error } = await sb.rpc("lumou_hub_calls");
  CALLS = !error && Array.isArray(data) ? data : [];
  renderCalls(error ? "err" : "");
}
function renderCalls(state = "") {
  $("callsCount").textContent = CALLS.length ? `(${CALLS.length})` : "";
  $("callsMsg").hidden = CALLS.length > 0;
  $("callsMsg").textContent = CALLS.length ? "" : state === "err"
    ? "סיכומי השיחות עוד לא נטענו: צריך להריץ ב-SQL Editor את הקובץ שבלוח. אחרי ההרצה מרעננים את הדף."
    : "אין עדיין סיכומי שיחות.";
  $("callList").replaceChildren(...CALLS.map(callCard));
}
function fmtDate(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return `${d}/${m}/${y}`;
}
function callCard(c) {
  const art = el("article", "task call folded");
  const head = el("div", "task-head");
  const body = el("div", "task-body"); body.id = "cb-" + c.id; body.hidden = true;
  const tg = el("button", "fold-btn");
  tg.type = "button"; tg.setAttribute("aria-controls", body.id);
  tg.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const title = el("h2", "call-title");
  const tbtn = el("button", "call-name", c.company); tbtn.type = "button"; tbtn.setAttribute("aria-controls", body.id);
  title.append(tbtn);
  const sync = (open) => {
    for (const b of [tg, tbtn]) b.setAttribute("aria-expanded", String(open));
    tg.setAttribute("aria-label", (open ? "סגירת " : "פתיחת ") + "הסיכום: " + c.company);
    body.hidden = !open; art.classList.toggle("folded", !open);
  };
  tg.addEventListener("click", () => sync(body.hidden));
  tbtn.addEventListener("click", () => sync(body.hidden));
  sync(false);
  const meta = el("p", "call-meta");
  meta.append(el("span", null, fmtDate(c.call_date)));
  if (c.contact) meta.append(el("span", null, c.contact));
  if (c.phone) { const a = el("a", "phone", c.phone); a.href = "tel:" + c.phone.replace(/\D/g, ""); a.dir = "ltr"; meta.append(a); }
  const titles = el("div", "call-heads"); titles.append(title, meta);
  if (c.headline) titles.append(el("p", "call-line", c.headline));
  head.append(tg, titles);
  art.append(head, body);

  const facts = el("div", "call-facts");
  if (c.caller) facts.append(el("span", "tag", "מי התקשר: " + c.caller));
  const site = safeUrl(c.website);
  if (site) {
    const a = el("a", "btn-line task-link", "האתר שלהם ↗");
    a.href = site; a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", "האתר של " + c.company + " (נפתח בכרטיסייה חדשה)");
    facts.append(a);
  }
  if (facts.childNodes.length) body.append(facts);
  for (const s of Array.isArray(c.sections) ? c.sections : []) {
    const sec = el("section", "call-sec");
    sec.append(el("h3", null, s.title || ""));
    const ul = el("ul");
    for (const it of Array.isArray(s.items) ? s.items : []) ul.append(el("li", null, it));
    sec.append(ul);
    body.append(sec);
  }
  const links = (Array.isArray(c.links) ? c.links : []).filter((l) => safeUrl(l.url));
  if (links.length) {
    const sec = el("section", "call-sec");
    sec.append(el("h3", null, "אתרים שהם שלחו (תיק עבודות)"));
    const ul = el("ul", "call-links");
    for (const l of links) {
      const a = el("a", "stop-link", l.label || l.url);
      a.href = l.url; a.target = "_blank"; a.rel = "noopener";
      a.setAttribute("aria-label", (l.label || l.url) + " (נפתח בכרטיסייה חדשה)");
      const li = el("li"); li.append(a); ul.append(li);
    }
    sec.append(ul);
    body.append(sec);
  }
  const tn = el("div", "task-note");
  tn.append(el("span", "task-note-lbl", "הערות שלנו:"), noteButton(c.company, c.note, (v, st) => {
    c.note = v;
    persist("lumou_hub_call_save", { p_id: c.id, p_note: v }, st);
  }));
  body.append(tn);
  return art;
}

/* ---------------- motion control ---------------- */
function syncMotion() {
  const on = motionOn();
  $("motionBtn").setAttribute("aria-pressed", String(!on));
  $("motionLbl").textContent = on ? "עצירת אנימציות" : "הפעלת אנימציות";
  $("motionBtn").title = $("motionLbl").textContent;
  $("motionBtn").querySelector("path").setAttribute("d", on ? "M7 5h3v14H7zM14 5h3v14h-3z" : "M8 5v14l11-7z");
}
$("motionBtn").addEventListener("click", () => {
  root.dataset.motion = motionOn() ? "off" : "on";
  try { localStorage.setItem("siteMotion", root.dataset.motion); } catch (e) {}
  syncMotion();
  syncClips(); scrollThread();
  if (motionOn()) stars.play();
});
syncMotion();

/* ---------------- cursor glow ---------------- */
addEventListener("pointermove", (e) => {
  if (!motionOn()) return;
  $("glow").style.left = e.clientX + "px";
  $("glow").style.top = e.clientY + "px";
}, { passive: true });

/* ---------------- starfield / constellation ---------------- */
const stars = (() => {
  const c = $("stars"), ctx = c.getContext("2d");
  let w, h, dpr, pts = [], mouse = { x: -999, y: -999 }, raf = 0;
  function size() {
    dpr = Math.min(2, devicePixelRatio || 1);
    w = c.clientWidth; h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(140, (w * h) / 11000));
    pts = Array.from({ length: n }, () => ({
      x: Math.random() * w, y: Math.random() * h,
      vx: (Math.random() - 0.5) * 0.12, vy: (Math.random() - 0.5) * 0.12,
      r: Math.random() * 1.3 + 0.3, p: Math.random() * Math.PI * 2,
      hue: Math.random() < 0.5 ? "120,210,255" : "170,150,255",
    }));
    draw(0, true);
  }
  function draw(t, still) {
    ctx.clearRect(0, 0, w, h);
    for (const s of pts) {
      if (!still) { s.x = (s.x + s.vx + w) % w; s.y = (s.y + s.vy + h) % h; }
      const a = 0.35 + 0.45 * Math.sin(t / 900 + s.p) ** 2;
      ctx.fillStyle = `rgba(${s.hue},${a})`;
      ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, 6.283); ctx.fill();
    }
    if (still) return;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], da = Math.hypot(a.x - mouse.x, a.y - mouse.y);
      if (da > 190) continue;
      for (let j = i + 1; j < pts.length; j++) {
        const b = pts[j], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 110) {
          ctx.strokeStyle = `rgba(120,170,255,${(1 - d / 110) * (1 - da / 190) * 0.7})`;
          ctx.lineWidth = 0.7;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
    }
  }
  function loop(t) {
    if (!motionOn() || document.hidden) { raf = 0; return; }
    draw(t, false);
    raf = requestAnimationFrame(loop);
  }
  function play() { if (!raf && motionOn()) raf = requestAnimationFrame(loop); }
  addEventListener("resize", size);
  addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; }, { passive: true });
  document.addEventListener("visibilitychange", play);
  size(); play();
  return { play };
})();

start().catch(() => gate("משהו השתבש. נסו לרענן."));
