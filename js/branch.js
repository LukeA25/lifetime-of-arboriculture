// The branch on the left grows one step, and opens a leaf, each time a new section is reached.
(() => {
  const topbar = document.getElementById("topbar");
  const branch = document.querySelector(".branch");
  const links = [...branch.querySelectorAll("a")];
  const sections = links.map((link) => document.querySelector(link.hash));
  const last = links.length - 1;
  let anchors = [];

  // Center each leaf on the stem, so it always covers the growing end.
  const stem = branch.querySelector(".stem path");
  const length = stem.getTotalLength();
  const height = branch.querySelector(".stem").viewBox.baseVal.height;
  const stemX = (y) => {
    let low = 0;
    let high = length;
    for (let n = 0; n < 20; n += 1) {
      const mid = (low + high) / 2;
      if (stem.getPointAtLength(mid).y < y) low = mid;
      else high = mid;
    }
    return stem.getPointAtLength(low).x;
  };
  links.forEach((link, i) => {
    link.style.setProperty("--at", i / last);
    link.style.setProperty("--x", `${stemX((i / last) * height).toFixed(1)}px`);
  });

  // The scroll position at which each section counts as reached.
  const measure = () => {
    const max = Math.max(1, document.documentElement.scrollHeight - innerHeight);
    anchors = sections.map((section, i) => {
      if (i === 0) return 0;
      const top = section.getBoundingClientRect().top + scrollY - innerHeight * 0.4;
      return Math.min(top, max - (last - i) * 40 - 4);
    });
    update();
  };

  const update = () => {
    const y = scrollY;
    topbar.classList.toggle("is-solid", y > 24);
    let i = 0;
    while (i < last && y >= anchors[i + 1]) i += 1;
    branch.style.setProperty("--grown", (i / last).toFixed(4));

    links.forEach((link, n) => {
      link.classList.toggle("is-open", n <= i);
      link.classList.toggle("is-here", n === i);
      if (n === i) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    });
  };

  measure();
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", measure);
  addEventListener("load", measure);
  new ResizeObserver(measure).observe(document.querySelector("main"));
})();
