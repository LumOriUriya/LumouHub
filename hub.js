// LumOU Hub: a chapter film of our sites, public, plus a private team area.
// The public page shows only what is already public in this repo: the nightly screenshots and clips (shots/)
// and sector names. Site names, links, admin buttons, tasks and calls come only after Google sign-in, from
// public.lumou_hub() in "LumOU DB", which returns them to a verified Gmail account on lumou_hub.members.
"use strict";

const DB = {
  url: "https://hjlxuihsfsmnypzvrpwr.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhqbHh1aWhzZnNtbnlwenZycHdyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMTUwMjMsImV4cCI6MjExMTg5MTAyM30.Y1mDdNGX3MtqXDED7kO2zLrP9juIHU2zxB2YaG1a4V4",
};
const $ = (id) => document.getElementById(id);
const I18N = window.I18N;
const tr = (k, v) => I18N.t(k, v);

/* ---------------- stay up to date ---------------- */
// GitHub Pages lets browsers keep the page up to 10 minutes. version.json is fetched fresh: when it is newer
// than this file, reload once (when the page opens and whenever it comes back to the screen).
const BUILD = 30;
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
const simpleOn = () => root.dataset.simple === "on";
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeOut = (x) => 1 - Math.pow(1 - x, 3);
const easeIn = (x) => x * x * x;

/* ---------------- auth ---------------- */
// Local tests inject window.__HUB_MOCK__ = { email, sites, tasks, calls } and never reach Supabase.
const MOCK = window.__HUB_MOCK__ || null;
const sb = MOCK ? null : window.supabase.createClient(DB.url, DB.key, { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true } });
let MEMBER = false;

function setView(v) {
  document.body.dataset.view = v;
  MEMBER = v === "member";
  $("memberTabs").hidden = !MEMBER;
  $("me").hidden = !MEMBER;
  $("toolbox").hidden = !MEMBER;
  if (!MEMBER) { $("viewTasks").hidden = true; $("viewCalls").hidden = true; $("viewSites").hidden = false; }
}
let msgTimer = 0;
function gate(msg = "") {
  $("loginMsg").textContent = msg;
  clearTimeout(msgTimer);
  if (msg) msgTimer = setTimeout(() => ($("loginMsg").textContent = ""), 9000);
  setView("public");
  SITES = [];
  buildDemos(); renderAll();
}

async function start() {
  if (MOCK) return MOCK.email ? enter({ email: MOCK.email, user_metadata: MOCK.meta || {} }, { member: true, name: MOCK.name || "LumOU", sites: MOCK.sites, tasks: MOCK.tasks, calls: MOCK.calls }) : gate();

  const { data } = await sb.auth.getSession();
  const user = data.session?.user;
  if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
  if (!user) return gate();

  const email = (user.email || "").toLowerCase();
  if (!email.endsWith("@gmail.com")) {
    await sb.auth.signOut();
    return gate(tr("notGmail", { email }));
  }
  const { data: res, error } = await sb.rpc("lumou_hub");
  if (error) return gate(tr("notSetup"));
  if (!res?.member) {
    await sb.auth.signOut();
    return gate(tr("notMember", { email }) + (res?.reason ? ` (${res.reason})` : ""));
  }
  enter(user, res);
}

async function signIn() {
  if (MOCK) return;
  $("loginMsg").textContent = "";
  const { error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } },
  });
  if (error) $("loginMsg").textContent = tr("loginFailed", { msg: error.message });
}
$("googleBtn").addEventListener("click", signIn);
$("teamBtn").addEventListener("click", signIn);
$("logoutBtn").addEventListener("click", async () => {
  if (sb) await sb.auth.signOut();
  $("taskDays").replaceChildren();
  $("callList").replaceChildren();
  CALLS = [];
  history.replaceState(null, "", location.pathname);
  gate(tr("loggedOut"));
});

