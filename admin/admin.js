/* WineGuru admin (wineguru.blog/admin).
 *
 * Signs in with the same email code as the app. Whether you may change
 * anything is decided by the database (public.admins + row-level security),
 * not by this page: the key below is the app's public one.
 *
 * Lessons: edit the copy and pick photos; every save runs the app's own lesson
 * rules (schema.js, built from src/lessons/schema.ts) and keeps the previous
 * version (public.lesson_revisions). Photos: the library in Storage
 * (bucket "photos"), with the WineGuru look and a blurred background made here.
 */
{
  const SUPABASE_URL = 'https://lsjqraeufsurgvzsildi.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_z3GtNTu59wcXeu0646jr_g_6ytUxhxA';
  const LIB = `${SUPABASE_URL}/storage/v1/object/public/photos`;
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const $ = (id) => document.getElementById(id);
  const el = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of kids.flat()) if (c != null) n.append(c);
    return n;
  };
  const toast = (msg) => {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => (t.hidden = true), 2600);
  };

  const state = {
    map: [], // the 200-lesson plan
    lessons: new Map(), // id -> {id, number, title, status}
    contents: new Map(), // id -> content (for "used in")
    photos: [], // rows of public.photos
    inStorage: new Set(), // keys whose file is in the library
    current: null, // {id, status, content, saved}
    sel: -1, // selected card for the preview (-1: title card)
    view: 'lessons',
    topics: null, // the subtag list (public.topics), loaded with the first lesson opened
  };

  /* ---------- Photos: URLs ---------- */
  const photoUrl = (key, bg = false) => `${LIB}/${key}${bg ? '-bg' : ''}.jpg`;
  const seedUrl = (key, bg = false) => `seed/${key}${bg ? '-bg' : ''}.jpg`;
  // The app's own photos are shown from the site's copy until they are in the library.
  const local = new Map(); // just-uploaded photos, shown from memory
  const showUrl = (key, bg = false) => local.get(key + (bg ? '-bg' : '')) ?? (state.inStorage.has(key) ? photoUrl(key, bg) : seedUrl(key, bg));
  const usedIn = (key) => {
    const out = [];
    for (const [id, c] of state.contents) if (JSON.stringify(c).includes(`"${key}"`)) out.push(state.lessons.get(id)?.title ?? id);
    return out;
  };

  /* ---------- Sign in ---------- */
  async function start() {
    const { data } = await sb.auth.getSession();
    if (data.session) return enter(data.session);
    $('signin').hidden = false;
  }
  $('email-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('signin-msg').textContent = '';
    const email = $('email').value.trim();
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) return ($('signin-msg').textContent = 'Could not send a code: ' + error.message);
    $('email-form').hidden = true;
    $('code-form').hidden = false;
    $('code').focus();
  });
  $('code-back').addEventListener('click', () => {
    $('code-form').hidden = true;
    $('email-form').hidden = false;
  });
  $('code-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const { data, error } = await sb.auth.verifyOtp({ email: $('email').value.trim(), token: $('code').value.trim(), type: 'email' });
    if (error) return ($('signin-msg').textContent = 'That code did not work. Check it, or send a new one.');
    enter(data.session);
  });
  $('sign-out').addEventListener('click', async () => {
    if (state.current && dirty() && !confirm('You have unsaved changes. Sign out anyway?')) return;
    await sb.auth.signOut();
    location.reload();
  });

  async function enter(session) {
    const { data: isAdmin } = await sb.rpc('is_admin');
    if (!isAdmin) {
      $('signin').hidden = false;
      $('email-form').hidden = false;
      $('code-form').hidden = true;
      $('signin-msg').textContent = `${session.user.email} is not an admin.`;
      await sb.auth.signOut();
      return;
    }
    $('signin').hidden = true;
    $('app').hidden = false;
    $('who').textContent = session.user.email;
    await Promise.all([loadMap(), loadLessons(), loadPhotos(), loadSheets()]);
    renderList();
    renderPhotos();
    renderSheets();
    const want = location.hash.slice(1);
    if (want && state.lessons.has(want)) openLesson(want);
  }

  /* ---------- Data ---------- */
  async function loadMap() {
    try {
      state.map = await (await fetch('map.json', { cache: 'no-cache' })).json();
    } catch {
      state.map = [];
    }
  }
  async function loadLessons() {
    const { data, error } = await sb.from('lessons').select('id, number, title, status, content').order('number');
    if (error) return toast('Could not load lessons: ' + error.message);
    state.lessons = new Map(data.map((l) => [l.id, { id: l.id, number: l.number, title: l.title, status: l.status }]));
    state.contents = new Map(data.map((l) => [l.id, l.content]));
  }
  async function loadPhotos() {
    const { data, error } = await sb.from('photos').select('*').order('created_at', { ascending: false });
    if (error) return toast('Could not load photos: ' + error.message);
    state.photos = data;
    const { data: files } = await sb.storage.from('photos').list('', { limit: 1000 });
    state.inStorage = new Set((files ?? []).map((f) => f.name.replace(/\.jpg$/, '')).filter((n) => !n.endsWith('-bg')));
    await recoverUnfinished();
    const missing = state.photos.filter((p) => !state.inStorage.has(p.key)).length;
    $('btn-import').hidden = missing === 0;
    $('btn-import').textContent = `Copy the app's ${missing} photos to the library`;
  }

  // An upload is two files, then a record. If the page was left in between, the
  // files are in the library with no record, so the photo is invisible here:
  // add the record now (the size is read from the file itself).
  async function recoverUnfinished() {
    const known = new Set(state.photos.map((p) => p.key));
    const orphans = [...state.inStorage].filter((k) => !known.has(k) && /^[a-z0-9][a-z0-9-]{0,63}$/.test(k));
    let n = 0;
    for (const key of orphans) {
      const size = await new Promise((res) => {
        const img = new Image();
        img.onload = () => res({ width: img.naturalWidth, height: img.naturalHeight });
        img.onerror = () => res(null);
        img.src = photoUrl(key);
      });
      if (!size) continue;
      const row = { key, credit: null, tags: [], ...size };
      const { error } = await sb.from('photos').insert(row);
      if (error) continue;
      state.photos.unshift({ ...row, created_at: new Date().toISOString() });
      n++;
    }
    if (n) toast(`Finished ${n} upload${n > 1 ? 's' : ''} that had been cut off. Give ${n > 1 ? 'them' : 'it'} a name and tags.`);
  }

  /* ---------- Views ---------- */
  document.querySelectorAll('.tab').forEach((t) =>
    t.addEventListener('click', () => {
      state.view = t.dataset.view;
      document.querySelectorAll('.tab').forEach((x) => x.classList.toggle('on', x === t));
      $('lessons-view').hidden = state.view !== 'lessons';
      $('photos-view').hidden = state.view !== 'photos';
      $('sheets-view').hidden = state.view !== 'sheets';
      $('waitlist-view').hidden = state.view !== 'waitlist';
      if (state.view === 'waitlist' && !state.waitlist) loadWaitlist();
      $('lesson-search').hidden = state.view !== 'lessons';
      $('lesson-list').hidden = state.view !== 'lessons';
    }),
  );


  /* ---------- Waitlist: emails from the website form (public.waitlist) ---------- */
  // Read-only for admins, except marking an unsubscribe. Loaded when the tab opens.
  const FROM = { hero: 'Top of page', closing: 'Bottom of page' };
  const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  async function loadWaitlist() {
    $('wl-rows').replaceChildren(el('tr', {}, el('td', { colspan: 5, class: 'muted', text: 'Loading…' })));
    const { data, error } = await sb.from('waitlist').select('id, email, source, created_at, unsubscribed_at').order('created_at', { ascending: false });
    if (error) {
      $('wl-rows').replaceChildren(el('tr', {}, el('td', { colspan: 5, class: 'muted', text: `Couldn't load the waitlist: ${error.message}` })));
      return;
    }
    state.waitlist = data;
    renderWaitlist();
  }
  const activeWaitlist = () => (state.waitlist ?? []).filter((r) => !r.unsubscribed_at);
  function renderWaitlist() {
    const all = state.waitlist ?? [];
    const active = activeWaitlist();
    const week = Date.now() - 7 * 864e5;
    const thisWeek = active.filter((r) => new Date(r.created_at).getTime() >= week).length;
    const bySource = {};
    for (const r of active) bySource[r.source ?? 'other'] = (bySource[r.source ?? 'other'] ?? 0) + 1;
    $('wl-count').textContent = `${active.length} on the list` + (all.length > active.length ? ` · ${all.length - active.length} unsubscribed` : '');
    const stat = (n, label) => el('div', { class: 'wl-stat' }, el('b', { text: String(n) }), el('span', { class: 'muted', text: label }));
    $('wl-stats').replaceChildren(
      stat(active.length, 'on the list'),
      stat(thisWeek, 'joined in the last 7 days'),
      ...Object.entries(bySource).sort((a, b) => b[1] - a[1]).map(([s, n]) => stat(n, `from ${(FROM[s] ?? s).toLowerCase()}`)),
    );
    const q = $('wl-search').value.trim().toLowerCase();
    const rows = all.filter((r) => !q || r.email.toLowerCase().includes(q));
    if (!rows.length) {
      $('wl-rows').replaceChildren(el('tr', {}, el('td', { colspan: 5, class: 'muted', text: all.length ? 'No emails match.' : 'No one has joined yet. Share wineguru.blog!' })));
      return;
    }
    $('wl-rows').replaceChildren(
      ...rows.map((r) =>
        el(
          'tr',
          { class: r.unsubscribed_at ? 'off' : '' },
          el('td', { text: r.email }),
          el('td', { text: dayFmt.format(new Date(r.created_at)) }),
          el('td', { class: 'muted', text: FROM[r.source] ?? r.source ?? '' }),
          el('td', {}, el('span', { class: `chip ${r.unsubscribed_at ? 'planned' : 'published'}`, text: r.unsubscribed_at ? 'Unsubscribed' : 'Subscribed' })),
          el('td', {}, el('button', { class: 'link', text: r.unsubscribed_at ? 'Resubscribe' : 'Mark unsubscribed', onclick: () => toggleUnsub(r) })),
        ),
      ),
    );
  }
  async function toggleUnsub(r) {
    const value = r.unsubscribed_at ? null : new Date().toISOString();
    if (value && !confirm(`Mark ${r.email} as unsubscribed? They won't be included when you copy or download the list.`)) return;
    const { error } = await sb.from('waitlist').update({ unsubscribed_at: value }).eq('id', r.id);
    if (error) return toast(`Couldn't save: ${error.message}`);
    r.unsubscribed_at = value;
    renderWaitlist();
    toast(value ? `${r.email} unsubscribed.` : `${r.email} is back on the list.`);
  }
  $('wl-search').addEventListener('input', renderWaitlist);
  $('wl-refresh').addEventListener('click', loadWaitlist);
  $('wl-copy').addEventListener('click', async () => {
    const list = activeWaitlist().map((r) => r.email);
    if (!list.length) return toast('No one to copy yet.');
    try {
      await navigator.clipboard.writeText(list.join(', '));
      toast(`Copied ${list.length} email${list.length > 1 ? 's' : ''}. Paste them into BCC, never To or Cc.`);
    } catch {
      toast("Couldn't copy. Try Download CSV instead.");
    }
  });
  $('wl-csv').addEventListener('click', () => {
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [['email', 'joined', 'from', 'unsubscribed'], ...(state.waitlist ?? []).map((r) => [r.email, r.created_at, r.source ?? '', r.unsubscribed_at ?? ''])];
    const blob = new Blob([lines.map((l) => l.map(csvCell).join(',')).join('\n') + '\n'], { type: 'text/csv' });
    const a = el('a', { href: URL.createObjectURL(blob), download: `wineguru-waitlist-${new Date().toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
  });

  /* ---------- Cheat sheets: grapes and wine styles on the style scales ---------- */
  // public.sheet_items. Each is placed in the app once its person finishes any
  // lesson in "Placed by". New ones start as drafts (only admins see them).
  const SCALES = [
    ['body', 'Body', 'Light', 'Full'],
    ['tannin', 'Tannin', 'Soft', 'Grippy'],
    ['acidity', 'Acidity', 'Round', 'Zingy'],
    ['sweetness', 'Sweetness', 'Bone dry', 'Lusciously sweet'],
  ];
  const CARD_FIELDS = [
    ['blurb', 'One line (shown when tapped on a chart)', 'text'],
    ['origin', 'Comes from', 'text'],
    ['sayIt', 'Say it (pronunciation)', 'text'],
    ['story', 'Its story (two or three sentences)', 'long'],
    ['didYouKnow', 'Did you know?', 'long'],
    ['aromaGroups', 'Flavours: Group: note 3, note 2; Group: note 1 (3 = most noticeable)', 'aromas'],
    ['alcohol', 'Alcohol, 1 (low) to 5 (high)', 'level'],
    ['regions', 'Where to find it (comma-separated)', 'list'],
    ['pairs', 'Goes with (comma-separated)', 'list'],
    ['serve', 'Serve at', 'text'],
    ['glass', 'Glass', 'text'],
    ['tip', 'Tip (one line)', 'text'],
  ];
  // "Fruit: Cherry 3, Raspberry 2; Earth: Mushroom 2" <-> [{group, notes: [[name, n]]}]
  const aromasToText = (groups) => (groups ?? []).map((g) => `${g.group}: ${g.notes.map(([n, i]) => `${n} ${i}`).join(', ')}`).join('; ');
  const textToAromas = (t) =>
    t.split(';').map((part) => {
      const [group, rest] = part.split(':');
      if (!group?.trim() || !rest) return null;
      const notes = rest.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
        const m = x.match(/^(.*?)\s+([1-3])$/);
        return m ? [m[1].trim(), Number(m[2])] : [x, 2];
      });
      return notes.length ? { group: group.trim(), notes } : null;
    }).filter(Boolean);
  const DOTS = { red: '#C2475A', white: '#D9C27A', sparkling: '#E6D9A8', sweet: '#C98A2E' };
  state.sheets = []; // rows of public.sheet_items
  state.sheetSel = null; // id
  state.sheetDraft = null; // the row being edited (a copy)

  async function loadSheets() {
    const { data, error } = await sb.from('sheet_items').select('*').order('sort');
    if (error) return toast('Could not load cheat sheets: ' + error.message);
    state.sheets = data ?? [];
  }

  function renderSheets() {
    const list = $('sh-list');
    list.textContent = '';
    const drafts = state.sheets.filter((r) => r.status === 'draft').length;
    $('sh-count').textContent = `${state.sheets.length} items · ${drafts} draft${drafts === 1 ? '' : 's'}`;
    $('sh-publish-all').disabled = !drafts;
    for (const [kind, head] of [['grape', 'Grapes'], ['style', 'Wine styles (sweetness)']]) {
      list.append(el('div', { class: 'batch-h', text: head }));
      for (const r of state.sheets.filter((x) => x.kind === kind)) {
        const vals = SCALES.filter(([k]) => r[k] != null).map(([k, l]) => `${l[0]}${r[k]}`).join(' ');
        list.append(
          el('button', { class: 'li' + (r.id === state.sheetSel ? ' on' : ''), role: 'listitem', onclick: () => openSheet(r.id) },
            el('span', { class: 'sh-dot', style: `background:${DOTS[r.colour]}` }),
            el('span', { class: 't', text: r.name }),
            el('span', { class: 'muted small', text: vals }),
            el('span', { class: 'chip ' + r.status, text: r.status })),
        );
      }
    }
  }

  function openSheet(id) {
    if (state.sheetDraft && state.sheetDirty && !confirm('Discard unsaved changes?')) return;
    state.sheetSel = id;
    const r = state.sheets.find((x) => x.id === id);
    state.sheetDraft = r ? JSON.parse(JSON.stringify(r)) : null;
    state.sheetDirty = false;
    renderSheets();
    renderSheetEditor();
  }

  const lessonTitle = (id) => state.lessons.get(id)?.title;

  function renderSheetEditor() {
    const box = $('sh-edit');
    box.textContent = '';
    const r = state.sheetDraft;
    if (!r) return box.append(el('p', { class: 'muted', text: 'Pick a grape or style on the left.' }));
    const dirty = () => {
      state.sheetDirty = true;
      $('sh-save').disabled = false;
      $('sh-dirty').textContent = 'Unsaved changes';
    };
    const field = (label, input, hint) => el('div', { class: 'f' }, el('label', { text: label }), input, hint ? el('div', { class: 'muted small', text: hint }) : null);
    const text = (key, obj = r, opts = {}) => {
      const i = el('input', { type: 'text', value: obj[key] ?? '', maxlength: opts.max ?? 200, placeholder: opts.ph ?? '' });
      i.addEventListener('input', () => {
        obj[key] = i.value.trim() ? i.value : opts.nullable ? null : '';
        dirty();
        if (key === 'name') $('sh-title').textContent = i.value;
      });
      return i;
    };

    const head = el('div', { class: 'sh-head' },
      el('h2', { id: 'sh-title', text: r.name }),
      el('span', { class: 'chip ' + r.status, text: r.status }),
      el('span', { id: 'sh-dirty', class: 'dirty', role: 'status' }),
      el('span', { class: 'grow' }),
      el('button', { class: 'btn', id: 'sh-status', text: r.status === 'draft' ? 'Publish' : 'Back to draft', onclick: () => setSheetStatus(r.status === 'draft' ? 'published' : 'draft') }),
      el('button', { class: 'btn primary', id: 'sh-save', text: 'Save', disabled: true, onclick: saveSheet }),
    );
    box.append(head);

    const colour = el('select', {}, ...['red', 'white', 'sparkling', 'sweet'].map((c) => el('option', { value: c, text: c, selected: r.colour === c })));
    colour.addEventListener('change', () => ((r.colour = colour.value), dirty(), renderScalePreviews()));
    box.append(el('div', { class: 'sh-grid' },
      field('Name', text('name', r, { max: 60 })),
      field('Short name (for the scales, optional)', text('short_name', r, { max: 24, nullable: true, ph: 'e.g. Cabernet Sauv.' })),
      field('Colour', colour),
      field('Order', (() => { const i = el('input', { type: 'number', value: r.sort, step: 10 }); i.addEventListener('input', () => ((r.sort = Number(i.value) || 0), dirty())); return i; })()),
    ));

    // Placed by: lesson ids, checked against the lessons we know.
    const ub = el('input', { type: 'text', value: (r.unlocked_by ?? []).join(', '), placeholder: 'lesson ids, e.g. bordeaux, loire' });
    const ubHint = el('div', { class: 'muted small' });
    const showUb = () => {
      const ids = ub.value.split(',').map((x) => x.trim()).filter(Boolean);
      const known = ids.map((id) => (lessonTitle(id) ? `✓ ${lessonTitle(id)}` : `✗ ${id}: no such lesson`));
      ubHint.textContent = ids.length ? known.join(' · ') : 'No lesson yet: shows as "arrives with a new lesson soon".';
      ubHint.classList.toggle('bad', ids.some((id) => !lessonTitle(id)));
    };
    ub.addEventListener('input', () => ((r.unlocked_by = ub.value.split(',').map((x) => x.trim()).filter(Boolean)), dirty(), showUb()));
    showUb();
    box.append(el('div', { class: 'f' }, el('label', { text: r.kind === 'grape' ? 'Grape card collected by finishing any of these lessons' : 'Shown as studied after any of these lessons' }), ub, ubHint));
    if (r.kind === 'grape') {
      const li = el('input', { type: 'text', value: (r.lesson_ids ?? []).join(', '), placeholder: 'lesson ids that cover this grape' });
      const liHint = el('div', { class: 'muted small' });
      const showLi = () => {
        const ids = li.value.split(',').map((x) => x.trim()).filter(Boolean);
        liHint.textContent = ids.length ? ids.map((id) => (lessonTitle(id) ? `✓ ${lessonTitle(id)}` : `✗ ${id}: no such lesson`)).join(' · ') : 'None yet.';
        liHint.classList.toggle('bad', ids.some((id) => !lessonTitle(id)));
      };
      li.addEventListener('input', () => ((r.lesson_ids = li.value.split(',').map((x) => x.trim()).filter(Boolean)), dirty(), showLi()));
      showLi();
      box.append(el('div', { class: 'f' }, el('label', { text: 'Lessons with this grape (listed on its card)' }), li, liHint));
      // Ageing window: best from, best until, the best ones up to (years after the vintage).
      const ag = r.ageing ?? [null, null, null];
      const ageInput = (i, label) => {
        const x = el('input', { type: 'number', min: 0, max: 60, value: ag[i] ?? '', 'aria-label': label });
        x.addEventListener('input', () => {
          const v = [0, 1, 2].map((k) => Number(box.querySelector(`[data-age="${k}"]`).value));
          r.ageing = v.every((n) => Number.isFinite(n)) && box.querySelector('[data-age="0"]').value !== '' ? v : null;
          dirty();
        });
        x.dataset.age = i;
        return field(label, x);
      };
      box.append(el('div', { class: 'card-h', style: 'margin-top:18px', text: 'When to open (years after the vintage)' }),
        el('div', { class: 'sh-grid sh-grid3' }, ageInput(0, 'Best from'), ageInput(1, 'Best until'), ageInput(2, 'The best ones up to')));
    }

    // Scales: a slider each, with the item shown among the others on that scale.
    box.append(el('div', { class: 'card-h', style: 'margin-top:18px', text: 'On the scales (0 = low, 100 = high)' }));
    for (const [k, label, low, high] of SCALES) {
      if (r.kind === 'style' && k !== 'sweetness') continue;
      if (r.kind === 'grape' && k === 'sweetness') continue;
      const on = el('input', { type: 'checkbox', checked: r[k] != null });
      const range = el('input', { type: 'range', min: 0, max: 100, step: 5, value: r[k] ?? 50, disabled: r[k] == null, 'aria-label': label });
      const num = el('span', { class: 'sh-num', text: r[k] ?? '–' });
      on.addEventListener('change', () => {
        r[k] = on.checked ? Number(range.value) : null;
        range.disabled = !on.checked;
        num.textContent = r[k] ?? '–';
        dirty();
        renderScalePreviews();
      });
      range.addEventListener('input', () => ((r[k] = Number(range.value)), (num.textContent = r[k]), dirty(), renderScalePreviews()));
      box.append(el('div', { class: 'sh-scale' },
        el('label', { class: 'check' }, on, ` ${label}`),
        el('span', { class: 'muted small', text: low }), range, el('span', { class: 'muted small', text: high }), num,
        el('div', { class: 'sh-track', id: `sh-track-${k}` })));
    }

    if (r.kind === 'grape') {
      box.append(el('div', { class: 'card-h', style: 'margin-top:18px', text: 'Grape card' }));
      r.card = r.card ?? {};
      const grid = el('div', { class: 'sh-grid' });
      for (const [k, label, kind] of CARD_FIELDS) {
        const value = kind === 'list' ? (r.card[k] ?? []).join(', ') : kind === 'aromas' ? aromasToText(r.card[k]) : r.card[k] ?? '';
        const i = kind === 'long' || kind === 'aromas' ? el('textarea', { rows: 3 }) : el('input', { type: kind === 'level' ? 'number' : 'text', min: 1, max: 5, value });
        if (i.tagName === 'TEXTAREA') i.value = value;
        i.addEventListener('input', () => {
          if (kind === 'list') r.card[k] = i.value.split(',').map((x) => x.trim()).filter(Boolean);
          else if (kind === 'aromas') r.card[k] = textToAromas(i.value);
          else if (kind === 'level') i.value ? (r.card[k] = Math.max(1, Math.min(5, Number(i.value)))) : delete r.card[k];
          else if (i.value.trim()) r.card[k] = i.value;
          else delete r.card[k];
          dirty();
        });
        const f = field(label, i);
        if (kind === 'long' || kind === 'aromas') f.classList.add('wide');
        grid.append(f);
      }
      box.append(grid);
    }
    renderScalePreviews();
  }

  /** Each scale: everything in the same pool as grey dots, this one highlighted, to judge the placement. */
  function renderScalePreviews() {
    const r = state.sheetDraft;
    if (!r) return;
    for (const [k] of SCALES) {
      const t = $(`sh-track-${k}`);
      if (!t) continue;
      t.textContent = '';
      const pool = state.sheets.filter((x) => x.id !== r.id && x[k] != null && (k === 'sweetness' ? x.kind === 'style' : x.kind === 'grape' && x.colour === r.colour));
      t.append(el('span', { class: 'sh-line' }));
      for (const x of pool)
        t.append(el('span', { class: 'sh-pin', style: `left:${x[k]}%`, title: `${x.name}: ${x[k]}` }, el('span', { class: 'sh-pin-l', text: x.short_name ?? x.name })));
      if (r[k] != null) t.append(el('span', { class: 'sh-pin me', style: `left:${r[k]}%;background:${DOTS[r.colour]}` }, el('span', { class: 'sh-pin-l', text: r.short_name ?? r.name })));
    }
  }

  async function saveSheet() {
    const r = state.sheetDraft;
    if (!r.name?.trim()) return toast('Give it a name first.');
    const unknown = (r.unlocked_by ?? []).filter((id) => !lessonTitle(id));
    if (unknown.length) return toast(`No such lesson: ${unknown.join(', ')}`);
    if (r.kind === 'style' && r.sweetness == null) return toast('A wine style needs a place on the sweetness scale.');
    const row = {
      name: r.name.trim(), short_name: r.short_name?.trim() || null, colour: r.colour, sort: r.sort,
      body: r.body, tannin: r.tannin, acidity: r.acidity, sweetness: r.sweetness, card: r.card ?? {}, unlocked_by: r.unlocked_by ?? [],
      ageing: r.ageing ?? null, lesson_ids: r.lesson_ids ?? [],
    };
    if (row.ageing && !(row.ageing[0] <= row.ageing[1] && row.ageing[1] <= row.ageing[2])) return toast('When to open: best from ≤ best until ≤ the best ones up to.');
    const badLessons = row.lesson_ids.filter((id) => !lessonTitle(id));
    if (badLessons.length) return toast(`No such lesson: ${badLessons.join(', ')}`);
    const isNew = !state.sheets.some((x) => x.id === r.id);
    const { data, error } = isNew
      ? await sb.from('sheet_items').insert({ ...row, id: r.id, kind: r.kind, status: 'draft' }).select().single()
      : await sb.from('sheet_items').update(row).eq('id', r.id).select().single();
    if (error) return toast('Not saved: ' + error.message);
    state.sheets = isNew ? [...state.sheets, data] : state.sheets.map((x) => (x.id === r.id ? data : x));
    state.sheets.sort((a, b) => a.sort - b.sort);
    state.sheetDraft = JSON.parse(JSON.stringify(data));
    state.sheetDirty = false;
    toast('Saved');
    renderSheets();
    renderSheetEditor();
  }

  async function setSheetStatus(status) {
    if (state.sheetDirty) return toast('Save your changes first.');
    const r = state.sheetDraft;
    const { data, error } = await sb.from('sheet_items').update({ status }).eq('id', r.id).select().single();
    if (error) return toast('Not changed: ' + error.message);
    state.sheets = state.sheets.map((x) => (x.id === r.id ? data : x));
    state.sheetDraft = JSON.parse(JSON.stringify(data));
    toast(status === 'published' ? `${r.name} is live in the app` : `${r.name} is a draft again`);
    renderSheets();
    renderSheetEditor();
  }

  $('sh-publish-all').addEventListener('click', async () => {
    const drafts = state.sheets.filter((r) => r.status === 'draft');
    if (!drafts.length || !confirm(`Publish all ${drafts.length} drafts? Everyone will see them in the app.`)) return;
    const { error } = await sb.from('sheet_items').update({ status: 'published' }).in('id', drafts.map((r) => r.id));
    if (error) return toast('Not published: ' + error.message);
    await loadSheets();
    toast(`Published ${drafts.length}`);
    state.sheetDraft = state.sheets.find((x) => x.id === state.sheetSel) ?? null;
    renderSheets();
    renderSheetEditor();
  });

  const newSheet = (kind) => {
    const name = prompt(kind === 'grape' ? 'Grape name' : 'Wine style name');
    if (!name?.trim()) return;
    const id = name.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!id || state.sheets.some((x) => x.id === id)) return toast('That one already exists.');
    state.sheetSel = id;
    state.sheetDraft = {
      id, kind, name: name.trim(), short_name: null, colour: kind === 'grape' ? 'red' : 'sweet', status: 'draft',
      body: kind === 'grape' ? 50 : null, tannin: kind === 'grape' ? 50 : null, acidity: kind === 'grape' ? 50 : null, sweetness: kind === 'style' ? 50 : null,
      card: {}, unlocked_by: [], lesson_ids: [], ageing: null, sort: Math.max(0, ...state.sheets.map((x) => x.sort)) + 10,
    };
    renderSheets();
    renderSheetEditor();
    state.sheetDirty = true;
    $('sh-save').disabled = false;
    $('sh-dirty').textContent = 'New: not saved yet';
  };
  $('sh-new-grape').addEventListener('click', () => newSheet('grape'));
  $('sh-new-style').addEventListener('click', () => newSheet('style'));

  /* ---------- Lesson list (the whole map; planned lessons greyed) ---------- */
  $('lesson-search').addEventListener('input', renderList);
  function renderList() {
    const q = $('lesson-search').value.trim().toLowerCase();
    const list = $('lesson-list');
    list.textContent = '';
    const rows = state.map.length
      ? state.map.map((m) => ({ ...m, db: state.lessons.get(m.id) }))
      : [...state.lessons.values()].map((l) => ({ no: l.number, batch: Math.ceil(l.number / 8), theme: '', id: l.id, title: l.title, db: l }));
    // Lessons in the database that the map doesn't know yet.
    for (const l of state.lessons.values()) if (!rows.some((r) => r.id === l.id)) rows.push({ no: l.number, batch: '?', theme: 'Not on the map', id: l.id, title: l.title, db: l });
    let batch = null;
    for (const r of rows) {
      const title = r.db?.title ?? r.title;
      if (q && !`${title} ${r.id}`.toLowerCase().includes(q)) continue;
      if (r.batch !== batch) {
        batch = r.batch;
        list.append(el('div', { class: 'batch-h', text: `Batch ${r.batch}${r.theme ? ' · ' + r.theme : ''}` }));
      }
      const status = r.db ? r.db.status : 'planned';
      const label = { published: 'Live', draft: 'Draft', planned: 'Planned', archived: 'Archived' }[status] ?? status;
      list.append(
        el(
          'button',
          {
            class: `li ${r.db ? '' : 'planned'} ${state.current?.id === r.id ? 'on' : ''}`,
            disabled: !r.db,
            title: r.db ? '' : 'Not written yet',
            onclick: () => openLesson(r.id),
          },
          el('span', { class: 'num', text: String(r.no) }),
          el('span', { class: 't', text: title }),
          r.db ? el('span', { class: 'diff', text: DIFFICULTY[state.contents.get(r.id)?.depth] ?? '' }) : null,
          el('span', { class: `chip ${status}`, text: label }),
        ),
      );
    }
  }

  /* ---------- Editor ---------- */
  // Lesson difficulty, as users will see it. Stored as depth 1–3.
  const DIFFICULTY = { 1: 'Entry', 2: 'Intermediate', 3: 'Pro' };
  function difficultyField(l) {
    const sel = el('select', { 'aria-label': 'Difficulty' }, Object.entries(DIFFICULTY).map(([v, t]) => el('option', { value: v, text: t })));
    sel.value = String(l.depth ?? 1);
    sel.addEventListener('change', () => {
      l.depth = Number(sel.value);
      renderHeader();
    });
    return el('div', { class: 'f' }, el('div', { class: 'lab', text: 'Difficulty (Entry and Intermediate can be a first lesson; Pro never is)' }), sel);
  }
  // Optional animated cover for Home: a GIF or animated WebP in the photo library.
  // The cover photo stays the fallback (Reduce Motion, offline, still loading).
  function motionField(l) {
    const input = el('input', { type: 'file', accept: 'image/gif,image/webp', 'aria-label': 'Upload an animated cover', style: 'display:none' });
    const pick = el('button', { class: 'btn', type: 'button', text: l.motion ? 'Replace GIF' : 'Upload GIF', onclick: () => input.click() });
    input.addEventListener('change', async () => {
      const f = input.files?.[0];
      if (!f) return;
      const ext = f.type === 'image/webp' ? 'webp' : f.type === 'image/gif' ? 'gif' : null;
      if (!ext) return toast('Use a GIF or an animated WebP.');
      if (f.size > 8 * 1024 * 1024) return toast(`That file is ${(f.size / 1048576).toFixed(1)} MB. Keep it under 8 MB (ideally under 4).`);
      if (f.size > 4 * 1024 * 1024 && !confirm(`This GIF is ${(f.size / 1048576).toFixed(1)} MB, heavy for a phone on mobile data. Upload anyway?`)) return;
      const name = `${state.current.id}-motion-${Date.now().toString(36)}.${ext}`;
      uploading++;
      pick.disabled = true;
      pick.textContent = 'Uploading…';
      try {
        const { error } = await within(60000, `Uploading ${name}`, sb.storage.from('photos').upload(name, f, { contentType: f.type, cacheControl: '604800', upsert: false }));
        if (error) return toast('Not uploaded: ' + error.message);
        l.motion = name;
        toast('Uploaded. Save the lesson to keep it.');
        renderEditor();
      } finally {
        uploading--;
        pick.disabled = false;
      }
    });
    const preview = l.motion ? el('img', { class: 'motion-prev', src: `${LIB}/${l.motion}`, alt: 'Animated cover preview' }) : null;
    const remove = l.motion ? el('button', { class: 'btn', type: 'button', text: 'Remove', onclick: () => (delete l.motion, renderEditor()) }) : null;
    return el('div', { class: 'f' },
      el('div', { class: 'lab', text: 'Animated cover (optional): plays on Home while this lesson is on screen; the cover photo shows while it loads and with Reduce Motion' }),
      el('div', { class: 'motion' }, preview, el('div', { class: 'motion-actions' }, pick, remove, input)),
      el('div', { class: 'muted small', text: l.motion ? l.motion : 'A short loop of 2–4 seconds works best, under 4 MB. Animated WebP is much smaller than GIF.' }));
  }

  const dirty = () => state.current && JSON.stringify(state.current.content) !== state.current.saved;
  let uploading = 0;
  window.addEventListener('beforeunload', (e) => {
    if (dirty() || uploading) e.preventDefault();
  });

  async function openLesson(id) {
    if (state.current?.id === id) return;
    if (dirty() && !confirm('You have unsaved changes. Leave this lesson anyway?')) return;
    const { data, error } = await sb.from('lessons').select('id, status, content').eq('id', id).single();
    if (error) return toast('Could not open the lesson: ' + error.message);
    state.current = { id, status: data.status, content: data.content, saved: JSON.stringify(data.content) };
    state.sel = -1;
    history.replaceState(null, '', '#' + id);
    $('empty').hidden = true;
    $('editor').hidden = false;
    $('problems').hidden = true;
    renderEditor();
    renderList();
  }

  function renderHeader() {
    const c = state.current;
    const l = c.content;
    $('ed-title').textContent = l.title;
    const st = $('ed-status');
    st.className = `chip ${c.status}`;
    st.textContent = c.status === 'published' ? 'Live' : c.status === 'draft' ? 'Draft' : c.status;
    $('ed-meta').textContent = `${l.category?.primary ?? ''} · ${l.cards?.length ?? 0} cards · #${l.number}`;
    $('btn-publish').textContent = c.status === 'published' ? 'Unpublish' : 'Publish';
    const d = dirty();
    $('btn-save').disabled = !d;
    $('ed-dirty').textContent = d ? 'Unsaved changes' : '';
  }

  // Field labels, and keys that are structure rather than copy.
  const LABEL = {
    title: 'Title', subject: 'Subject (small line above the title on Home)', promise: 'Promise (under the title on Home and the first screen; add something new, don\'t repeat the title)', text: 'Text', highlight: 'Highlighted words (must be in the text)', body: 'Body',
    question: 'Question', label: 'Label', detail: 'Detail', why: 'Why it is wrong', bonus: 'Extra line when right', headline: 'Headline',
    explanation: 'Explanation', feedback: 'Feedback', minLabel: 'Left end', maxLabel: 'Right end', statement: 'Statement', lead: 'Lead (when)',
    task: 'Task (**bold** for highlights)', notice: 'What to notice', word: 'Word as it appears in the card', term: 'Collected as',
    definition: 'Definition', note: 'The Sommelier’s note (optional, one or two sentences)',
    kicker: 'Small label above the title', name: 'Name', sub: 'Line under the name', a: 'Left side', b: 'Right side', year: 'Year or date', series: 'Series',
  };
  const GROUP = { sides: 'The two sides', rows: 'Rows (label, then each side)', right: 'When right', wrong: 'When wrong', low: 'Answer too low', high: 'Answer too high', bridge: 'Bridge from the previous lesson', realLife: 'Try this' };
  const HIDDEN = new Set(['motion', 'topics', 'id', 'type', 'swatch', 'placeholder', 'scale', 'card', 'category', 'correctId', 'tint', 'depth', 'number', 'minutes', 'tags', 'after', 'illustration', 'secondary', 'primary', 'schema_version', 'map', 'format', 'series']);
  const BIG = new Set(['text', 'title', 'question', 'statement', 'headline']);
  const ORDER = ['subject', 'kicker', 'title', 'text', 'highlight', 'question', 'statement', 'fact', 'body', 'points', 'label', 'detail', 'why', 'minLabel', 'maxLabel', 'stops', 'correctRange', 'options', 'items', 'year', 'sides', 'name', 'sub', 'rows', 'a', 'b', 'note', 'lead', 'task', 'notice', 'word', 'term', 'definition', 'right', 'wrong', 'low', 'high', 'bonus', 'headline', 'explanation', 'feedback', 'photo', 'photos'];
  const ord = (k) => (ORDER.indexOf(k) === -1 ? 99 : ORDER.indexOf(k));
  const TYPE = { hook: 'Hook', statement: 'Statement', teaching: 'Teaching', pickOne: 'Quick pick', slider: 'Slider', reveal: 'Tap to reveal', mythOrFact: 'Myth or fact', story: 'Story', timeline: 'Timeline', compare: 'Side by side' };

  function setAt(path, value) {
    let o = state.current.content;
    for (let i = 0; i < path.length - 1; i++) o = o[path[i]];
    o[path[path.length - 1]] = value;
    renderHeader();
    renderPreview();
  }

  function textField(path, key, value) {
    const ta = el('textarea', { rows: 1, 'aria-label': LABEL[key] ?? key });
    ta.value = value;
    const fit = () => {
      ta.style.height = 'auto';
      ta.style.height = ta.scrollHeight + 2 + 'px';
    };
    ta.addEventListener('input', () => {
      setAt(path, ta.value);
      fit();
    });
    requestAnimationFrame(fit);
    return el('div', { class: `f ${BIG.has(key) ? 'big' : ''}` }, el('div', { class: 'lab', text: LABEL[key] ?? key }), ta);
  }

  // The list on a teaching card: each point is a bold word or two and a one-line detail.
  function pointsEditor(card, pts, path) {
    const g = el('div', { class: 'group' }, el('div', { class: 'group-h', text: 'List (2 to 5 points, shown without bullets)' }));
    pts.forEach((pt, i) => {
      const label = textField([...path, i, 'label'], 'label', pt.label ?? '');
      label.querySelector('.lab').textContent = `Point ${i + 1}: bold words`;
      const detail = textField([...path, i, 'detail'], 'detail', pt.detail ?? '');
      detail.querySelector('.lab').textContent = 'Detail line';
      const rm = el('button', { class: 'x', type: 'button', text: 'Remove point', onclick: () => {
        pts.splice(i, 1);
        if (!pts.length) delete card.points;
        changed();
      } });
      g.append(el('div', { class: 'point' }, label, detail, rm));
    });
    if (pts.length < 5) g.append(el('button', { class: 'btn', type: 'button', text: '+ Add point', onclick: () => (pts.push({ label: '', detail: '' }), changed()) }));
    return g;
  }
  // After a change to the shape (not just text): refresh the editor, the header and the preview.
  function changed() {
    renderEditor();
  }

  function photoSlot(key, onPick, onRemove, caption) {
    const b = el('button', { class: `pic ${key ? 'has' : ''}`, type: 'button', title: key ? `Change photo (${key})` : 'Choose a photo', text: key ? '' : '+' });
    if (key) b.style.backgroundImage = `url("${showUrl(key)}")`;
    b.addEventListener('click', () => openPicker(key, onPick));
    return el('div', { class: 'slot' }, b, el('div', { text: caption ?? key ?? 'No photo' }), key && onRemove ? el('button', { class: 'x', type: 'button', text: 'Remove', onclick: onRemove }) : null);
  }

  // Renders every piece of copy in obj, in a friendly order. Structure stays as it is.
  function fieldsFor(obj, path) {
    const out = [];
    // A teaching card without a list can get one (for a real list of parallel things).
    if (obj.type === 'teaching' && !obj.points) {
      out.push(el('div', { class: 'f' }, el('button', { class: 'btn', type: 'button', text: '+ Add a list under the text', onclick: () => {
        obj.points = [{ label: '', detail: '' }, { label: '', detail: '' }];
        changed();
      } })));
    }
    // A teaching card without a photo still gets a slot to add one.
    if (obj.type === 'teaching' && !('photo' in obj) && !('photos' in obj)) {
      out.push(el('div', { class: 'f' }, el('div', { class: 'lab', text: 'Photo' }), el('div', { class: 'slots' }, photoSlot(null, (key) => (setAt([...path, 'photo'], key), renderEditor())))));
    }
    const keys = Object.keys(obj).sort((a, b) => ord(a) - ord(b));
    for (const k of keys) {
      const v = obj[k];
      const p = [...path, k];
      if (HIDDEN.has(k)) continue;
      if (k === 'photo' || k === 'sendPhoto') {
        const cap = k === 'sendPhoto' ? 'Try this photo' : path.length === 0 ? 'Cover photo' : 'Photo';
        out.push(el('div', { class: 'f' }, el('div', { class: 'lab', text: cap }), el('div', { class: 'slots' }, photoSlot(v, (key) => (setAt(p, key), renderEditor())))));
      } else if (k === 'photos' && Array.isArray(v)) {
        const slots = v.map((key, i) =>
          photoSlot(
            key,
            (nk) => ((v[i] = nk), setAt(p, v), renderEditor()),
            () => (v.splice(i, 1), setAt(p, v), renderEditor()),
            `Photo ${i + 1}`,
          ),
        );
        slots.push(photoSlot(null, (nk) => (v.push(nk), setAt(p, v), renderEditor()), null, 'Add'));
        out.push(el('div', { class: 'f' }, el('div', { class: 'lab', text: 'Photos (shown together)' }), el('div', { class: 'slots' }, slots)));
      } else if (typeof v === 'string') {
        out.push(textField(p, k, v));
      } else if (typeof v === 'boolean') {
        const cb = el('input', { type: 'checkbox' });
        cb.checked = v;
        cb.addEventListener('change', () => setAt(p, cb.checked));
        out.push(el('label', { class: 'correct' }, cb, k === 'fact' ? 'This is a fact (unticked: a myth)' : k));
      } else if (k === 'correctRange' && Array.isArray(v)) {
        const mk = (i) => {
          const inp = el('input', { type: 'number', min: 0, max: 1, step: 0.05, style: 'width:90px' });
          inp.value = v[i];
          inp.addEventListener('change', () => ((v[i] = Number(inp.value)), setAt(p, v)));
          return inp;
        };
        out.push(el('div', { class: 'f' }, el('div', { class: 'lab', text: 'Right answer: from … to … (0 is the left end, 1 the right end)' }), el('div', { class: 'row' }, mk(0), '–', mk(1))));
      } else if (Array.isArray(v) && v.every((x) => typeof x === 'string')) {
        const name = k === 'stops' ? 'Stop' : k === 'takeaways' ? 'Takeaway' : 'Line';
        out.push(el('div', { class: 'group' }, el('div', { class: 'group-h', text: k === 'stops' ? 'Slider stops, left to right' : k === 'takeaways' ? 'Takeaways' : k }), v.map((x, i) => {
          const f = textField([...p, i], 'x', x);
          f.querySelector('.lab').textContent = `${name} ${i + 1}`;
          return f;
        })));
      } else if (k === 'points' && Array.isArray(v)) {
        out.push(pointsEditor(obj, v, p));
      } else if (Array.isArray(v)) {
        const name = { options: 'Option', items: 'Item', keywords: 'Wine word', recap: 'Myth or fact', cards: 'Card' }[k] ?? 'Entry';
        v.forEach((item, i) => {
          const g = el('div', { class: 'group' }, el('div', { class: 'group-h', text: `${name} ${i + 1}` }));
          if (k === 'options' && 'correctId' in obj) {
            const r = el('input', { type: 'radio', name: 'correct-' + path.join('-') });
            r.checked = obj.correctId === item.id;
            r.addEventListener('change', () => ((obj.correctId = item.id), setAt([...path, 'correctId'], item.id)));
            g.append(el('label', { class: 'correct' }, r, 'The right answer'));
          }
          g.append(...fieldsFor(item, [...p, i]));
          out.push(g);
        });
      } else if (v && typeof v === 'object') {
        out.push(el('div', { class: 'group' }, el('div', { class: 'group-h', text: GROUP[k] ?? k }), fieldsFor(v, p)));
      }
    }
    return out;
  }

  function section(title, kids, i) {
    const c = el('section', { class: `card ${state.sel === i ? 'sel' : ''}`, 'data-i': i }, el('div', { class: 'card-h', text: title }), kids);
    c.addEventListener('focusin', () => selectCard(i));
    c.addEventListener('click', () => selectCard(i));
    return c;
  }
  function selectCard(i) {
    if (state.sel === i) return;
    state.sel = i;
    document.querySelectorAll('#fields .card').forEach((c) => c.classList.toggle('sel', Number(c.dataset.i) === i));
    renderPreview();
  }

  /* ---------- Subtags: what a lesson (and each question) covers ---------- */
  const KIND_LABEL = { grape: 'Grape', country: 'Country', region: 'Region', appellation: 'Appellation', style: 'Style', taste: 'Taste', aroma: 'Aroma', making: 'Making', food: 'Food', pairing: 'Pairing', buying: 'Buying and serving' };
  async function loadTopics() {
    const { data, error } = await sb.from('topics').select('id, name, kind, parent_id').order('id');
    state.topics = error ? [] : data;
    if (error) toast('Subtags not loaded: ' + error.message);
  }
  const topicName = (id) => state.topics?.find((t) => t.id === id)?.name ?? id;
  const topicLabel = (t) => `${t.name} · ${KIND_LABEL[t.kind] ?? t.kind}`;
  const slugOf = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

  // Search the list and add; with no match, offer to create a new subtag of the chosen kind.
  function topicAdder(onAdd, exclude) {
    const listId = 'topic-list';
    const input = el('input', { type: 'text', list: listId, placeholder: 'Add: type a grape, region, food…', 'aria-label': 'Add a subtag' });
    const options = el('datalist', { id: listId }, (state.topics ?? []).filter((t) => !exclude.includes(t.id)).map((t) => el('option', { value: topicLabel(t) })));
    const kind = el('select', { 'aria-label': 'Kind, for a new subtag' }, Object.entries(KIND_LABEL).map(([k, v]) => el('option', { value: k, text: v })));
    const find = (v) => (state.topics ?? []).find((t) => topicLabel(t) === v || t.id === v || t.name.toLowerCase() === v.toLowerCase());
    const add = async () => {
      const v = input.value.trim();
      if (!v) return;
      const hit = find(v);
      if (hit) return onAdd(hit.id);
      const id = `${kind.value}:${slugOf(v)}`;
      if (!slugOf(v) || !confirm(`Add "${v}" as a new subtag (${KIND_LABEL[kind.value]})?\nIt joins the list for every lesson.`)) return;
      const { data, error } = await sb.from('topics').insert({ id, name: v }).select('id, name, kind, parent_id').single();
      if (error) return toast('Not added: ' + error.message);
      state.topics.push(data);
      onAdd(data.id);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        add();
      }
    });
    input.addEventListener('change', () => find(input.value.trim()) && add());
    return el('div', { class: 'topic-add' }, input, options, kind, el('button', { class: 'btn', type: 'button', text: 'Add', onclick: add }));
  }

  function topicsField(l) {
    if (!state.topics) {
      loadTopics().then(() => state.current && renderEditor());
      return el('div', { class: 'muted small', text: 'Loading subtags…' });
    }
    const list = l.topics ?? [];
    const set = (next) => {
      if (next.length) l.topics = next;
      else delete l.topics;
      renderEditor();
    };
    const chips = list.map((t) =>
      el('span', { class: `topic ${t.main ? 'main' : ''}` },
        el('button', { type: 'button', class: 'topic-star', 'aria-pressed': String(!!t.main), 'aria-label': `${topicName(t.id)}: ${t.main ? 'main subject' : 'mentioned'}`, title: t.main ? 'Main subject (click: mentioned)' : 'Mentioned (click: main subject)', text: t.main ? '★' : '☆', onclick: () => set(list.map((x) => (x.id === t.id ? (x.main ? { id: x.id } : { id: x.id, main: true }) : x))) }),
        el('span', { text: topicName(t.id) }),
        el('span', { class: 'topic-kind', text: KIND_LABEL[t.id.split(':')[0]] ?? '' }),
        el('button', { type: 'button', class: 'topic-x', 'aria-label': `Remove ${topicName(t.id)}`, text: '×', onclick: () => set(list.filter((x) => x.id !== t.id)) })));
    return el('div', { class: 'f' },
      el('div', { class: 'lab', text: 'Subtags: what this lesson covers, from one shared list. ★ = what it’s mainly about (1–2), the rest are mentioned. They track which grapes, places and ideas each person knows.' }),
      el('div', { class: 'topics' }, chips.length ? chips : el('span', { class: 'muted small', text: 'None yet.' })),
      topicAdder((id) => set(list.some((x) => x.id === id) ? list : [...list, { id }]), list.map((x) => x.id)));
  }

  // Which of the lesson's subtags a question tests (saved with every answer to it).
  function cardTopicsField(l, c) {
    if (c.type !== 'pickOne' && c.type !== 'slider') return null;
    const lt = l.topics ?? [];
    const cur = c.topics ?? [];
    const toggle = (id) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id].slice(0, 8);
      if (next.length) c.topics = next;
      else delete c.topics;
      renderEditor();
    };
    return el('div', { class: 'f' },
      el('div', { class: 'lab', text: 'This question tests (none picked: the lesson’s ★ subtags)' }),
      el('div', { class: 'topics' }, lt.length ? lt.map((t) => el('button', { type: 'button', class: `topic pick ${cur.includes(t.id) ? 'on' : ''}`, 'aria-pressed': String(cur.includes(t.id)), text: topicName(t.id), onclick: () => toggle(t.id) })) : el('span', { class: 'muted small', text: 'Add subtags to the lesson first (Title card).' })));
  }

  function renderEditor() {
    const l = state.current.content;
    const box = $('fields');
    const scroll = box.scrollTop;
    box.textContent = '';
    const top = {};
    for (const k of ['subject', 'title', 'promise', 'photo', 'sendPhoto', 'bridge']) if (k in l) top[k] = l[k];
    box.append(section('Title card', [difficultyField(l), ...fieldsFor(top, []), motionField(l), topicsField(l)], -1));
    // fieldsFor(top) edits copies for bridge; point bridge edits at the real object
    l.cards.forEach((c, i) => box.append(section(`${i + 1} · ${TYPE[c.type] ?? c.type}`, [...fieldsFor(c, ['cards', i]), cardTopicsField(l, c)], i)));
    if (l.realLife) box.append(section('Try this', fieldsFor(l.realLife, ['realLife']), 100));
    if (l.keywords) box.append(section('Wine words', fieldsFor({ keywords: l.keywords }, []), 101));
    if (l.recap) box.append(section('Myth or fact (end of lesson)', fieldsFor({ recap: l.recap }, []), 102));
    if (l.takeaways) box.append(section('Takeaways', fieldsFor({ takeaways: l.takeaways }, []), 103));
    box.scrollTop = scroll;
    renderHeader();
    renderPreview();
  }

  /* ---------- Preview: a sketch of the selected card ---------- */
  function renderPreview() {
    const l = state.current.content;
    const pv = $('pv');
    pv.textContent = '';
    const i = state.sel;
    const card = i >= 0 && i < 100 ? l.cards[i] : null;
    const label = i === -1 ? 'Title card' : card ? `Card ${i + 1}` : { 100: 'Try this', 101: 'Wine words', 102: 'Myth or fact', 103: 'Takeaways' }[i];
    $('pv-label').textContent = 'Preview · ' + label;
    const hero = (key) => {
      const d = el('div', { class: 'bgimg' });
      if (key) d.style.backgroundImage = `url("${showUrl(key)}")`;
      return d;
    };
    const wash = (key) => {
      const d = el('div', { class: 'wash' });
      if (key) d.style.backgroundImage = `url("${showUrl(key, true)}")`;
      return d;
    };
    const txt = (...k) => el('div', { class: 'txt' }, ...k);
    if (i === -1) {
      pv.append(hero(l.photo), txt(el('div', { class: 'eb', text: `Lesson ${l.number}` }), el('div', { class: 'h xl', text: l.title }), el('div', { class: 'b', text: l.promise ?? '' })));
    } else if (card) {
      const photo = card.photo ?? card.photos?.[0] ?? l.photo;
      if (card.type === 'hook') pv.append(hero(l.photo), txt(el('div', { class: 'h xl', text: card.text })));
      else if (card.type === 'teaching')
        pv.append(hero(photo), txt(el('div', { class: 'h', text: card.title }), el('div', { class: 'b', text: card.body }),
          ...(card.points ?? []).map((pt) => el('div', { class: 'pt' }, el('strong', { text: pt.label }), el('div', { text: pt.detail })))));
      else if (card.type === 'statement') {
        const h = el('div', { class: 'h xl' });
        const at = card.highlight ? card.text.indexOf(card.highlight) : -1;
        if (at >= 0) h.append(card.text.slice(0, at), el('mark', { text: card.highlight }), card.text.slice(at + card.highlight.length));
        else h.textContent = card.text;
        pv.append(wash(l.photo), txt(h));
      } else if (card.type === 'pickOne') pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'Quick pick' }), el('div', { class: 'h', text: card.question }), card.options.map((o) => el('div', { class: `opt ${o.id === card.correctId ? 'ok' : ''}`, text: o.label }))));
      else if (card.type === 'slider') pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'Slider' }), el('div', { class: 'h', text: card.question }), el('div', { class: 'b', text: `${card.minLabel}  ←→  ${card.maxLabel}` }), el('div', { class: 'b', text: (card.stops ?? []).join(' · ') })));
      else if (card.type === 'reveal') pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'Tap to reveal' }), el('div', { class: 'h', text: card.title }), card.items.map((it) => el('div', { class: 'opt', text: it.label }))));
      else if (card.type === 'story') pv.append(hero(card.photo ?? l.photo), txt(el('div', { class: 'eb', text: card.kicker ?? 'The story' }), el('div', { class: 'h', text: card.title }), el('div', { class: 'b', text: card.body })));
      else if (card.type === 'timeline') pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: card.kicker ?? 'How it happened' }), el('div', { class: 'h', text: card.title }), (card.items ?? []).map((it) => el('div', { class: 'pt' }, el('strong', { text: it.year }), el('div', { text: it.text })))));
      else if (card.type === 'compare')
        pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: card.kicker ?? 'Side by side' }), el('div', { class: 'h', text: card.title }),
          el('div', { class: 'opt', text: `${card.sides?.[0]?.name ?? ''}  vs  ${card.sides?.[1]?.name ?? ''}` }),
          ...(card.rows ?? []).map((r) => el('div', { class: 'pt' }, el('strong', { text: r.label }), el('div', { text: `${r.a}  |  ${r.b}` }))),
          ...(card.note ? [el('div', { class: 'pt' }, el('strong', { text: 'The Sommelier’s note' }), el('div', { text: card.note }))] : [])));
      else pv.append(wash(l.photo), txt(el('div', { class: 'h', text: card.text ?? card.title ?? card.question ?? '' })));
    } else if (i === 100 && l.realLife) {
      pv.append(hero(l.sendPhoto ?? l.photo), txt(el('div', { class: 'eb', text: l.realLife.label ?? 'Try this' }), el('div', { class: 'b', text: l.realLife.lead }), el('div', { class: 'h', text: l.realLife.task.replace(/\*\*/g, '') }), el('div', { class: 'b', text: l.realLife.notice })));
    } else if (i === 101) {
      pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'New wine words' }), l.keywords.map((k) => el('div', { class: 'opt', text: `${k.term ?? k.word}: ${k.definition ?? ''}` }))));
    } else if (i === 102) {
      pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'Myth or fact' }), el('div', { class: 'h', text: l.recap[0]?.statement ?? '' })));
    } else {
      pv.append(wash(l.photo), txt(el('div', { class: 'eb', text: 'Takeaways' }), (l.takeaways ?? []).map((t) => el('div', { class: 'b', text: '• ' + t }))));
    }
  }

  /* ---------- Save, publish, history ---------- */
  function check(content) {
    const r = window.WGSchema.parseLesson(content);
    const box = $('problems');
    if (r.ok) {
      box.hidden = true;
      return true;
    }
    box.textContent = '';
    box.append(el('strong', { text: 'Not saved. The app would refuse this lesson:' }), el('ul', {}, r.problems.map((p) => el('li', { text: p }))));
    box.hidden = false;
    return false;
  }
  $('btn-save').addEventListener('click', async () => {
    const c = state.current;
    if (!check(c.content)) return;
    $('btn-save').disabled = true;
    // depth has its own column too (the app's catalog reads it): keep both in step.
    const { error } = await sb.from('lessons').update({ content: c.content, title: c.content.title, depth: c.content.depth ?? 1 }).eq('id', c.id);
    if (error) {
      $('btn-save').disabled = false;
      return toast('Not saved: ' + error.message);
    }
    c.saved = JSON.stringify(c.content);
    state.contents.set(c.id, JSON.parse(c.saved));
    state.lessons.get(c.id).title = c.content.title;
    renderHeader();
    renderList();
    toast(c.status === 'published' ? 'Saved. It is live in the app.' : 'Saved as a draft.');
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 's' && state.current) {
      e.preventDefault();
      if (dirty()) $('btn-save').click();
    }
  });

  $('btn-publish').addEventListener('click', async () => {
    const c = state.current;
    if (dirty()) return toast('Save your changes first.');
    const going = c.status !== 'published';
    if (going && !check(c.content)) return;
    if (!confirm(going ? `Publish "${c.content.title}"? It shows in the app straight away.` : `Unpublish "${c.content.title}"? It disappears from the app.`)) return;
    const patch = going ? { status: 'published', published_at: new Date().toISOString() } : { status: 'draft' };
    const { error } = await sb.from('lessons').update(patch).eq('id', c.id);
    if (error) return toast('Could not change it: ' + error.message);
    c.status = patch.status;
    state.lessons.get(c.id).status = patch.status;
    renderHeader();
    renderList();
    toast(going ? 'Published.' : 'Unpublished. It is a draft again.');
  });

  $('btn-history').addEventListener('click', async () => {
    const c = state.current;
    const { data, error } = await sb.from('lesson_revisions').select('id, replaced_at, status, content').eq('lesson_id', c.id).order('replaced_at', { ascending: false }).limit(50);
    if (error) return toast('Could not load the history: ' + error.message);
    const d = $('dialog');
    d.textContent = '';
    d.append(
      el('div', { class: 'dlg-h' }, el('h2', { text: `History · ${c.content.title}` }), el('button', { class: 'btn', text: 'Close', onclick: () => d.close() })),
      el('p', { class: 'muted', text: 'Each line is the version that a save replaced. Restoring puts it in the editor; nothing changes in the app until you save.' }),
      data.length
        ? el('div', { class: 'hist' }, data.map((r) =>
            el('div', { class: 'row' },
              el('span', { text: `${new Date(r.replaced_at).toLocaleString()} · ${r.content.title}${r.status !== 'published' ? ' (draft)' : ''}` }),
              el('button', { class: 'btn', text: 'Restore', onclick: () => {
                c.content = r.content;
                d.close();
                renderEditor();
                toast('Restored in the editor. Save to make it live.');
              } }),
            )))
        : el('p', { text: 'No earlier versions yet. Every save adds one.' }),
    );
    d.showModal();
  });

  /* ---------- Photo library ---------- */
  $('photo-search').addEventListener('input', renderPhotos);
  const matches = (p, q) => !q || `${p.key} ${(p.tags ?? []).join(' ')} ${p.credit ?? ''}`.toLowerCase().includes(q);
  function tile(p, { pick, onclick } = {}) {
    const img = el('div', { class: 'img' });
    img.style.backgroundImage = `url("${showUrl(p.key)}")`;
    const uses = usedIn(p.key).length;
    return el('button', { class: `tile ${pick ? 'pick' : ''}`, type: 'button', onclick }, img, el('div', { class: 'k', text: p.key }), el('div', { class: 'u', text: uses ? `Used in ${uses} lesson${uses > 1 ? 's' : ''}` : 'Not used yet' }));
  }
  function renderPhotos() {
    const q = $('photo-search').value.trim().toLowerCase();
    const g = $('photo-grid');
    g.textContent = '';
    const list = state.photos.filter((p) => matches(p, q));
    $('ph-count').textContent = `${state.photos.length} photos · drop new ones anywhere here`;
    for (const p of list) g.append(tile(p, { onclick: () => openDetail(p) }));
  }

  function openDetail(p) {
    const d = $('dialog');
    d.textContent = '';
    const img = el('div', { class: 'img' });
    img.style.backgroundImage = `url("${showUrl(p.key)}")`;
    const credit = el('input', { 'aria-label': 'Credit' });
    credit.value = p.credit ?? '';
    const tags = el('input', { 'aria-label': 'Tags' });
    tags.value = (p.tags ?? []).join(', ');
    const uses = usedIn(p.key);
    const name = el('input', { 'aria-label': 'Name', spellcheck: 'false' });
    name.value = p.key;
    d.append(
      el('div', { class: 'dlg-h' }, el('h2', { text: p.key }), el('button', { class: 'btn', text: 'Close', onclick: () => d.close() })),
      el('div', { class: 'detail' }, img, el('div', { class: 'meta' },
        el('div', { class: 'lab muted small', text: 'Name (lowercase letters, numbers and dashes; lessons refer to it by this)' }), name,
        el('div', { class: 'lab muted small', text: 'Credit (where it came from)' }), credit,
        el('div', { class: 'lab muted small', text: 'Tags, for search (comma separated)' }), tags,
        el('div', { class: 'muted small', text: uses.length ? 'Used in: ' + uses.join(', ') : 'Not used in any lesson yet.' }),
        el('div', { class: 'muted small', text: `${p.width ?? '?'} × ${p.height ?? '?'} px · ${state.inStorage.has(p.key) ? 'in the library' : 'bundled with the app only'}` }),
        el('div', { class: 'row' }, el('button', { class: 'btn primary', text: 'Save details', onclick: async (e) => {
          const want = name.value.trim().toLowerCase().replace(/\s+/g, '-');
          if (want !== p.key) {
            e.target.disabled = true;
            const ok = await renamePhoto(p, want);
            e.target.disabled = false;
            if (!ok) return;
          }
          const patch = { credit: credit.value.trim() || null, tags: tags.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean) };
          const { error } = await sb.from('photos').update(patch).eq('key', p.key);
          if (error) return toast('Not saved: ' + error.message);
          Object.assign(p, patch);
          d.close();
          renderPhotos();
          toast('Photo details saved.');
        } }), el('button', { class: 'btn', type: 'button', text: 'Replace image…', onclick: () => replaceImage(p, img, credit) })),
      )),
    );
    d.showModal();
  }

  // Replacing: a new picture under the same name, so every lesson that uses it gets the new one.
  // The look (and the blurred background) is made the same way as for an upload.
  function replaceImage(p, img, credit) {
    const pick = el('input', { type: 'file', accept: 'image/*', hidden: true });
    pick.addEventListener('change', async () => {
      const file = pick.files[0];
      if (!file) return;
      const uses = usedIn(p.key);
      if (uses.length && !confirm(`Replace "${p.key}"? It is used in ${uses.length} lesson${uses.length > 1 ? 's' : ''}, which will show the new picture. Phones that already showed the old one may keep it for a few days.`)) return;
      toast(`Replacing ${p.key}…`);
      uploading++;
      try {
        const look = $('treat').checked;
        const out = await processFile(file, p.key, look);
        for (const [name, blob] of [[`${p.key}.jpg`, out.photo], [`${p.key}-bg.jpg`, out.bg]]) {
          const { error } = await within(60000, `Uploading ${name}`, sb.storage.from('photos').upload(name, blob, { contentType: 'image/jpeg', cacheControl: '3600', upsert: true }));
          if (error) throw error;
        }
        const { error } = await sb.from('photos').update({ width: out.width, height: out.height }).eq('key', p.key);
        if (error) throw error;
        Object.assign(p, { width: out.width, height: out.height });
        local.set(p.key, URL.createObjectURL(out.photo));
        local.set(p.key + '-bg', URL.createObjectURL(out.bg));
        state.inStorage.add(p.key);
        img.style.backgroundImage = `url("${showUrl(p.key)}")`;
        // Suggest a credit from a stock site's file name (pexels-name-123.jpg); saved with Save details.
        const src = file.name.match(/^(pexels|pixabay|unsplash)[-_]/i);
        if (src) credit.value = `${src[1][0].toUpperCase()}${src[1].slice(1).toLowerCase()}: ${file.name}`;
        renderPhotos();
        toast(`Replaced${look ? ', with the WineGuru look' : ''}.${src ? ' Check the credit and press Save details.' : ''}`);
      } catch (e) {
        toast(`Not replaced: ${e.message ?? e}`);
      } finally {
        uploading--;
      }
    });
    pick.click();
  }

  // Renaming: move both files, rename the record, then point every lesson that uses it at the new name.
  const PHOTO_FIELDS = new Set(['photo', 'sendPhoto']);
  function swapKey(v, from, to) {
    if (Array.isArray(v)) return v.map((x) => swapKey(x, from, to));
    if (!v || typeof v !== 'object') return v;
    const out = {};
    for (const [k, x] of Object.entries(v)) {
      if (PHOTO_FIELDS.has(k) && x === from) out[k] = to;
      else if (k === 'photos' && Array.isArray(x)) out[k] = x.map((y) => (y === from ? to : y));
      else out[k] = swapKey(x, from, to);
    }
    return out;
  }
  async function renamePhoto(p, to) {
    const from = p.key;
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(to)) return alert('A name is 1 to 40 characters: lowercase letters, numbers and dashes, starting with a letter or number.'), false;
    if (state.photos.some((x) => x.key === to)) return alert(`There is already a photo called "${to}".`), false;
    if (!state.inStorage.has(from)) return alert('This photo is only bundled with the app so far. Press "Copy the app\'s photos to the library" first, then rename it.'), false;
    const users = [...state.contents].filter(([, c]) => JSON.stringify(swapKey(c, from, to)) !== JSON.stringify(c)).map(([id]) => id);
    if (state.current && users.includes(state.current.id) && dirty()) return alert('Save or undo your changes to the open lesson first: it uses this photo.'), false;
    const live = users.filter((id) => state.lessons.get(id)?.status === 'published').length;
    if (users.length && !confirm(`Rename "${from}" to "${to}"?\n\n${users.length} lesson${users.length > 1 ? 's' : ''} use it${live ? ` (${live} live)` : ''} and will be updated to the new name.`)) return false;
    const bucket = sb.storage.from('photos');
    // 1. Files. If the second move fails, put the first back so nothing is half-renamed.
    let r = await bucket.move(`${from}.jpg`, `${to}.jpg`);
    if (r.error) return alert('Could not rename the file: ' + r.error.message), false;
    r = await bucket.move(`${from}-bg.jpg`, `${to}-bg.jpg`);
    if (r.error) {
      await bucket.move(`${to}.jpg`, `${from}.jpg`);
      return alert('Could not rename the background file: ' + r.error.message), false;
    }
    // 2. The record.
    const { error } = await sb.from('photos').update({ key: to }).eq('key', from);
    if (error) {
      await bucket.move(`${to}.jpg`, `${from}.jpg`);
      await bucket.move(`${to}-bg.jpg`, `${from}-bg.jpg`);
      return alert('Could not rename it: ' + error.message), false;
    }
    p.key = to;
    state.inStorage.delete(from);
    state.inStorage.add(to);
    for (const sfx of ['', '-bg']) if (local.has(from + sfx)) local.set(to + sfx, local.get(from + sfx));
    // 3. Lessons, read fresh so no one else's edit is lost. Each save keeps the old version in History.
    const failed = [];
    for (const id of users) {
      const { data, error: e1 } = await sb.from('lessons').select('content').eq('id', id).single();
      const content = e1 ? null : swapKey(data.content, from, to);
      const e2 = content ? (await sb.from('lessons').update({ content }).eq('id', id)).error : e1;
      if (e2) failed.push(`${state.lessons.get(id)?.title ?? id}: ${e2.message}`);
      else {
        state.contents.set(id, content);
        if (state.current?.id === id) {
          state.current.content = JSON.parse(JSON.stringify(content));
          state.current.saved = JSON.stringify(content);
          renderEditor();
        }
      }
    }
    if (failed.length) alert(`Renamed, but these lessons still use "${from}" and show no photo until you pick it again:\n\n${failed.join('\n')}`);
    else toast(users.length ? `Renamed, and ${users.length} lesson${users.length > 1 ? 's' : ''} updated.` : 'Renamed.');
    return true;
  }

  // The picker: choose a library photo for a slot (or upload one and pick it).
  function openPicker(current, onPick) {
    const d = $('dialog');
    let chosen = current;
    d.textContent = '';
    const search = el('input', { type: 'search', class: 'search', placeholder: 'Search photos: grape, glass, food…' });
    const grid = el('div', { class: 'grid' });
    const draw = () => {
      grid.textContent = '';
      const q = search.value.trim().toLowerCase();
      for (const p of state.photos.filter((x) => matches(x, q))) grid.append(tile(p, { pick: p.key === chosen, onclick: () => ((chosen = p.key), draw()) }));
    };
    search.addEventListener('input', draw);
    const upl = el('input', { type: 'file', accept: 'image/*', hidden: true });
    upl.addEventListener('change', async () => {
      const keys = await uploadFiles([...upl.files]);
      if (keys[0]) chosen = keys[0];
      draw();
    });
    d.append(
      el('div', { class: 'dlg-h' }, el('h2', { text: 'Choose a photo' }),
        el('button', { class: 'btn', text: 'Upload new', onclick: () => upl.click() }), upl,
        el('button', { class: 'btn', text: 'Cancel', onclick: () => d.close() }),
        el('button', { class: 'btn primary', text: 'Use this photo', onclick: () => {
          d.close();
          if (chosen && chosen !== current) onPick(chosen);
        } })),
      search, grid,
    );
    draw();
    d.showModal();
  }

  /* ---------- Uploading: the WineGuru look + the blurred background, made here ---------- */
  const slug = (name) => name.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 36).replace(/-+$/, '') || 'photo';
  const uniqueKey = (base) => {
    const taken = new Set([...state.photos.map((p) => p.key), ...state.inStorage]);
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
  };
  const loadImage = (file) =>
    new Promise((res, rej) => {
      const img = new Image();
      img.onload = () => res(img);
      img.onerror = () => rej(new Error('Not an image we can read'));
      img.src = URL.createObjectURL(file);
    });
  const toBlob = (canvas, q) => new Promise((res) => canvas.toBlob(res, 'image/jpeg', q));
  const hash = (s) => [...s].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) | 0, 7) >>> 0;

  // A port of scripts/photos/treat.py: warm grade, faded blacks, soft contrast,
  // vignette, a faint light leak and film grain.
  function treat(ctx, w, h, key) {
    const im = ctx.getImageData(0, 0, w, h);
    const a = im.data;
    let seed = hash(key);
    const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
    const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
    const side = hash(key + 'leak') % 4;
    const S = (x) => {
      x = Math.min(1, Math.max(0, x));
      x = x + 0.1 * Math.sin(2 * Math.PI * x) * -0.35 + 0.06 * (x - 0.5);
      return 0.09 + x * 0.86;
    };
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        let r = (a[i] / 255) * 1.06, g = a[i + 1] / 255, b = (a[i + 2] / 255) * 0.88;
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        r = S(l + (r - l) * 0.88) + 0.012;
        g = S(l + (g - l) * 0.88);
        b = S(l + (b - l) * 0.88) - 0.01;
        const rr = Math.sqrt(((x - w / 2) / (w / 2)) ** 2 + ((y - h / 2) / (h / 2)) ** 2) / Math.SQRT2;
        const v = 1.06 - 0.32 * rr ** 2.2;
        r *= v; g *= v; b *= v;
        const t = [x / w, 1 - x / w, y / h, 1 - y / h][side];
        const glow = Math.max(0, Math.min(1, 1 - t / 0.35)) ** 2 * 0.3;
        r = 1 - (1 - r) * (1 - glow);
        g = 1 - (1 - g) * (1 - glow * 0.55);
        b = 1 - (1 - b) * (1 - glow * 0.2);
        const n = Math.max(-0.5, Math.min(0.5, (gauss() * 40) / 255)) * 0.12;
        a[i] = Math.max(0, Math.min(255, (r + n) * 255));
        a[i + 1] = Math.max(0, Math.min(255, (g + n) * 255));
        a[i + 2] = Math.max(0, Math.min(255, (b + n) * 255));
      }
    }
    ctx.putImageData(im, 0, 0);
  }

  async function processFile(file, key, look) {
    const img = await loadImage(file);
    const W = 900;
    const H = Math.round((img.naturalHeight * W) / img.naturalWidth);
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, W, H);
    if (look) treat(ctx, W, H, key);
    const photo = await toBlob(c, 0.82);
    // Background: tiny, then scaled up, which blurs it (baked in: the app never blurs at runtime).
    const bw = 320, bh = Math.round((H * bw) / W);
    const tiny = document.createElement('canvas');
    tiny.width = 24;
    tiny.height = Math.max(1, Math.round((H * 24) / W));
    const tctx = tiny.getContext('2d');
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(c, 0, 0, tiny.width, tiny.height);
    const bg = document.createElement('canvas');
    bg.width = bw;
    bg.height = bh;
    const bctx = bg.getContext('2d');
    bctx.imageSmoothingQuality = 'high';
    bctx.filter = 'blur(6px)';
    bctx.drawImage(tiny, -8, -8, bw + 16, bh + 16);
    return { photo, bg: await toBlob(bg, 0.8), width: W, height: H };
  }

  const within = (ms, step, p) =>
    Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${step} took too long. Close other admin tabs, reload, and try again.`)), ms))]);
  async function uploadFiles(files) {
    const done = [];
    uploading++;
    for (const file of files.filter((f) => f.type.startsWith('image/'))) {
      const key = uniqueKey(slug(file.name));
      toast(`Uploading ${key}…`);
      try {
        const out = await processFile(file, key, $('treat').checked);
        const up = async (name, blob) => {
          const { error } = await within(60000, `Uploading ${name}`, sb.storage.from('photos').upload(name, blob, { contentType: 'image/jpeg', cacheControl: '604800', upsert: false }));
          if (error) throw error;
        };
        await up(`${key}.jpg`, out.photo);
        await up(`${key}-bg.jpg`, out.bg);
        const row = { key, credit: null, tags: [], width: out.width, height: out.height };
        const { error } = await within(30000, 'Adding it to the library', sb.from('photos').insert(row));
        if (error) throw error;
        state.photos.unshift({ ...row, created_at: new Date().toISOString() });
        local.set(key, URL.createObjectURL(out.photo));
        local.set(key + '-bg', URL.createObjectURL(out.bg));
        state.inStorage.add(key);
        done.push(key);
      } catch (e) {
        toast(`${file.name}: ${e.message ?? e}`);
      }
    }
    uploading--;
    renderPhotos();
    if (done.length) toast(`Uploaded ${done.length} photo${done.length > 1 ? 's' : ''}. Add a credit and tags by tapping one.`);
    return done;
  }
  $('upload-input').addEventListener('change', (e) => uploadFiles([...e.target.files]));
  const dz = $('dropzone');
  dz.addEventListener('dragover', (e) => (e.preventDefault(), dz.classList.add('drag')));
  dz.addEventListener('dragleave', () => dz.classList.remove('drag'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('drag');
    uploadFiles([...e.dataTransfer.files]);
  });

  // One-time: copy the photos bundled with the app into the library, as they are.
  $('btn-import').addEventListener('click', async () => {
    const todo = state.photos.filter((p) => !state.inStorage.has(p.key));
    let n = 0;
    let failed = '';
    for (const p of todo) {
      try {
        for (const bg of [false, true]) {
          const blob = await (await fetch(seedUrl(p.key, bg))).blob();
          const { error } = await sb.storage.from('photos').upload(`${p.key}${bg ? '-bg' : ''}.jpg`, blob, { contentType: 'image/jpeg', cacheControl: '604800', upsert: true });
          if (error) throw error;
        }
        state.inStorage.add(p.key);
        toast(`Copied ${++n} of ${todo.length}…`);
      } catch (e) {
        failed = `${p.key}: ${e.message ?? e}`;
        break;
      }
    }
    await loadPhotos();
    renderPhotos();
    if (failed) alert(`Copied ${n} of ${todo.length}, then it stopped.\n\n${failed}`);
    else toast(`Copied ${n} photos to the library.`);
  });

  start();
}
