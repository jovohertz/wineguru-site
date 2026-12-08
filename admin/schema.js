var WGSchema = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // ../../../tmp/schema-build/schema-entry.ts
  var schema_entry_exports = {};
  __export(schema_entry_exports, {
    SUPPORTED_SCHEMA_VERSION: () => SUPPORTED_SCHEMA_VERSION,
    parseLesson: () => parseLesson
  });

  // src/theme/tokens.ts
  var tints = {
    lemonLime: "#E4E8A8",
    // acidity
    ruby: "#E9D2CF",
    // red wine lessons
    gold: "#F3E3B5"
    // rich whites, sparkling
  };
  var swatches = {
    white: { dot: "#F4E35E", bg: "#E4E8A8" },
    golden: { dot: "#E0B25A", bg: "#F3E3B5" },
    red: { dot: "#8E2F3A", bg: "#E9D2CF" },
    deepRed: { dot: "#5A1E2B", bg: "#E9D2CF" },
    amber: { dot: "#C98A2E", bg: "#F3E3B5" },
    paleRuby: { dot: "#C2475A", bg: "#E9D2CF" },
    tea: { dot: "#7A4A2A", bg: "#EFE3D3" },
    orange: { dot: "#F0A23A", bg: "#F6E6C8" },
    sparkling: { dot: "#DCE8EE", bg: "#E8EEEA" },
    neutral: { dot: "#D9CFC0", bg: "#EFEAE0" }
  };
  var font = {
    display: "Fraunces_600SemiBold",
    body: "Inter_400Regular",
    medium: "Inter_500Medium",
    semibold: "Inter_600SemiBold"
  };
  var type = {
    statement: { fontFamily: font.display, fontSize: 58, lineHeight: 60, letterSpacing: -1.1 },
    hook: { fontFamily: font.display, fontSize: 36, lineHeight: 40, letterSpacing: -0.36 },
    tryThis: { fontFamily: font.display, fontSize: 33, lineHeight: 36, letterSpacing: -0.5 },
    title: { fontFamily: font.display, fontSize: 32, lineHeight: 36, letterSpacing: -0.32 },
    sheetTitle: { fontFamily: font.display, fontSize: 24, lineHeight: 28 },
    teachingBody: { fontFamily: font.body, fontSize: 21, lineHeight: 30 },
    option: { fontFamily: font.semibold, fontSize: 20, lineHeight: 26 },
    revealBody: { fontFamily: font.body, fontSize: 19, lineHeight: 27 },
    body: { fontFamily: font.body, fontSize: 17, lineHeight: 25 },
    button: { fontFamily: font.semibold, fontSize: 18 },
    small: { fontFamily: font.body, fontSize: 15, lineHeight: 20 },
    eyebrow: { fontFamily: font.semibold, fontSize: 14, letterSpacing: 0.84, textTransform: "uppercase" }
  };

  // src/lessons/types.ts
  var SLIDER_SCALES = ["acidity", "red", "white", "rose", "temperature", "price", "toast"];

  // src/lessons/schema.ts
  var SUPPORTED_SCHEMA_VERSION = 1;
  var CARD_TYPES = ["hook", "statement", "teaching", "pickOne", "slider", "reveal"];
  function cardText(card) {
    const parts = [];
    const walk = (v, key = "") => {
      if (typeof v === "string") {
        if (!["type", "id", "correctId", "swatch", "placeholder", "note", "topics"].includes(key)) parts.push(v);
      } else if (Array.isArray(v)) v.forEach((x) => walk(x, key));
      else if (v && typeof v === "object") Object.entries(v).forEach(([k, x]) => walk(x, k));
    };
    walk(card);
    return parts.join(" ");
  }
  var TOPIC_ID = /^(grape|country|region|appellation|style|taste|aroma|making|food|pairing|buying):[a-z0-9][a-z0-9-]{0,59}$/;
  function parseLesson(raw) {
    const p = [];
    const isStr = (v, max = 600) => typeof v === "string" && v.length > 0 && v.length <= max;
    const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
    if (!isObj(raw)) return { ok: false, problems: ["lesson is not an object"] };
    const l = raw;
    const id = isStr(l.id, 64) && /^[a-z0-9][a-z0-9-]*$/.test(l.id) ? l.id : "?";
    const at = (s) => `${id}: ${s}`;
    if (id === "?") p.push("id missing or invalid");
    if (!(typeof l.number === "number" && l.number > 0)) p.push(at("number missing"));
    if (!isStr(l.title, 120)) p.push(at("title missing"));
    if (!(l.depth === 1 || l.depth === 2 || l.depth === 3)) p.push(at("depth must be 1, 2 or 3"));
    if (!(typeof l.tint === "string" && l.tint in tints)) p.push(at(`unknown tint ${String(l.tint)}`));
    if (!(isObj(l.category) && isStr(l.category.primary) && Array.isArray(l.category.secondary))) p.push(at("category missing"));
    if (!Array.isArray(l.tags)) p.push(at("tags missing"));
    if (!(typeof l.minutes === "number")) p.push(at("minutes missing"));
    if (!Array.isArray(l.cards) || l.cards.length === 0) p.push(at("cards missing"));
    else {
      if (l.cards.length !== 8) p.push(at(`has ${l.cards.length} cards, expected 8`));
      l.cards.forEach((c, i) => {
        const ct = `card ${i + 1}`;
        if (!isObj(c) || !CARD_TYPES.includes(c.type)) return p.push(at(`${ct}: unknown card type`));
        if (c.topics !== void 0 && !(Array.isArray(c.topics) && c.topics.length <= 8 && c.topics.every((t) => typeof t === "string" && TOPIC_ID.test(t)))) p.push(at(`${ct}: topics: up to 8 subtag ids like "grape:pinot-noir"`));
        switch (c.type) {
          case "hook":
            if (!isStr(c.text)) p.push(at(`${ct}: hook text missing`));
            break;
          case "statement":
            if (!isStr(c.text)) p.push(at(`${ct}: statement text missing`));
            if (c.highlight !== void 0 && !(isStr(c.highlight) && c.text?.includes(c.highlight)))
              p.push(at(`${ct}: highlight not found in text`));
            break;
          case "teaching":
            if (!isStr(c.title) || !isStr(c.body)) p.push(at(`${ct}: teaching needs title and body`));
            if (c.points !== void 0) {
              const pts = c.points;
              if (!Array.isArray(pts) || pts.length < 2 || pts.length > 5) p.push(at(`${ct}: a list has 2 to 5 points`));
              else {
                if (!isStr(c.body, 90)) p.push(at(`${ct}: with a list, the body is a short intro (90 characters at most)`));
                pts.forEach((x, j) => {
                  const pt = x;
                  if (!isStr(pt?.label, 24)) p.push(at(`${ct}: point ${j + 1} needs a short bold label (24 characters at most)`));
                  if (!isStr(pt?.detail, 48)) p.push(at(`${ct}: point ${j + 1} needs a one-line detail (48 characters at most)`));
                });
              }
            }
            if (c.photo !== void 0 && !(typeof c.photo === "string" && /^[a-z0-9-]{1,40}$/.test(c.photo))) p.push(at(`${ct}: photo must be a short photo key`));
            if (c.photos !== void 0 && !(Array.isArray(c.photos) && c.photos.length >= 2 && c.photos.length <= 3 && c.photos.every((k) => typeof k === "string" && /^[a-z0-9-]{1,40}$/.test(k))))
              p.push(at(`${ct}: photos must be 2 or 3 short photo keys`));
            break;
          case "pickOne": {
            const opts = Array.isArray(c.options) ? c.options : [];
            if (opts.length < 2 || opts.length > 4) p.push(at(`${ct}: needs 2 to 4 options`));
            const ids = opts.map((o) => o?.id);
            if (new Set(ids).size !== ids.length) p.push(at(`${ct}: duplicate option ids`));
            if (!ids.includes(c.correctId)) p.push(at(`${ct}: correctId not among options`));
            opts.forEach((o) => {
              if (!isStr(o?.label)) p.push(at(`${ct}: option label missing`));
              if (!(typeof o?.swatch === "string" && o.swatch in swatches)) p.push(at(`${ct}: unknown swatch ${String(o?.swatch)}`));
              if (o?.why !== void 0 && !isStr(o.why)) p.push(at(`${ct}: option why must be text`));
            });
            if (!isStr(c.question)) p.push(at(`${ct}: question missing`));
            if (!(isObj(c.right) && isStr(c.right.bonus))) p.push(at(`${ct}: right.bonus missing`));
            if (!(isObj(c.wrong) && isStr(c.wrong.headline) && isStr(c.wrong.explanation))) p.push(at(`${ct}: wrong feedback missing`));
            break;
          }
          case "slider": {
            const r = c.correctRange;
            if (!(Array.isArray(r) && r.length === 2 && r[0] >= 0 && r[1] <= 1 && r[0] < r[1])) p.push(at(`${ct}: correctRange must be 0 <= a < b <= 1`));
            if (!isStr(c.question) || !isStr(c.minLabel, 40) || !isStr(c.maxLabel, 40)) p.push(at(`${ct}: slider needs question and labels`));
            if (c.stops !== void 0 && !(Array.isArray(c.stops) && c.stops.length >= 3 && c.stops.length <= 6 && c.stops.every((t) => isStr(t, 28))))
              p.push(at(`${ct}: stops must be 3 to 6 short labels`));
            if (c.scale !== void 0 && !SLIDER_SCALES.includes(c.scale)) p.push(at(`${ct}: unknown slider scale ${String(c.scale)}`));
            if (!(isObj(c.right) && isStr(c.right.feedback) && isObj(c.wrong) && isStr(c.wrong.feedback))) p.push(at(`${ct}: slider feedback missing`));
            for (const k of ["low", "high"]) {
              const w = isObj(c.wrong) ? c.wrong[k] : void 0;
              if (w !== void 0 && !(isObj(w) && isStr(w.feedback))) p.push(at(`${ct}: wrong.${k} needs feedback`));
            }
            break;
          }
          case "reveal":
            if (!(Array.isArray(c.items) && c.items.length === 3)) p.push(at(`${ct}: needs 3 items`));
            else c.items.forEach((it) => (!isStr(it?.label) || !isStr(it?.body)) && p.push(at(`${ct}: item needs label and body`)));
            if (!isStr(c.title)) p.push(at(`${ct}: title missing`));
            break;
        }
      });
      if (isObj(l.cards[0]) && l.cards[0].type !== "hook") p.push(at("first card should be a hook"));
    }
    const rl = l.realLife;
    if (!(isObj(rl) && isStr(rl.label, 40) && isStr(rl.lead) && isStr(rl.task) && isStr(rl.notice))) p.push(at("realLife card incomplete"));
    if (!(Array.isArray(l.takeaways) && l.takeaways.length === 3 && l.takeaways.every((t) => isStr(t)))) p.push(at("needs exactly 3 takeaways"));
    if (l.promise !== void 0 && !isStr(l.promise, 110)) p.push(at("promise: one short line (110 characters at most)"));
    if (l.subject !== void 0 && !isStr(l.subject, 30)) p.push(at("subject: a few words (30 characters at most)"));
    if (l.bridge !== void 0) {
      const b = l.bridge;
      if (!(typeof b?.after === "string" && /^[a-z0-9-]{1,60}$/.test(b.after) && isStr(b.text, 80))) p.push(at("bridge: { after: lesson id, text: one short line }"));
    }
    if (l.topics !== void 0) {
      const ok = Array.isArray(l.topics) && l.topics.length <= 30 && l.topics.every((t) => isObj(t) && typeof t.id === "string" && TOPIC_ID.test(t.id) && (t.main === void 0 || typeof t.main === "boolean")) && new Set(l.topics.map((t) => t.id)).size === l.topics.length;
      if (!ok) p.push(at('topics: up to 30 different subtags like {"id": "grape:pinot-noir", "main": true}'));
    }
    if (l.motion !== void 0 && !(typeof l.motion === "string" && /^[a-z0-9-]{1,80}\.(gif|webp)$/.test(l.motion))) p.push(at('motion: an animated cover file like "pinot-noir-motion.gif" (.gif or .webp)'));
    for (const k of ["photo", "sendPhoto"])
      if (l[k] !== void 0 && !(typeof l[k] === "string" && /^[a-z0-9-]{1,40}$/.test(l[k]))) p.push(at(`${k}: a short photo key like "white-grapes"`));
    if (l.keywords !== void 0) {
      const cats = isObj(l.category) ? [l.category.primary, ...Array.isArray(l.category.secondary) ? l.category.secondary : []] : [];
      if (!(Array.isArray(l.keywords) && l.keywords.length >= 3 && l.keywords.length <= 10)) p.push(at("keywords: 3 to 10 needed"));
      else
        l.keywords.forEach((k, i) => {
          const card = Array.isArray(l.cards) && typeof k?.card === "number" ? l.cards[k.card] : void 0;
          if (!isStr(k?.word, 30)) p.push(at(`keyword ${i + 1}: word missing or too long`));
          else if (!card) p.push(at(`keyword "${String(k.word)}": card ${String(k?.card)} doesn't exist`));
          else if (!cardText(card).toLowerCase().includes(String(k.word).toLowerCase())) p.push(at(`keyword "${String(k.word)}" doesn't appear on card ${String(k.card)}`));
          if (!cats.includes(k?.category)) p.push(at(`keyword "${String(k?.word)}": category must be one the lesson counts toward`));
          if (k?.term !== void 0 && !isStr(k.term, 40)) p.push(at(`keyword "${String(k?.word)}": term must be short text`));
          if (k?.definition !== void 0 && !isStr(k.definition, 160)) p.push(at(`keyword "${String(k?.word)}": definition must be one or two short sentences`));
        });
    }
    if (l.recap !== void 0) {
      if (!(Array.isArray(l.recap) && l.recap.length === 3)) p.push(at("recap: exactly 3 statements"));
      else
        l.recap.forEach((r, i) => {
          if (!isStr(r?.statement, 120) || typeof r?.fact !== "boolean" || !isStr(r?.why, 160)) p.push(at(`recap ${i + 1}: needs statement, fact (true/false) and why`));
        });
    }
    return p.length ? { ok: false, problems: p } : { ok: true, lesson: l };
  }
  return __toCommonJS(schema_entry_exports);
})();
