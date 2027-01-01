(() => {
  const T = {
    he: { lang: "שפה", line: "מפת טיולים בישראל", team: "הדמואים", enter: "כניסה עם Google", out: "יציאה", no: "החשבון הזה לא מורשה להיכנס.", fail: "הכניסה נכשלה. נסו שוב.", photo: "מבצר נמרוד. צילום:", by: "עמוס גל" },
    en: { lang: "Language", line: "A map of trips in Israel", team: "Demos", enter: "Sign in with Google", out: "Sign out", no: "This account is not allowed in.", fail: "Sign-in failed. Please try again.", photo: "Nimrod Fortress. Photo:", by: "Amos Gal" },
    ru: { lang: "Язык", line: "Карта поездок по Израилю", team: "Демо", enter: "Войти через Google", out: "Выйти", no: "У этого аккаунта нет доступа.", fail: "Не удалось войти. Попробуйте ещё раз.", photo: "Крепость Нимрод. Фото:", by: "Амос Галь" },
    ar: { lang: "اللغة", line: "خريطة رحلات في إسرائيل", team: "النماذج", enter: "الدخول عبر Google", out: "خروج", no: "هذا الحساب غير مخوّل بالدخول.", fail: "فشل الدخول. حاولوا مرة أخرى.", photo: "قلعة نمرود. تصوير:", by: "عاموس غال" }
  };
  const sel = document.getElementById("lang");
  const ok = (l) => Object.hasOwn(T, l);
  const store = { get() { try { return localStorage.getItem("lg-lang"); } catch { return null; } }, set(l) { try { localStorage.setItem("lg-lang", l); } catch { /* private mode */ } } };
  const q = new URLSearchParams(location.search).get("lang");
  const nav = (navigator.languages || []).map((l) => l.slice(0, 2).replace("iw", "he")).find(ok);
  const use = (l) => {
    document.documentElement.lang = l;
    document.documentElement.dir = l === "he" || l === "ar" ? "rtl" : "ltr";
    for (const e of document.querySelectorAll("[data-t]")) e.textContent = T[l][e.dataset.t];
    sel.value = l;
  };
  use([q, store.get(), nav, "he"].find((l) => l && ok(l)));
  sel.addEventListener("change", () => { use(sel.value); store.set(sel.value); });

  // Same Google sign-in and member list as /POC (one session for both). The square is added only for a listed account.
  const $ = (id) => document.getElementById(id);
  const sb = window.supabase.createClient("https://hjlxuihsfsmnypzvrpwr.supabase.co", "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhqbHh1aWhzZnNtbnlwenZycHdyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzMTUwMjMsImV4cCI6MjExMTg5MTAyM30.Y1mDdNGX3MtqXDED7kO2zLrP9juIHU2zxB2YaG1a4V4", { auth: { flowType: "pkce", detectSessionInUrl: true, persistSession: true } });
  const say = (k) => { $("msg").dataset.t = k; $("msg").textContent = T[sel.value][k]; };
  const shut = (k) => { $("login").hidden = false; if (k) say(k); };
  const open = () => {
    $("login").remove(); $("msg").remove();
    const c = $("inside").content;
    document.querySelector("main").append(c.querySelector(".sites"));
    document.querySelector("main").after(c.querySelector("footer"));
    use(sel.value);
    $("out").addEventListener("click", async () => { await fetch("/_gate", { method: "DELETE" }).catch(() => {}); await sb.auth.signOut(); location.replace("/"); });
  };
  // The lock at the server (Cloudflare) opens with a cookie that it gives only to a listed account.
  const NEXT = "lg-next", asked = new URLSearchParams(location.search).get("next");
  const good = (n) => typeof n === "string" && /^\/[A-Za-z0-9_]/.test(n) && !n.includes("\\");
  if (good(asked)) { try { sessionStorage.setItem(NEXT, asked); } catch { /* private mode */ } history.replaceState(null, "", "/"); }
  const unlock = async (token) => { try { return (await fetch("/_gate", { method: "POST", headers: { authorization: "Bearer " + token } })).ok; } catch { return false; } };
  const next = () => { try { const n = sessionStorage.getItem(NEXT); sessionStorage.removeItem(NEXT); return good(n) ? n : null; } catch { return null; } };
  $("google").addEventListener("click", async () => {
    const { error } = await sb.auth.signInWithOAuth({ provider: "google", options: { redirectTo: location.origin + "/", queryParams: { prompt: "select_account" } } });
    if (error) say("fail");
  });
  (async () => {
    const failed = /[?&]error=/.test(location.search);
    const { data } = await sb.auth.getSession();
    if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, "", "/");
    if (!data.session) return shut(failed && "fail");
    const { data: res, error } = await sb.rpc("lumou_hub");
    if (error) return shut("fail");
    if (!res?.member) { await sb.auth.signOut(); return shut("no"); }
    const ok = await unlock(data.session.access_token), to = next();
    if (ok && to) return location.replace(to);
    open();
  })().catch(() => shut("fail"));
})();