/* ---------------- data ---------------- */
const safeUrl = (u) => (typeof u === "string" && /^https:\/\//.test(u) ? u : null);
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let SITES = [];
let SHOTS = {};   // repo -> {v, s, m, clip, clipM, clipMp4, clipMMp4} from shots/manifest.json (old format: repo -> "hash")
const shotsReady = fetch("shots/manifest.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : {})).then((m) => (SHOTS = m || {})).catch(() => {});
const man = (repo) => { const e = repo && SHOTS[repo]; return typeof e === "string" ? { v: e } : (e || {}); };

// Redirect hubs and sites Uriya asked to keep off the hub (JewelsSimplePOC, 2026-12-17).
const NOT_SITES = new Set(["JewelsPOC", "JewelsSimplePOC"]);
// Public sector of each public repo (repo names are public: they are the screenshot file names).
// After sign-in, lumou_hub.sites.sector wins.
const SECTOR_OF = {
  JewelsPrestigiousPOC: "jewelry", PatisseriePOC: "patisserie", BakeryTeIyzhak: "bakery", TabunHatzoani: "bakery",
  SimioniYad2: "secondhand", KolboHomePOC: "homestore", MeridianPOC: "realestate", SolennePOC: "perfume",
  OrvanePOC: "watches", ElaraPOC: "fashion", NocturnePOC: "carrental", OttaviaPOC: "restaurant", NovePOC: "cafe",
  AlbaPOC: "dental",
};
const ORDER = Object.keys(SECTOR_OF);
const GRP_SECTOR = { "תכשיטים": "jewelry", "קונדיטוריה": "patisserie", "מאפייה": "bakery", "נדל״ן": "realestate", "בשמים": "perfume",
  "שעונים": "watches", "אופנה": "fashion", "מסעדות": "restaurant", "בתי קפה": "cafe", "כלים": "tools", "חדשים": "new" };
const repoOf = (u) => (String(u || "").match(/^https:\/\/lumoriuriya\.github\.io\/([A-Za-z0-9._-]+)\//) || [])[1];

// Every public site in the org shows even before anyone adds its row to the DB: the nightly screenshot job
// lists them in shots/manifest.json. A DB row (title, sector, admin link) replaces the auto entry.
function addAutoSites() {
  for (let i = SITES.length - 1; i >= 0; i--) if (NOT_SITES.has(repoOf(SITES[i].url))) SITES.splice(i, 1);
  const known = new Set(SITES.map((s) => repoOf(s.url)).filter(Boolean));
  for (const repo of Object.keys(SHOTS).sort()) {
    if (known.has(repo) || NOT_SITES.has(repo)) continue;
    SITES.push({ id: "auto-" + repo, grp: "חדשים", title: repo, subtitle: "נוסף אוטומטית מהארגון",
      url: `https://lumoriuriya.github.io/${repo}/`, status: "POC", auto: true });
  }
}

let DEMOS = [];   // what the portfolio shows (public: screenshot + sector; member: + title, links, admin)
function buildDemos() {
  const L = I18N.lang;
  if (MEMBER) {
    DEMOS = SITES.map((s) => {
      const repo = repoOf(s.url);
      const ti = s.title_i18n && s.title_i18n[L], si = s.subtitle_i18n && s.subtitle_i18n[L];
      return {
        id: String(s.id), repo, sector: s.sector || SECTOR_OF[repo] || GRP_SECTOR[s.grp] || (s.auto ? "new" : "new"),
        title: ti || s.title, titleHe: !ti && L !== "he", sub: si || s.subtitle || "", subHe: !si && L !== "he",
        url: safeUrl(s.url), admin: safeUrl(s.admin_url), status: s.status || "POC", image: safeUrl(s.image), auto: !!s.auto,
      };
    });
  } else {
    DEMOS = Object.keys(SHOTS).filter((r) => !NOT_SITES.has(r) && /^[A-Za-z0-9._-]+$/.test(r))
      .sort((a, b) => ((ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99)) || a.localeCompare(b))
      .map((r) => ({ id: r, repo: r, sector: SECTOR_OF[r] || "new" }));
  }
}
const nameOf = (d) => (MEMBER ? d.title : tr("demoIn", { s: I18N.sector(d.sector) }));
function shotSrc(d, kind) {
  const e = man(d.repo);
  if (kind === "m") {
    if (!e.m) return null;
    return { src: `shots/${d.repo}-m-s.webp?v=${e.m}`, srcset: `shots/${d.repo}-m-s.webp?v=${e.m} 1080w, shots/${d.repo}-m.webp?v=${e.m} 3840w` };
  }
  if (e.v) {
    const big = `shots/${d.repo}.webp?v=${e.v}`;
    return e.s ? { src: `shots/${d.repo}-s.webp?v=${e.v}`, srcset: `shots/${d.repo}-s.webp?v=${e.v} 1600w, ${big} 3840w` } : { src: big, srcset: "" };
  }
  return d.image ? { src: d.image, srcset: "" } : null;
}
function clipSrc(d, mobile) {
  const e = man(d.repo), k = mobile ? "clipM" : "clip";
  if (!e[k]) return null;
  const base = `shots/clips/${d.repo}${mobile ? "-m" : ""}`;
  return { webm: `${base}.webm?v=${e[k]}`, mp4: e[k + "Mp4"] ? `${base}.mp4?v=${e[k]}` : null };
}
function setVideo(v, c) {
  v.replaceChildren();
  if (!c) { v.removeAttribute("src"); return; }
  for (const [src, type] of [[c.webm, "video/webm"], [c.mp4, "video/mp4"]]) {
    if (!src) continue;
    const s = document.createElement("source"); s.src = src; s.type = type; v.append(s);
  }
  v.load();
}
function imgFor(d, kind, alt, sizes) {
  const s = shotSrc(d, kind);
  const im = el("img");
  im.alt = alt; im.decoding = "async";
  if (s) { im.src = s.src; if (s.srcset) { im.srcset = s.srcset; im.sizes = sizes; } }
  im.onerror = () => {
    // screenshot missing: the DB image, then the initials
    if (d.image && im.src.indexOf(d.image) < 0) { im.removeAttribute("srcset"); im.src = d.image; }
    else im.replaceWith(Object.assign(el("span", "mono", (d.title || d.repo || "L").slice(0, 1)), { ariaHidden: "true" }));
  };
  return im;
}

/* ---------------- members ---------------- */
function enter(user, res) {
  const meta = user.user_metadata || {};
  $("meMail").textContent = user.email || "";
  const av = safeUrl(meta.avatar_url || meta.picture);
  if (av) { $("avatar").src = av; $("avatar").referrerPolicy = "no-referrer"; $("avatar").hidden = false; }
  $("loginMsg").textContent = "";
  setView("member");
  SITES = Array.isArray(res.sites) ? res.sites : [];
  shotsReady.then(() => { addAutoSites(); buildDemos(); renderAll(); renderStats(); });
  TASKS = Array.isArray(res.tasks) ? res.tasks : [];
  buildDemos(); renderAll(); renderStats();
  renderTasks();
  CALLS = Array.isArray(res.calls) ? res.calls : [];
  renderCalls();
  if (!MOCK) { loadCalls(); flushPending(); }
  showTab(TABS[location.hash] || "sites", false);
}

function renderStats() {
  const sites = SITES.filter((s) => s.grp !== "כלים");
  const clients = sites.filter((s) => s.status === "לקוח").length;
  const groups = new Set(DEMOS.filter((d) => d.sector !== "tools").map((d) => d.sector)).size;
  // the client asked for no stats row: nothing is shown (kept as an empty hidden node for old code paths)
  $("stats").textContent = ""; void clients; void groups;
}

/* ---------------- tabs ---------------- */
const TABS = { "#tasks": "tasks", "#calls": "calls" };
function showTab(tab, push = true) {
  if (!MEMBER) tab = "sites";
  for (const b of document.querySelectorAll(".tab")) b.setAttribute("aria-pressed", String(b.dataset.tab === tab));
  $("viewSites").hidden = tab !== "sites";
  $("viewTasks").hidden = tab !== "tasks";
  $("viewCalls").hidden = tab !== "calls";
  if (push) history.replaceState(null, "", tab === "sites" ? location.pathname : "#" + tab);
  if (tab === "sites") requestAnimationFrame(layout);
  else scrollTo(0, 0);
}
for (const b of document.querySelectorAll(".tab")) b.addEventListener("click", () => showTab(b.dataset.tab));
addEventListener("hashchange", () => {
  if (TABS[location.hash]) showTab(TABS[location.hash], false);
  else if (/^#ch\d$/.test(location.hash) && $("viewSites").hidden) { showTab("sites", false); $(location.hash.slice(1))?.scrollIntoView(); }
});

/* ---------------- the film: render ---------------- */
let FILTER = "all";
let VIEW = [];
function sectorsInUse() {
  const m = new Map();
  for (const d of DEMOS) if (d.sector !== "tools") m.set(d.sector, (m.get(d.sector) || 0) + 1);
  return [...m.entries()];
}
function renderAll() {
  if (FILTER !== "all" && !DEMOS.some((d) => d.sector === FILTER)) FILTER = "all";
  VIEW = DEMOS.filter((d) => FILTER === "all" || d.sector === FILTER);
  renderCopy();
  renderSectors();
  renderFilters();
  renderTunnel();
  renderStack();
  renderHero();
  $("dataMsg").hidden = DEMOS.length > 0;
  $("dataMsg").textContent = DEMOS.length ? "" : tr("loading");
  requestAnimationFrame(() => { setMode(); layout(); });
}
function renderCopy() {
  $("footText").textContent = tr("footer", { year: new Date().getFullYear() });
  $("simpleLbl").textContent = simpleOn() ? tr("cinematic") : tr("simple");
  $("simpleBtn").title = tr("simpleHint");
  $("langSel").value = I18N.lang;
  $("aiType").textContent = tr("aiLine");
  $("stTitle").setAttribute("aria-label", tr("aiLine") + "*");
  const secs = sectorsInUse().filter(([s]) => s !== "new");
  $("secLead").textContent = tr("secLead", { n: secs.length });
  syncMotion();
}
function renderSectors() {
  const ul = $("secIndex");
  ul.replaceChildren(...sectorsInUse().map(([s, c]) => {
    const li = el("li"), b = el("button", null, I18N.sector(s)); b.type = "button";
    const cnt = el("span", "cnt", String(c)); cnt.setAttribute("aria-hidden", "true"); b.append(cnt);
    b.setAttribute("aria-label", tr("secJump", { s: I18N.sector(s) }));
    b.addEventListener("click", () => jumpToSector(s));
    li.append(b); return li;
  }));
  // a real screenshot fills the giant letters
  const first = DEMOS.find((d) => shotSrc(d, "d"));
  const s = first && shotSrc(first, "d");
  $("secTitle").style.setProperty("--clip-img", s ? `url("${s.src}")` : "none");
}
function filterButtons(side) {
  const all = [["all", tr("all"), DEMOS.length], ...sectorsInUse().map(([s, c]) => [s, I18N.sector(s), c])];
  return all.map(([k, label]) => {
    const li = el("li"), b = el("button", side ? "fbtn" : "chip", label); b.type = "button";
    b.dataset.sector = k;
    b.setAttribute("aria-pressed", String(FILTER === k));
    b.addEventListener("click", () => setFilter(k));
    li.append(b); return li;
  });
}
function renderFilters() {
  $("filterSide").replaceChildren(...filterButtons(true));
  $("filterStrip").replaceChildren(...filterButtons(false));
}
function setFilter(k, scroll = true) {
  FILTER = k;
  renderAll();
  if (!scroll) return;
  requestAnimationFrame(() => {
    if (filmMode) goTo(0);
    else $("stackWrap").scrollIntoView({ behavior: motionOn() ? "smooth" : "auto" });
  });
}
function jumpToSector(s) {
  setFilter(s, false);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (filmMode) goTo(0); else $("stackWrap").scrollIntoView({ behavior: motionOn() ? "smooth" : "auto" });
    const b = document.querySelector((filmMode ? "#filterSide" : "#filterStrip") + ` button[data-sector="${s}"]`);
    if (b) b.focus({ preventScroll: true });
  }));
}
function actions(d, box, compact) {
  const expand = el("button", compact ? "btn-line sm" : "btn-line sm", tr("expand")); expand.type = "button";
  expand.setAttribute("aria-label", tr("expandOf", { name: nameOf(d) }));
  expand.addEventListener("click", (e) => openDemo(d, e.currentTarget.closest(".demo")?.querySelector(".frame") || $("tframe"), e.currentTarget));
  box.append(expand);
  linkButtons(d, box);
}
function linkButtons(d, box) {
  if (!MEMBER) return;
  if (d.url) {
    const go = el("a", "btn sm-btn", tr("visit")); go.href = d.url; go.target = "_blank"; go.rel = "noopener";
    go.setAttribute("aria-label", tr("visitOf", { name: d.title }));
    box.append(go);
  }
  if (d.admin) {
    const ad = el("a", "btn-line sm", tr("admin")); ad.href = d.admin; ad.target = "_blank"; ad.rel = "noopener";
    ad.setAttribute("aria-label", tr("adminOf", { name: d.title }));
    box.append(ad);
  }
}
function statusTag(d) {
  const s = d.auto ? tr("isNew") : d.status === "לקוח" ? tr("client") : tr("poc");
  return el("span", "tag-st" + (d.status === "לקוח" ? " client" : ""), s);
}

/* tunnel (film mode) */
let ACTIVE = -1;
function renderTunnel() {
  $("tunnelTrack").style.setProperty("--n", Math.max(1, VIEW.length));
  $("panels").replaceChildren(...VIEW.map((d) => {
    const im = imgFor(d, "d", "", "var(--fw, 60vw)");
    im.className = "panel-img";
    im.sizes = "60vw";
    return im;
  }));
  ACTIVE = -1;
}
/* stack (phones, simple version, motion off) */
function renderStack() {
  $("stack").replaceChildren(...VIEW.map((d, i) => {
    const li = el("li", "demo");
    const fr = el("div", "frame");
    const dot = el("span", "dot"); dot.setAttribute("aria-hidden", "true"); fr.append(dot);
    const btn = el("button", "shot"); btn.type = "button";
    btn.setAttribute("aria-label", tr("expandOf", { name: nameOf(d) }));
    const phone = matchMedia("(max-width: 760px)").matches;
    const kind = phone && shotSrc(d, "m") ? "m" : "d";
    const im = imgFor(d, kind, "", phone ? "100vw" : "(min-width: 1200px) 33vw, 50vw");
    im.loading = i < 2 ? "eager" : "lazy";
    btn.append(im);
    const c = clipSrc(d, kind === "m");
    if (c) {
      const v = el("video", "clip"); v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true;
      v.setAttribute("muted", ""); v.setAttribute("playsinline", ""); v.preload = "none"; v.setAttribute("aria-hidden", "true"); v.tabIndex = -1;
      v.dataset.webm = c.webm; if (c.mp4) v.dataset.mp4 = c.mp4;
      v.addEventListener("playing", () => v.classList.add("on"));
      btn.append(v); clipIO.observe(v);
    }
    btn.addEventListener("click", () => openDemo(d, fr, btn));
    fr.append(btn);
    const meta = el("div", "demo-meta");
    meta.append(el("span", "n", `${String(i + 1).padStart(2, "0")} / ${String(VIEW.length).padStart(2, "0")}`));
    meta.querySelector(".n").dir = "ltr";
    if (MEMBER) {
      meta.append(el("span", "sec", I18N.sector(d.sector)));
      const h = el("h3", null, d.title); if (d.titleHe) h.lang = "he";
      h.append(statusTag(d)); meta.append(h);
    } else {
      meta.append(Object.assign(el("h3", null, I18N.sector(d.sector))));
    }
    const acts = el("div", "demo-acts");
    actions(d, acts);
    li.append(fr, meta, acts);
    return li;
  }));
}

// clips play only while in view, never with motion off (the poster image stays)
const clipIO = new IntersectionObserver((es) => { for (const e of es) { e.target._seen = e.isIntersecting; syncClip(e.target); } }, { threshold: 0.35 });
function syncClip(v) {
  if (v._seen && motionOn() && !document.hidden) {
    if (!v.querySelector("source")) setVideo(v, { webm: v.dataset.webm, mp4: v.dataset.mp4 || null });
    v.play().catch(() => {});
  } else v.pause();
}
const syncClips = () => document.querySelectorAll("video.clip").forEach(syncClip);
document.addEventListener("visibilitychange", syncClips);

/* hero: a real clip of one of our sites, in the dashed frame on the laser cross */
let heroIdx = 0;
function heroList() { const c = DEMOS.filter((d) => clipSrc(d, false)); return c.length ? c : DEMOS.filter((d) => shotSrc(d, "d")); }
function renderHero() {
  const list = heroList();
  if (!list.length) { $("heroFrame").hidden = true; return; }
  $("heroFrame").hidden = false;
  const d = list[heroIdx % list.length];
  const s = shotSrc(d, "d");
  const im = $("heroImg");
  if (s && im.dataset.src !== s.src) { im.src = s.src; if (s.srcset) { im.srcset = s.srcset; im.sizes = "(max-width: 760px) 100vw, 40vw"; } im.dataset.src = s.src; }
  const v = $("heroVid"), c = clipSrc(d, false);
  if (c && v.dataset.src !== c.webm) {
    v.dataset.src = c.webm; v.classList.remove("on"); v.loop = list.filter((x) => clipSrc(x, false)).length < 2;
    setVideo(v, c);
  }
  playHero();
}
$("heroVid").addEventListener("playing", () => $("heroVid").classList.add("on"));
$("heroVid").addEventListener("ended", () => { heroIdx++; renderHero(); });
$("heroVid").addEventListener("error", () => $("heroVid").classList.remove("on"), true);
let heroSeen = true;
function playHero() {
  const v = $("heroVid");
  if (!v.querySelector("source")) return;
  if (motionOn() && heroSeen && !document.hidden) v.play().catch(() => {}); else v.pause();
}
new IntersectionObserver((es) => { heroSeen = es[0].isIntersecting; playHero(); }).observe($("ch0"));

/* ---------------- the film: motion ---------------- */
let filmMode = false;
function setMode() {
  const want = motionOn() && !simpleOn() && innerWidth >= 761 && VIEW.length > 0;
  if (want !== filmMode) {
    filmMode = want;
    root.classList.toggle("film-mode", filmMode);
    renderStack();   // phone vs desktop shots
  }
  // the hidden mode is out of the tab order and away from screen readers
  $("tunnelTrack").inert = !filmMode;
  $("stackWrap").inert = filmMode;
}

let PATH = null;   // samples of the thread: [{y, l}]
let PATH_LEN = 1;
function layout() {
  if ($("viewSites").hidden) return;
  // frame size for the tunnel
  const st = $("tunnelStage");
  if (filmMode) {
    const w = st.clientWidth, h = st.clientHeight;
    const fw = Math.round(Math.min(w * 0.54, (h - 170) * 1.6, 1120));
    st.style.setProperty("--fw", fw + "px");
  }
  drawThread();
  onScroll();
}

// One path: from the hero's laser down through every chapter, crossing sides in the gaps between chapters.
function drawThread() {
  const film = $("viewSites"), svg = $("thread");
  if (simpleOn()) return;
  const W = film.clientWidth, H = film.scrollHeight;
  svg.setAttribute("width", W); svg.setAttribute("height", H);
  const rtl = root.dir === "rtl";
  const pad = parseFloat(getComputedStyle(document.body).getPropertyValue("--pad")) || parseFloat(getComputedStyle(root).getPropertyValue("--pad")) || 40;
  const m = Math.max(9, pad / 2);
  const startX = rtl ? m : W - m, endX = rtl ? W - m : m;   // inline-start / inline-end margins
  const top = (e) => e.getBoundingClientRect().top - film.getBoundingClientRect().top;
  const ch = [0, 1, 2, 3, 4, 5].map((i) => $("ch" + i));
  const hero = ch[0];
  const pts = [];
  const phone = innerWidth <= 760;
  const vx = phone ? endX : W / 2;   // on phones the laser runs down the margin, never through the text
  pts.push([vx, top(hero) + hero.offsetHeight * (phone ? 0.5 : 0.44)]);
  pts.push([vx, top(hero) + hero.offsetHeight - 10]);
  const sides = [null, endX, startX, endX, startX];
  // the side runs stay in the page margin; the crossings happen in the empty band between two chapters
  const hh = $("top").offsetHeight;
  for (let i = 1; i <= 4; i++) {
    const t0 = top(ch[i]), h = ch[i].offsetHeight;
    pts.push([sides[i], t0 + hh + 34]);
    pts.push([sides[i], t0 + h - 30]);
  }
  const dot = $("threadEnd").querySelector("i").getBoundingClientRect();
  const fr = film.getBoundingClientRect();
  const dy = dot.top - fr.top + dot.height / 2, dx = dot.left - fr.left + dot.width / 2;
  pts.push([sides[1], top(ch[5]) + hh + 34]);
  pts.push([sides[1], dy]);   // down the margin, then along the line under the stats to the end dot
  pts.push([dx, dy]);
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const dy = (y1 - y0) / 2;
    d += ` C${x0.toFixed(1)} ${(y0 + dy).toFixed(1)} ${x1.toFixed(1)} ${(y1 - dy).toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  $("thGlow").setAttribute("d", d); $("thCore").setAttribute("d", d);
  const p = $("thCore");
  PATH_LEN = p.getTotalLength() || 1;
  PATH = [];
  const N = 600;
  for (let i = 0; i <= N; i++) {
    const l = (PATH_LEN * i) / N, q = p.getPointAtLength(l);
    PATH.push({ l, x: q.x, y: q.y });
  }
}
function threadAt(y) {
  if (!PATH) return null;
  let lo = 0, hi = PATH.length - 1;
  if (y <= PATH[0].y) return PATH[0];
  if (y >= PATH[hi].y) return PATH[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (PATH[mid].y < y) lo = mid; else hi = mid; }
  return PATH[hi];
}

let ticking = false;
addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(() => { ticking = false; onScroll(); }); } }, { passive: true });
addEventListener("resize", () => { clearTimeout(layout.t); layout.t = setTimeout(() => { setMode(); layout(); }, 120); });
function onScroll() {
  if ($("viewSites").hidden) return;
  chapterNow();
  const film = $("viewSites");
  const fr = film.getBoundingClientRect();
  // thread drawn up to 62% of the viewport
  if (PATH && !simpleOn()) {
    const on = motionOn();
    const q = on ? threadAt(innerHeight * 0.62 - fr.top) : PATH[PATH.length - 1];
    const off = 1 - q.l / PATH_LEN;
    $("thCore").style.strokeDashoffset = off; $("thGlow").style.strokeDashoffset = off;
    const head = $("thHead");
    if (on && off > 0.002) { head.setAttribute("cx", q.x); head.setAttribute("cy", q.y); head.style.opacity = 1; } else head.style.opacity = 0;
  }
  if (filmMode) tunnel();
  sectorsScroll();
  blueprint();
}

function chapterNow() {
  let cur = 0;
  for (let i = 0; i <= 5; i++) { const r = $("ch" + i).getBoundingClientRect(); if (r.top <= innerHeight * 0.45) cur = i; }
  if (chapterNow.cur === cur) return;
  chapterNow.cur = cur;
  const n = String(cur).padStart(2, "0");
  $("cNow").textContent = n; $("cNowM").textContent = n;
  for (const a of $("chapList").querySelectorAll("a")) {
    if (a.getAttribute("href") === "#ch" + cur) a.setAttribute("aria-current", "step"); else a.removeAttribute("aria-current");
  }
  if (cur === 1) typeStatement();
}

// 01: "Built with AI*" types in once, then the iridescent edge glow sweeps the screen once
let typed = false;
function typeStatement() {
  if (typed) return;
  typed = true;
  const s = $("aiType"), full = tr("aiLine");
  if (!motionOn()) { s.textContent = full; return; }
  const chars = [...full];
  let i = 0;
  s.classList.add("typing");
  s.textContent = "";
  const step = () => {
    i++;
    s.textContent = chars.slice(0, i).join("");
    if (i < chars.length) setTimeout(step, 55 + Math.random() * 40);
    else { s.classList.remove("typing"); s.textContent = tr("aiLine"); const g = $("edgeGlow"); g.classList.remove("go"); void g.offsetWidth; g.classList.add("go"); }
  };
  setTimeout(step, 250);
}
$("edgeGlow").addEventListener("animationend", () => $("edgeGlow").classList.remove("go"));

// 02: the screenshot inside the giant letters drifts with the scroll
function sectorsScroll() {
  if (!motionOn()) return;
  const r = $("ch2").getBoundingClientRect();
  const p = clamp(1 - (r.top + r.height) / (innerHeight + r.height), 0, 1);
  $("secTitle").style.setProperty("--clip-y", (10 + p * 70).toFixed(1) + "%");
}

// 03: the tunnel. Each demo flies out of the depth (2D scale + translate), lands in the frame, then passes the viewer.
function tunnelPos() {
  const tr0 = $("tunnelTrack"), st = $("tunnelStage");
  const total = Math.max(1, tr0.offsetHeight - st.offsetHeight);
  const p = clamp(-tr0.getBoundingClientRect().top / total, 0, 1);
  const N = VIEW.length;
  return { p, N, total, pos: p * (N - 0.45) - 0.35 };
}
function goTo(i) {
  const { N, total } = tunnelPos();
  const p = clamp((clamp(i, 0, N - 1) + 0.25 + 0.35) / (N - 0.45), 0, 1);
  const top = $("tunnelTrack").getBoundingClientRect().top + scrollY;
  scrollTo({ top: top + p * total, behavior: motionOn() ? "smooth" : "auto" });
}
function tunnel() {
  const { pos, N } = tunnelPos();
  const st = $("tunnelStage");
  const fw = parseFloat(st.style.getPropertyValue("--fw")) || 800;
  const imgs = $("panels").children;
  for (let i = 0; i < imgs.length; i++) {
    const t = pos - i, im = imgs[i];
    const ang = i * 2.39996, R = fw * 0.42;   // golden-angle spread around the laser
    const ox = Math.cos(ang) * R, oy = Math.sin(ang) * R * 0.6;
    let s = 0, x = 0, y = 0, o = 0;
    if (t >= -1 && t < 0) { const e = easeOut(t + 1); s = 0.08 + 0.92 * e; x = ox * 0.5 * (1 - e); y = oy * 0.5 * (1 - e); o = clamp((t + 1) * 2.2, 0, 1); }
    else if (t >= 0 && t < 0.55) { s = 1; o = 1; }
    else if (t >= 0.55 && t < 1) {
      // passes the viewer: grows and leaves toward the inline-end side, away from the sector list, fully opaque
      // until it is mostly out of the frame (no double exposure over the landed demo)
      const k = easeIn((t - 0.55) / 0.45), dir = root.dir === "rtl" ? -1 : 1;
      s = 1 + 0.6 * k; x = dir * k * (st.clientWidth * 0.5 + fw * 0.9); y = (i % 2 ? -1 : 1) * k * fw * 0.12; o = k > 0.85 ? (1 - k) / 0.15 : 1;
    }
    im.style.opacity = o.toFixed(3);
    im.style.transform = o ? `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${s.toFixed(4)})` : "scale(0)";
    im.style.zIndex = t >= 0.55 ? 3 : 1;
  }
  const fv = $("fvid"), ta = pos - clamp(Math.floor(pos + 0.3), 0, N - 1);
  const show = motionOn() && ta >= -0.05 && ta < 0.55 && fv.querySelector("source");
  fv.classList.toggle("on", !!show && fv.readyState >= 2);
  if (show && fv.paused) fv.play().catch(() => {}); else if (!show && !fv.paused) fv.pause();
  $("rings").style.setProperty("--rs", (1 + ((pos + 10) % 1) * 0.35).toFixed(4));
  const a = clamp(Math.floor(pos + 0.3), 0, N - 1);
  if (a !== ACTIVE) setActive(a);
}
function setActive(a) {
  ACTIVE = a;
  const d = VIEW[a];
  if (!d) return;
  $("tcount").textContent = `${String(a + 1).padStart(2, "0")} / ${String(VIEW.length).padStart(2, "0")}`;
  $("tsector").textContent = MEMBER ? I18N.sector(d.sector) : "";
  $("tsector").hidden = !MEMBER;
  const h = $("ttitle");
  h.textContent = MEMBER ? d.title : I18N.sector(d.sector);
  if (MEMBER && d.titleHe) h.lang = "he"; else h.removeAttribute("lang");
  const tag = $("ftag");
  tag.hidden = !MEMBER;
  if (MEMBER) { tag.textContent = d.auto ? tr("isNew") : d.status === "לקוח" ? tr("client") : tr("poc"); tag.className = "ftag" + (d.status === "לקוח" ? " client" : ""); }
  $("frameHit").setAttribute("aria-label", tr("expandOf", { name: nameOf(d) }));
  const box = $("tacts"); box.replaceChildren(); actions(d, box);
  const fv = $("fvid"); fv.classList.remove("on"); setVideo(fv, clipSrc(d, false));
  for (const b of $("filterSide").querySelectorAll("button")) b.classList.toggle("lit", b.dataset.sector === d.sector);
  $("tPrev").disabled = a === 0; $("tNext").disabled = a === VIEW.length - 1;
}
$("frameHit").addEventListener("click", (e) => { const d = VIEW[ACTIVE]; if (d) openDemo(d, $("tframe"), e.currentTarget); });
$("tPrev").addEventListener("click", () => goTo(ACTIVE - 1));
$("tNext").addEventListener("click", () => goTo(ACTIVE + 1));

// 04: the blueprint draws itself, and the steps light up with it
function blueprint() {
  const paths = $("blueprint").querySelectorAll("path");
  const steps = $("steps").children;
  let p = 1;
  if (motionOn() && !simpleOn()) {
    const r = $("blueprint").getBoundingClientRect();
    p = clamp((innerHeight * 0.92 - r.top) / (r.height + innerHeight * 0.45), 0, 1);
  }
  const n = paths.length;
  paths.forEach((el2, i) => el2.style.setProperty("--d", (1 - clamp(p * n * 1.15 - i, 0, 1)).toFixed(3)));
  for (let i = 0; i < steps.length; i++) steps[i].classList.toggle("lit", p >= i / steps.length + 0.02);
}

/* ---------------- full-screen demo (the frame grows into it, FLIP) ---------------- */
let dlgFrom = null;
function openDemo(d, fromEl, opener) {
  dlgFrom = opener || null;
  $("dSector").textContent = I18N.sector(d.sector);
  const h = $("dTitle");
  h.textContent = nameOf(d);
  if (MEMBER && d.titleHe) h.lang = "he"; else h.removeAttribute("lang");
  const big = shotSrc(d, "d");
  const im = $("dImg");
  im.alt = tr("shotAlt", { s: I18N.sector(d.sector) });
  if (big) { im.src = big.src; if (big.srcset) { im.srcset = big.srcset; im.sizes = "(max-width: 900px) 100vw, 74vw"; } else im.removeAttribute("srcset"); }
  const ms = shotSrc(d, "m"), mc = clipSrc(d, true);
  $("dPhone").hidden = !ms && !mc;
  const imM = $("dImgM");
  imM.alt = tr("shotAltM", { s: I18N.sector(d.sector) });
  if (ms) { imM.src = ms.src; imM.srcset = ms.srcset; imM.sizes = "(max-width: 900px) 100vw, 22vw"; imM.hidden = false; } else imM.hidden = true;
  const v = $("dVid");
  v.setAttribute("aria-label", tr("clipLabel"));
  setVideo(v, mc);
  v.hidden = !mc;
  if (mc && motionOn()) v.play().catch(() => {});
  $("dSub").textContent = MEMBER ? d.sub : tr("privateNote");
  if (MEMBER && d.subHe) $("dSub").lang = "he"; else $("dSub").removeAttribute("lang");
  const acts = $("dActs"); acts.replaceChildren(); linkButtons(d, acts);
  const dlg = $("demoDlg");
  dlg.showModal();
  $("dClose").focus();
  if (motionOn() && fromEl && fromEl.getBoundingClientRect) {
    const r = fromEl.getBoundingClientRect();
    const W = innerWidth, H = innerHeight;
    if (r.width > 0 && r.height > 0) {
      $("dInner").animate([
        { transform: `translate(${r.left}px, ${r.top}px) scale(${r.width / W}, ${r.height / H})`, opacity: 0.4 },
        { transform: "none", opacity: 1 },
      ], { duration: 600, easing: "cubic-bezier(.23,1,.32,1)" });
    }
  }
}
$("dClose").addEventListener("click", () => $("demoDlg").close());
$("demoDlg").addEventListener("close", () => { $("dVid").pause(); if (dlgFrom && dlgFrom.isConnected) dlgFrom.focus({ preventScroll: true }); });

/* ---------------- header: chapters menu, language, simple version ---------------- */
$("chapBtn").addEventListener("click", () => {
  const open = !$("chapNav").classList.contains("open");
  $("chapNav").classList.toggle("open", open);
  $("chapBtn").setAttribute("aria-expanded", String(open));
  if (open) $("chapList").querySelector("a").focus();
});
function closeChap() { $("chapNav").classList.remove("open"); $("chapBtn").setAttribute("aria-expanded", "false"); }
$("chapList").addEventListener("click", (e) => {
  const a = e.target.closest("a"); if (!a) return;
  if ($("viewSites").hidden) showTab("sites");
  if ($("chapNav").classList.contains("open")) { closeChap(); }
  const target = $(a.getAttribute("href").slice(1));
  if (target) { e.preventDefault(); target.scrollIntoView({ behavior: motionOn() ? "smooth" : "auto" }); history.replaceState(null, "", a.getAttribute("href")); target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true }); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("chapNav").classList.contains("open")) { closeChap(); $("chapBtn").focus(); } });
document.addEventListener("click", (e) => { if ($("chapNav").classList.contains("open") && !e.target.closest("#chapNav, #chapBtn")) closeChap(); });

$("langSel").addEventListener("change", (e) => I18N.set(e.target.value));
document.addEventListener("hub:lang", () => {
  typed = false;
  buildDemos(); renderAll(); if (MEMBER) renderStats();
  if (chapterNow.cur === 1) typeStatement();
});
$("simpleBtn").addEventListener("click", () => {
  root.dataset.simple = simpleOn() ? "off" : "on";
  try { localStorage.setItem("hubSimple", root.dataset.simple); } catch (e) {}
  renderAll();
  $("main").focus({ preventScroll: true });
  scrollTo(0, 0);
});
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
  if (MOCK || document.body.dataset.view !== "app" || document.querySelector("dialog[open]")) return;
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
  $("motionLbl").textContent = on ? tr("motionOff") : tr("motionOn");
  $("motionBtn").title = $("motionLbl").textContent;
  $("motionBtn").querySelector("path").setAttribute("d", on ? "M7 5h3v14H7zM14 5h3v14h-3z" : "M8 5v14l11-7z");
}
$("motionBtn").addEventListener("click", () => {
  root.dataset.motion = motionOn() ? "off" : "on";
  try { localStorage.setItem("siteMotion", root.dataset.motion); } catch (e) {}
  syncMotion();
  playHero(); syncClips(); if (!motionOn()) $("fvid").pause();
  if (!motionOn()) { $("aiType").textContent = tr("aiLine"); $("aiType").classList.remove("typing"); }
  setMode(); layout();
});

I18N.apply();
syncMotion();
buildDemos(); renderAll();
shotsReady.then(() => { if (!MEMBER) { buildDemos(); renderAll(); } });
if (document.fonts) document.fonts.ready.then(() => layout());
addEventListener("load", () => layout());
start().catch(() => gate(tr("broken")));
