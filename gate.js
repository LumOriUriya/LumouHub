(() => {
  const T = {
    he: { lang: "שפה", line: "מפת טיולים בישראל", team: "כניסת צוות", photo: "מבצר נמרוד. צילום:", by: "עמוס גל" },
    en: { lang: "Language", line: "A map of trips in Israel", team: "Team sign-in", photo: "Nimrod Fortress. Photo:", by: "Amos Gal" },
    ru: { lang: "Язык", line: "Карта поездок по Израилю", team: "Вход для команды", photo: "Крепость Нимрод. Фото:", by: "Амос Галь" },
    ar: { lang: "اللغة", line: "خريطة رحلات في إسرائيل", team: "دخول الفريق", photo: "قلعة نمرود. تصوير:", by: "عاموس غال" }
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
})();
