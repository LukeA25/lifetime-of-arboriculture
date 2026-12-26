// "Look Inside": the first pages of the book. Pages turn on a computer and swipe on a phone.
(() => {
  const reader = document.getElementById("reader");
  const flip = document.getElementById("flip");
  const strip = document.getElementById("strip");
  const back = document.getElementById("page-back");
  const next = document.getElementById("page-next");
  const where = document.getElementById("reader-where");
  const sheets = [...flip.querySelectorAll(".sheet")];
  const small = matchMedia("(max-width: 860px)");
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const PAGES = 10;
  let page = 1; // the page being shown; PAGES + 1 is the end card
  let top = sheets.length;

  // On a computer, pages show in pairs: 1, then 2 and 3, then 4 and 5.
  const turned = () => Math.floor(page / 2);
  const shown = () => (small.matches ? [page] : page === 1 ? [1] : [turned() * 2, turned() * 2 + 1]);

  const show = () => {
    const now = shown().filter((n) => n <= PAGES);
    where.textContent = now[0] === 1 ? "Cover" : now.length === 0 ? "End of preview" : now.length === 1 ? `Page ${now[0]}` : `Pages ${now[0]} and ${now[1]}`;
    back.disabled = page <= 1;
    next.disabled = shown().includes(PAGES + 1);

    flip.classList.toggle("is-closed", turned() === 0);
    sheets.forEach((sheet, i) => {
      const on = i < turned();
      if (sheet.classList.contains("is-turned") !== on) {
        // The moving sheet stays above the rest until it lands.
        sheet.style.zIndex = (top += 1);
        sheet.classList.toggle("is-turned", on);
        setTimeout(settle, still.matches ? 0 : 820);
      }
      sheet.children[0].inert = i !== turned();
      sheet.children[1].inert = i !== turned() - 1;
    });
    flip.querySelector(".end-page").inert = turned() !== sheets.length;
  };

  const settle = () => sheets.forEach((sheet, i) => {
    sheet.style.zIndex = sheet.classList.contains("is-turned") ? i + 1 : sheets.length - i;
  });

  const go = (by) => {
    if (small.matches) {
      strip.scrollTo({ left: (page - 1 + by) * strip.clientWidth, behavior: still.matches ? "instant" : "smooth" });
      return;
    }
    const pair = Math.min(sheets.length, Math.max(0, turned() + by));
    page = pair === 0 ? 1 : pair * 2;
    show();
  };

  // Puts the phone strip on the current page.
  const line = () => {
    if (small.matches) strip.scrollTo({ left: (page - 1) * strip.clientWidth, behavior: "instant" });
  };

  const open = () => {
    // The page images load the first time the preview opens.
    (small.matches ? strip : flip).querySelectorAll("img[data-src]").forEach((img) => {
      img.src = img.dataset.src;
      img.removeAttribute("data-src");
    });
    page = 1;
    reader.showModal();
    show();
    settle();
    line();
    next.focus();
  };

  document.querySelectorAll("[data-open]").forEach((item) => item.addEventListener("click", open));
  reader.querySelectorAll("[data-close]").forEach((item) => item.addEventListener("click", () => reader.close()));
  back.addEventListener("click", () => go(-1));
  next.addEventListener("click", () => go(1));
  sheets.forEach((sheet) => sheet.addEventListener("click", () => go(sheet.classList.contains("is-turned") ? -1 : 1)));
  strip.addEventListener("scroll", () => {
    const at = Math.min(PAGES + 1, Math.max(1, Math.round(strip.scrollLeft / (strip.clientWidth || 1)) + 1));
    if (at === page) return;
    page = at;
    show();
  }, { passive: true });
  reader.addEventListener("keydown", (event) => {
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      event.preventDefault();
      go(event.key === "ArrowRight" ? 1 : -1);
    }
  });
  // Turning a tablet can switch between the two layouts.
  small.addEventListener("change", () => {
    if (!reader.open) return;
    reader.querySelectorAll("img[data-src]").forEach((img) => { img.src = img.dataset.src; });
    show();
    settle();
    line();
  });
  addEventListener("resize", () => { if (reader.open) line(); });
})();
