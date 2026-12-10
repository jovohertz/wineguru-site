// Hero tour: Home (discover, learn) → Profile (earn XP, level up) → Library (revisit) → Home.
// The phones show real app captures; this only switches states (CSS does the moving).
// Static with Reduce Motion. Pauses off screen and in background tabs.
(() => {
  const tour = document.querySelector('.tour');
  if (!tour) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) return;

  const phone = (name) => tour.querySelector(`.p-${name}`);
  const home = phone('home');
  const profile = phone('profile');
  const library = phone('library');
  const phones = [home, profile, library];

  const set = (el, s) => { el.dataset.s = String(s); };
  const focus = (name, ms) => {
    tour.dataset.focus = name;
    tour.style.setProperty('--step-ms', `${ms}ms`);
    for (const p of phones) p.classList.toggle('focus', p === phone(name));
    // Restart the caption's progress line
    tour.classList.remove('playing');
    void tour.offsetWidth;
    tour.classList.add('playing');
  };
  // Instantly back to the first state, without animating.
  const reset = (el) => {
    el.classList.add('snap');
    set(el, 0);
    void el.offsetWidth;
    el.classList.remove('snap');
  };

  // A finger: a tap at a point, or a swipe between two points (app points, 390 × 844).
  const tap = (el, x, y) => {
    const t = el.querySelector('.touch');
    t.className = 'touch';
    t.style.setProperty('--tx', x);
    t.style.setProperty('--ty', y);
    void t.offsetWidth;
    t.classList.add('tap');
  };
  const swipe = (el, x, y1, y2) => {
    const t = el.querySelector('.touch');
    t.className = 'touch';
    t.style.setProperty('--tx', x);
    t.style.setProperty('--ty', y1);
    void t.offsetWidth;
    t.classList.add('on', 'move');
    requestAnimationFrame(() => requestAnimationFrame(() => t.style.setProperty('--ty', y2)));
    setTimeout(() => t.classList.remove('on'), 520);
  };

  // The tour, in milliseconds from the start of each loop.
  const HOME = 9600, PROFILE = 6400, LIBRARY = 7600;
  const steps = [
    [0, () => focus('home', HOME)],
    // Discover: swipe through two lessons
    [1300, () => swipe(home, 200, 600, 330)],
    [1450, () => set(home, 1)],
    [2900, () => swipe(home, 200, 600, 330)],
    [3050, () => set(home, 2)],
    // Open the one that looks interesting
    [4500, () => tap(home, 340, 724)],
    [4750, () => set(home, 3)],
    // Learn: play it, answer right
    [6200, () => tap(home, 195, 720)],
    [6450, () => set(home, 4)],
    [7700, () => tap(home, 223, 549)],
    [7950, () => set(home, 5)],
    // Earn XP and level up
    [HOME, () => focus('profile', PROFILE)],
    [HOME + 1000, () => set(profile, 1)],
    [HOME + 2900, () => set(profile, 2)],
    [HOME + 4800, () => set(profile, 3)],
    // Revisit: scroll the words, open a cheat sheet
    [HOME + PROFILE, () => focus('library', LIBRARY)],
    [HOME + PROFILE + 700, () => { set(home, 0); }], // Home quietly back to the start, behind
    [HOME + PROFILE + 1000, () => set(library, 1)],
    [HOME + PROFILE + 4000, () => tap(library, 276, 82)],
    [HOME + PROFILE + 4250, () => set(library, 2)],
    [HOME + PROFILE + 5500, () => tap(library, 280, 356)],
    [HOME + PROFILE + 5750, () => set(library, 3)],
    // …and round again
    [HOME + PROFILE + LIBRARY, () => focus('home', HOME)],
    [HOME + PROFILE + LIBRARY + 1000, () => { reset(profile); reset(library); }],
  ];
  const LOOP = HOME + PROFILE + LIBRARY + 1000;

  let timers = [];
  let running = false;
  const stop = () => { timers.forEach(clearTimeout); timers = []; running = false; tour.classList.remove('playing'); };
  const loop = () => {
    for (const [at, fn] of steps) timers.push(setTimeout(fn, at));
    timers.push(setTimeout(() => { timers = []; loop(); }, LOOP));
  };
  const start = () => {
    if (running) return;
    running = true;
    for (const p of phones) reset(p);
    loop();
  };

  // Load the rest of the screens after the page, then start when the hero is on screen.
  const lazy = [...tour.querySelectorAll('img[data-src]')];
  const ready = () => Promise.all(lazy.map((img) => {
    img.src = img.dataset.src;
    return img.decode().catch(() => {});
  }));
  const go = () => ready().then(() => {
    let visible = false;
    const sync = () => (visible && !document.hidden ? start() : stop());
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; sync(); }, { threshold: 0.25 }).observe(tour);
    document.addEventListener('visibilitychange', sync);
  });
  if (document.readyState === 'complete') go();
  else window.addEventListener('load', go, { once: true });
})();
