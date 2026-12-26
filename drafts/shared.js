const topbar = document.getElementById("topbar");
const thumb = document.getElementById("rail-thumb");
const track = document.querySelector(".rail-track");
const navLinks = [...document.querySelectorAll(".top nav a[data-section]")];
const sections = [
  { id: "top", link: "", stop: 0 },
  { id: "about", link: "about", stop: 1 },
  { id: "award", link: "about", stop: 1 },
  { id: "publications", link: "about", stop: 1 },
  { id: "contents", link: "contents", stop: 2 },
  { id: "order", link: "contents", stop: 2 },
  { id: "contact", link: "contact", stop: 3 }
];
const lastStop = 3;

const updateChrome = () => {
  topbar.classList.toggle("is-solid", window.scrollY > 24);

  let current = "";
  let stop = 0;
  const atBottom = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 12;
  if (atBottom) {
    current = "contact";
    stop = lastStop;
  } else {
    const marker = window.scrollY + window.innerHeight * 0.35;
    for (const section of sections) {
      const el = document.getElementById(section.id);
      if (el && el.offsetTop <= marker) {
        current = section.link;
        stop = section.stop;
      }
    }
  }

  if (thumb && track) {
    const travel = Math.max(0, track.clientHeight - thumb.clientHeight);
    thumb.style.transform = `translateY(${(stop / lastStop) * travel}px)`;
  }

  navLinks.forEach((link) => {
    const on = link.dataset.section === current;
    link.classList.toggle("is-current", on);
    if (on) link.setAttribute("aria-current", "true");
    else link.removeAttribute("aria-current");
  });
};

updateChrome();
window.addEventListener("scroll", updateChrome, { passive: true });
window.addEventListener("resize", updateChrome);
