// Hero: Home's feed scrolls through four lessons, then starts again from the first.
// The strip ends with a copy of the first cover, so the jump back is invisible.
// Still with Reduce Motion; pauses off screen and in background tabs.
(() => {
  const home = document.querySelector('.tour .p-home');
  if (!home || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const strip = home.querySelector('.h-strip');
  const COVERS = 4;
  const HOLD = 2200; // each lesson stays this long
  const FIRST = 1000; // the first swipe comes quickly
  let i = 0;
  let timer = null;

  const show = (n, animate = true) => {
    i = n;
    if (!animate) home.classList.add('snap');
    home.dataset.s = String(n);
    strip.style.setProperty('--i', n);
    if (!animate) {
      void home.offsetWidth;
      home.classList.remove('snap');
    }
  };
  const next = () => {
    if (i >= COVERS) show(0, false); // in case the swap below was missed
    show(i + 1);
    if (i === COVERS) {
      // Landed on the copy of the first cover: quietly swap to the real one.
      strip.addEventListener('transitionend', () => show(0, false), { once: true });
    }
    timer = setTimeout(next, HOLD);
  };
  const start = () => { if (!timer) timer = setTimeout(next, i === 0 ? FIRST : HOLD); };
  const stop = () => { clearTimeout(timer); timer = null; };

  let visible = false;
  const sync = () => (visible && !document.hidden ? start() : stop());
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.05 }).observe(home);
  document.addEventListener('visibilitychange', sync);
})();
