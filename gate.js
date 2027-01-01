(() => {
  const T = {
    he: { lang: "שפה", line: "יותר מ־3,500 מקומות לטייל בהם בישראל, על מפה אחת.", go: "למפת הטיולים", team: "כניסת צוות", photo: "מבצר נמרוד. צילום:", by: "עמוס גל" },
    en: { lang: "Language", line: "More than 3,500 places to explore in Israel, on one map.", go: "Open the map", team: "Team sign-in", photo: "Nimrod Fortress. Photo:", by: "Amos Gal" },
    ru: { lang: "Язык", line: "Более 3500 мест для поездок по Израилю на одной карте.", go: "Открыть карту", team: "Вход для команды", photo: "Крепость Нимрод. Фото:", by: "Амос Галь" },
    ar: { lang: "اللغة", line: "أكثر من 3,500 مكان للتنزّه في إسرائيل على خريطة واحدة.", go: "إلى خريطة الرحلات", team: "دخول الفريق", photo: "قلعة نمرود. تصوير:", by: "عاموس غال" }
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
