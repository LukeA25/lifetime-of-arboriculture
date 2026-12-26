// Leaves drift down the thank-you page and blow away from the cursor or a finger.
window.startLeaves = (box) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const COUNT = innerWidth < 700 ? 11 : 20;
  const REACH = 170; // how close the cursor gets before a leaf moves, in pixels
  const random = (low, high) => low + Math.random() * (high - low);
  let width = box.clientWidth;
  let height = box.clientHeight;
  let pointer = null;

  const drop = (leaf, first) => {
    leaf.x = random(-20, width - 40);
    leaf.y = first ? random(-height, -90) : random(-260, -120);
    leaf.vx = 0;
    leaf.vy = leaf.speed;
    leaf.spin = random(-28, 28);
  };

  const leaves = Array.from({ length: COUNT }, (_, i) => {
    const img = new Image();
    img.src = `assets/leaves/leaf-${(i % 7) + 1}.webp`;
    img.alt = "";
    const size = innerWidth < 700 ? random(28, 54) : random(46, 98);
    img.style.width = `${size}px`;
    box.append(img);
    const leaf = { img, size, speed: random(48, 72) + size * 0.35, angle: random(0, 360), phase: random(0, 6.3), sway: random(0.6, 1.2) };
    drop(leaf, true);
    return leaf;
  });

  addEventListener("resize", () => {
    width = box.clientWidth;
    height = box.clientHeight;
  });

  const track = (event) => {
    const area = box.getBoundingClientRect();
    const x = event.clientX - area.left;
    const y = event.clientY - area.top;
    // Quick swipes carry the leaves along a little.
    const dx = pointer ? x - pointer.x : 0;
    const dy = pointer ? y - pointer.y : 0;
    pointer = { x, y };
    leaves.forEach((leaf) => {
      const near = 1 - Math.hypot(leaf.x + leaf.size / 2 - x, leaf.y + leaf.size / 2 - y) / REACH;
      if (near <= 0) return;
      leaf.vx += dx * near * 2.5;
      leaf.vy += dy * near * 2.5;
    });
  };
  const release = () => { pointer = null; };
  addEventListener("pointermove", track, { passive: true });
  addEventListener("pointerdown", track, { passive: true });
  addEventListener("pointerup", (event) => { if (event.pointerType !== "mouse") release(); });
  addEventListener("pointercancel", release);
  document.documentElement.addEventListener("pointerleave", release);

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    leaves.forEach((leaf) => {
      if (pointer) {
        const dx = leaf.x + leaf.size / 2 - pointer.x;
        const dy = leaf.y + leaf.size / 2 - pointer.y;
        const distance = Math.hypot(dx, dy) || 1;
        if (distance < REACH) {
          const push = (1 - distance / REACH) * 3600 * dt;
          leaf.vx += (dx / distance) * push;
          leaf.vy += (dy / distance) * push;
          leaf.spin += (dx > 0 ? 1 : -1) * push * 0.5;
        }
      }
      // Air slows a pushed leaf until it is only drifting again.
      leaf.phase += leaf.sway * dt;
      const settle = 1 - Math.exp(-1.8 * dt);
      leaf.vx += (Math.sin(leaf.phase) * 34 - leaf.vx) * settle;
      leaf.vy += (leaf.speed - leaf.vy) * settle;
      leaf.spin += (Math.cos(leaf.phase) * 30 - leaf.spin) * settle;
      const speed = Math.hypot(leaf.vx, leaf.vy);
      if (speed > 900) {
        leaf.vx *= 900 / speed;
        leaf.vy *= 900 / speed;
      }
      leaf.x += leaf.vx * dt;
      leaf.y += leaf.vy * dt;
      leaf.angle += leaf.spin * dt;
      if (leaf.y > height + 40 || leaf.x < -220 || leaf.x > width + 220) drop(leaf, false);
      leaf.img.style.transform = `translate(${leaf.x}px, ${leaf.y}px) rotate(${leaf.angle}deg) rotateY(${Math.sin(leaf.phase * 1.3) * 50}deg)`;
    });
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
};
