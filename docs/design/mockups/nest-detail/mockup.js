// Nest detail mockup (docs/design/nest-detail-view.md). Not shipped. Query: ?theme=light|dark,
// ?frame=desktop|phone-card|phone-layers, ?lang=en|sk. Draws the nest scene into each <svg.scene>.
/* global document, location, getComputedStyle */
'use strict';
(function () {
  const q = new URLSearchParams(location.search);
  const root = document.documentElement;
  root.dataset.theme = q.get('theme') === 'light' ? 'light' : 'dark';
  if (q.get('frame')) root.dataset.frame = q.get('frame');
  const lang = q.get('lang') === 'sk' ? 'sk' : 'en';
  root.lang = lang;

  const NS = 'http://www.w3.org/2000/svg';
  const el = (name, attrs, parent) => {
    const e = document.createElementNS(NS, name);
    for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  };

  // ---------------------------------------------------------------- strings (proposed keys)
  const S = {
    en: {
      status: '49 workers', clock: 'Day 4 04:16', clockShort: 'Day 4 04:16', pause: 'Pause',
      menu: '··· Menu', menuShort: '☰ Menu', tools: 'Tools', pan: 'Pan', brush: 'Brush',
      inspect: 'Inspect', blueprint: 'Blueprint', layers: 'Layers', roomColour: 'Room colour',
      depts: 'Departments', temp: 'Temperature', hum: 'Humidity', co2: 'CO₂', off: 'Off', antsGroup: 'Ants',
      workMarks: 'Mark ants by work', isolateHint: 'Pick a task to show only those ants.',
      soilKey: 'Soil key', broodLong: 'Brood chamber', roomMeta: 'Room 2 · 26 × 12 cm · 30 cm deep',
      roomMetaShort: 'Room 2 · 30 cm deep · 25 °C', prefBrood: 'Preferred brood room',
      antsHere: 'Ants here', broodHere: 'Brood here', eggs: 'Eggs', larvae: 'Larvae', pupae: 'Pupae',
      hungry3: '3 hungry', climate: 'Climate', centre: 'Centre', tagRoom: 'Tag room…',
      colony: 'Colony', workOverTime: 'Work over the last 3 days', ago3: '3 days ago', now: 'now',
      whereWorkers: 'Where the workers are', food: 'Food', home: 'Home', noentry: 'No entry',
      surface: 'Surface',
      mockNote: 'Mockup. Totals from the stub:v4 fixture (49 workers, 30 brood); the split by room and the history are illustrative.',
      t0: 'Idle', t1: 'Forage', t2: 'Nurse', t3: 'Undertake', t4: 'Guard', t5: 'Dig', t6: 'Store', t7: 'Scout',
      queen: 'Queen', brood: 'Brood', pupa: 'Pupae', store: 'Store', midden: 'Midden', entry: 'Entry',
      general: 'Room', digging: 'Digging', tunnels: 'Tunnels', outside: 'Outside',
    },
    sk: {
      status: '49 robotníc', clock: 'Deň 4 04:16', clockShort: 'Deň 4 04:16', pause: 'Pauza',
      menu: '··· Menu', menuShort: '☰ Menu', tools: 'Nástroje', pan: 'Posun', brush: 'Štetec',
      inspect: 'Skúmať', blueprint: 'Plán', layers: 'Vrstvy', roomColour: 'Farba komôr',
      depts: 'Účel komôr', temp: 'Teplota',
      hum: 'Vlhkosť', co2: 'CO₂', off: 'Vypnuté', antsGroup: 'Mravce',
      workMarks: 'Označiť mravce podľa práce', isolateHint: 'Vyber úlohu a uvidíš len tieto mravce.',
      soilKey: 'Legenda pôdy', broodLong: 'Komora plodu', roomMeta: 'Komora 2 · 26 × 12 cm · hĺbka 30 cm',
      roomMetaShort: 'Komora 2 · hĺbka 30 cm · 25 °C', prefBrood: 'Uprednostnená komora plodu',
      antsHere: 'Mravce tu', broodHere: 'Plod tu', eggs: 'Vajíčka', larvae: 'Larvy', pupae: 'Kukly',
      hungry3: '3 hladné', climate: 'Podnebie', centre: 'Vycentrovať', tagRoom: 'Označiť komoru…',
      colony: 'Kolónia', workOverTime: 'Práca za posledné 3 dni', ago3: 'pred 3 dňami', now: 'teraz',
      whereWorkers: 'Kde sú robotnice', food: 'Potrava', home: 'Domov', noentry: 'Zákaz vstupu',
      surface: 'Povrch',
      mockNote: 'Návrh. Súčty z fixtúry stub:v4 (49 robotníc, 30 plodu); rozdelenie po komorách a história sú ilustračné.',
      t0: 'Nečinné', t1: 'Zberačky', t2: 'Ošetrovateľky', t3: 'Hrobárky', t4: 'Strážkyne', t5: 'Kopáčky', t6: 'Skladníčky', t7: 'Pátračky',
      queen: 'Kráľovná', brood: 'Plod', pupa: 'Kukly', store: 'Zásobáreň', midden: 'Smetisko', entry: 'Vchod',
      general: 'Komora', digging: 'Kopanie', tunnels: 'Chodby', outside: 'Vonku',
    },
  };
  const t = (k) => S[lang][k] ?? S.en[k] ?? k;
  document.querySelectorAll('[data-k]').forEach((n) => (n.textContent = t(n.dataset.k)));

  // ---------------------------------------------------------------- meanings
  // Task marks: series colours (dark values; the mark always sits on the dark badge plate).
  const TASKS = [
    { key: 'idle', id: 0, color: '#8a8170' },
    { key: 'forage', id: 1, color: '#e69f00' },
    { key: 'nurse', id: 2, color: '#56b4e9' },
    { key: 'undertake', id: 3, color: '#cc79a7' },
    { key: 'guard', id: 4, color: '#d55e00' },
    { key: 'dig', id: 5, color: '#0072b2' },
    { key: 'store', id: 6, color: '#f0e442' },
    { key: 'scout', id: 7, color: '#009e73' },
  ];
  const TASK = Object.fromEntries(TASKS.map((x) => [x.key, x]));
  // Department tints: the existing ZONE_COLORS of packages/render/src/tokens.ts.
  const DEPT = {
    queen: '#cc79a7', brood: '#f0e442', store: '#56b4e9', midden: '#999999',
    entry: '#e69f00', pupa: '#009e73', guard: '#d55e00', general: null, digging: '#e8d9b5',
  };

  function mark(parent, key, s) {
    const c = TASK[key].color;
    const g = el('g', { class: 'mark' }, parent);
    const w = 0.3 * s;
    switch (key) {
      case 'idle':
        el('circle', { r: 0.5 * s, fill: 'none', stroke: c, 'stroke-width': w }, g);
        break;
      case 'forage':
        el('path', { d: `M0 ${-0.7 * s} L${0.66 * s} ${0.5 * s} L${-0.66 * s} ${0.5 * s}Z`, fill: c }, g);
        break;
      case 'nurse':
        el('circle', { r: 0.6 * s, fill: c }, g);
        break;
      case 'undertake':
        el('path', { d: `M${-0.5 * s} ${-0.5 * s}L${0.5 * s} ${0.5 * s}M${0.5 * s} ${-0.5 * s}L${-0.5 * s} ${0.5 * s}`, stroke: c, 'stroke-width': w * 1.1, 'stroke-linecap': 'round' }, g);
        break;
      case 'guard':
        el('path', { d: `M0 ${-0.75 * s}L${0.75 * s} 0L0 ${0.75 * s}L${-0.75 * s} 0Z`, fill: c }, g);
        break;
      case 'dig':
        el('rect', { x: -0.55 * s, y: -0.55 * s, width: 1.1 * s, height: 1.1 * s, fill: c }, g);
        break;
      case 'store':
        el('rect', { x: -0.72 * s, y: -0.3 * s, width: 1.44 * s, height: 0.6 * s, fill: c }, g);
        break;
      case 'scout':
        el('path', { d: `M0 ${-0.65 * s}V${0.65 * s}M${-0.65 * s} 0H${0.65 * s}`, stroke: c, 'stroke-width': w * 1.1, 'stroke-linecap': 'round' }, g);
        break;
    }
    return g;
  }

  // ---------------------------------------------------------------- the nest (cm, y down from the ground)
  const ROOMS = [
    { id: 5, tag: 'entry', x0: 70, y0: 5, x1: 92, y1: 11 },
    { id: 6, tag: 'midden', x0: 22, y0: 14, x1: 38, y1: 20 },
    { id: 1, tag: 'queen', x0: 62, y0: 26, x1: 88, y1: 36 },
    { id: 2, tag: 'brood', x0: 96, y0: 24, x1: 122, y1: 36 },
    { id: 3, tag: 'store', x0: 32, y0: 30, x1: 54, y1: 39 },
    { id: 4, tag: 'pupa', x0: 96, y0: 50, x1: 118, y1: 58 },
    { id: 7, tag: 'general', x0: 40, y0: 52, x1: 56, y1: 58 },
  ];
  const TUNNELS = [
    [78, -1, 81, 56], [38, 16.5, 78, 18.2], [88, 29, 96, 31], [54, 34, 78, 35.7],
    [81, 53, 96, 54.7], [56, 55, 78, 56.6], [118, 53, 128, 54.7],
  ];
  const DIGFRONT = { x0: 128, y0: 50, x1: 140, y1: 58 };
  // [x, y, task, heading deg, carry]  (41 inside; 8 outside)
  const ANTS = [
    [73, 9, 'forage', 180, 'sugar'], [88, 8.5, 'forage', 0], [84, 7, 'guard', 90], [76, 9.3, 'idle', 20],
    [79.5, 1.8, 'guard', -90], [79.5, 13, 'guard', 90],
    [66, 29.5, 'nurse', 10], [71, 34, 'nurse', 200], [64.5, 33.5, 'nurse', -60], [74.5, 29, 'nurse', 160],
    [84, 30, 'idle', 30], [86, 34, 'idle', 200],
    [98.5, 27, 'nurse', 0], [103, 30.5, 'nurse', 40], [108.5, 27, 'nurse', -20], [112, 33, 'nurse', 180],
    [116.5, 28, 'nurse', 90], [119.5, 33, 'nurse', 200], [106, 34.5, 'nurse', 0],
    [100, 34, 'idle', 70], [113.5, 30, 'idle', 150], [120, 26.5, 'idle', 270],
    [100, 53, 'nurse', 10], [108, 56, 'nurse', 190], [114, 52, 'nurse', 80], [116, 56.3, 'idle', 0],
    [36, 33, 'forage', 0, 'sugar'], [50, 36.5, 'forage', 180, 'prey'], [40, 37, 'idle', 90],
    [44, 32.5, 'idle', 0], [47.5, 37, 'idle', 220], [52, 32.5, 'store', 270],
    [26, 17, 'undertake', 180], [32.5, 18.3, 'undertake', 0, 'corpse'],
    [60, 17.3, 'forage', 180], [79.5, 22, 'forage', -90, 'prey'], [79.5, 44, 'nurse', 90, 'egg'],
    [124, 53.8, 'dig', 180, 'soil'], [130, 54, 'dig', 0],
    [44, 55.3, 'idle', 0], [51, 56, 'idle', 180],
  ];
  const ROOM_TASKS = {}; // room id -> {task: n}
  const inRoom = (r, x, y) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  for (const a of ANTS) {
    const r = ROOMS.find((r) => inRoom(r, a[0], a[1]));
    const id = r ? r.id : inRoom(DIGFRONT, a[0] - 4, a[1]) || a[0] > 118 ? 'dig' : 'tunnel';
    (ROOM_TASKS[id] ??= {})[a[2]] = (ROOM_TASKS[id]?.[a[2]] ?? 0) + 1;
  }

  function ant(parent, x, y, h, scale, carry) {
    const g = el('g', { transform: `translate(${x} ${y}) rotate(${h}) scale(${scale})`, class: 'ant' }, parent);
    const st = { fill: '#3a2a1a', stroke: '#e8d9b5', 'stroke-width': 0.16 };
    el('ellipse', { cx: -0.85, cy: 0, rx: 0.72, ry: 0.5, ...st }, g);
    el('ellipse', { cx: 0, cy: 0, rx: 0.42, ry: 0.28, ...st }, g);
    el('circle', { cx: 0.7, cy: 0, r: 0.36, ...st }, g);
    if (carry) {
      const col = { sugar: '#56b4e9', prey: '#d55e00', corpse: '#8a8170', egg: '#fbf6ea', soil: '#a8662f' }[carry];
      el('circle', { cx: 1.35, cy: 0, r: 0.42, fill: col, stroke: '#17130e', 'stroke-width': 0.12 }, g);
    }
    return g;
  }

  function buildScene(svg, o) {
    const [vx, , vw, vh] = o.view;
    svg.setAttribute('viewBox', o.view.join(' '));
    svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    const bb = svg.getBoundingClientRect();
    const k = Math.min(bb.width / vw, bb.height / vh); // px per cm
    const px = (n) => n / k;
    const defs = el('defs', {}, svg);
    const hatch = el('pattern', { id: `hatch-${o.id}`, width: 2, height: 2, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
    el('rect', { width: 2, height: 2, fill: '#a8662f' }, hatch);
    el('rect', { width: 0.7, height: 2, fill: '#f0e442' }, hatch);
    const clayP = el('pattern', { id: `clay-${o.id}`, width: 6, height: 2.4, patternUnits: 'userSpaceOnUse' }, defs);
    el('rect', { width: 6, height: 2.4, fill: '#a8662f' }, clayP);
    el('rect', { y: 1.8, width: 6, height: 0.35, fill: '#b9773d' }, clayP);
    const sandP = el('pattern', { id: `sand-${o.id}`, width: 3, height: 3, patternUnits: 'userSpaceOnUse' }, defs);
    el('rect', { width: 3, height: 3, fill: '#e0cb83' }, sandP);
    el('rect', { x: 1, y: 1, width: 0.8, height: 0.8, fill: '#d2bb72' }, sandP);

    // soil
    el('rect', { x: vx - 50, y: -40, width: 400, height: 40, fill: '#26323b' }, svg);
    el('rect', { x: vx - 50, y: 0, width: 400, height: 10, fill: '#573b21' }, svg);
    el('rect', { x: vx - 50, y: 10, width: 400, height: 38, fill: `url(#clay-${o.id})` }, svg);
    el('rect', { x: vx - 50, y: 48, width: 400, height: 80, fill: `url(#sand-${o.id})` }, svg);
    el('path', { d: 'M72 0 Q79.5 -3.2 87 0Z', fill: '#9a8a6e' }, svg);
    for (const [x, y, w, h] of [[20, 44, 4, 3], [140, 70, 5, 4], [60, 66, 3, 2], [128, 24, 4, 3]])
      el('rect', { x, y, width: w, height: h, fill: '#b0b3b9' }, svg);
    el('rect', { ...rectOf(DIGFRONT), fill: `url(#hatch-${o.id})` }, svg);

    // dug air: tunnels, then rooms
    for (const [x0, y0, x1, y1] of TUNNELS) el('rect', { x: x0, y: y0, width: x1 - x0, height: y1 - y0, fill: '#1b1510' }, svg);
    for (const r of ROOMS) {
      el('rect', { ...rectOf(r), rx: 1.6, fill: '#1b1510' }, svg);
      const c = DEPT[r.tag];
      if (c && o.tint) el('rect', { ...rectOf(r), rx: 1.6, fill: c, 'fill-opacity': 0.26 }, svg);
      el('rect', { ...rectOf(r), rx: 1.6, fill: 'none', stroke: '#000', 'stroke-opacity': 0.5, 'stroke-width': px(2.5) }, svg);
      el('rect', {
        ...rectOf(r), rx: 1.6, fill: 'none', stroke: c ?? '#e8d9b5', 'stroke-width': px(1.4),
        ...(c ? {} : { 'stroke-dasharray': `${px(4)} ${px(3)}`, 'stroke-opacity': 0.7 }),
      }, svg);
      if (r.id === o.selected)
        el('rect', { x: r.x0 - px(3), y: r.y0 - px(3), width: r.x1 - r.x0 + px(6), height: r.y1 - r.y0 + px(6), rx: 2.2, fill: 'none', class: 'sel-ring', 'stroke-width': px(2.5) }, svg);
    }

    // brood: eggs and larvae in the brood chamber, pupae in the pupa room
    const brood = el('g', { class: 'brood' }, svg);
    for (let i = 0; i < 12; i++)
      el('ellipse', { cx: 99 + (i % 4) * 1.3 + ((i >> 2) % 2) * 0.6, cy: 31 + (i >> 2) * 1.1, rx: 0.42, ry: 0.3, fill: '#fbf6ea', stroke: '#17130e', 'stroke-width': 0.08 }, brood);
    for (let i = 0; i < 11; i++) {
      const x = 106.5 + (i % 6) * 2.3;
      const y = 29.5 + Math.floor(i / 6) * 3.3;
      el('ellipse', { cx: x, cy: y, rx: 0.85, ry: 0.55, fill: '#f3e3b8', stroke: '#17130e', 'stroke-width': 0.1 }, brood);
      if (i === 2 || i === 5 || i === 9)
        el('circle', { cx: x, cy: y, r: 1.35, fill: 'none', stroke: '#ffc66b', 'stroke-width': px(1.5), 'stroke-dasharray': `${px(3)} ${px(2)}` }, brood);
    }
    for (let i = 0; i < 7; i++)
      el('rect', { x: 98.5 + i * 2.5, y: 54.2, width: 1.2, height: 2.6, rx: 0.6, fill: '#d9b47a', stroke: '#17130e', 'stroke-width': 0.1 }, brood);

    // queen and workers
    ant(svg, 72, 31.5, 15, 2.1);
    const badgeR = px(o.badgePx / 2);
    for (const [x, y, task, h, carry] of ANTS) {
      const dim = o.isolate && o.isolate !== task;
      const g = el('g', { opacity: dim ? 0.28 : 1 }, svg);
      ant(g, x, y, h, o.antScale, carry);
      if (o.marks && !dim) {
        const b = el('g', { transform: `translate(${x} ${y - o.antScale * 0.9 - badgeR})` }, svg);
        el('circle', { r: badgeR, fill: '#17130e', stroke: '#e8d9b5', 'stroke-width': px(1) }, b);
        mark(b, task, badgeR * 1.05);
      }
    }

    // department chips (screen-constant size)
    const chips = [...ROOMS.map((r) => ({ r, tag: r.tag, id: r.id })), { r: DIGFRONT, tag: 'digging', id: 'dig' }];
    for (const c of chips) chip(svg, c, o, px);
  }

  function chip(svg, c, o, px) {
    const r = c.r;
    const counts = ROOM_TASKS[c.id] ?? {};
    const n = Object.values(counts).reduce((a, b) => a + b, 0);
    const g = el('g', { class: 'chip-g' + (c.id === o.selected ? ' sel' : '') }, svg);
    const h = px(22);
    const pad = px(4);
    const sq = px(14);
    const text = el('text', { class: 'chip-text', 'font-size': px(12), x: 0, y: 0 }, g);
    text.textContent = t(c.tag);
    let tw = text.getComputedTextLength();
    const cnt = el('text', { class: 'chip-count', 'font-size': px(12), x: 0, y: 0 }, g);
    cnt.textContent = n ? String(n) : '';
    const cw = n ? cnt.getComputedTextLength() + px(6) : 0;
    const roomW = r.x1 - r.x0;
    let full = pad + sq + px(5) + tw + px(6) + cw + pad;
    if (o.chipMode === 'auto' && full > roomW + px(6)) {
      text.textContent = '';
      tw = 0;
      full = pad + sq + px(4) + cw + pad - px(2);
    }
    const x = r.x0;
    const y = r.y0 - h - px(3);
    el('rect', { x, y, width: full, height: h, rx: px(5), class: 'chip-plate', 'stroke-width': px(1) }, g).parentNode.insertBefore(g.lastChild, g.firstChild);
    // glyph square
    const color = DEPT[c.tag];
    const gx = x + pad;
    const gy = y + (h - sq) / 2;
    el('rect', { x: gx, y: gy, width: sq, height: sq, rx: px(3), fill: color ?? 'none', stroke: color ? '#17130e' : '#e8d9b5', 'stroke-width': px(1), ...(color ? {} : { 'stroke-dasharray': `${px(2)} ${px(2)}` }), class: color ? '' : 'sq-general' }, g);
    if (c.tag !== 'general') {
      const u = el('use', { href: `#g-${c.tag}`, transform: `translate(${gx + sq * 0.1} ${gy + sq * 0.1}) scale(${(sq * 0.8) / 10})`, fill: '#17130e' }, g);
      u.setAttribute('class', 'glyph');
    }
    text.setAttribute('x', gx + sq + px(5));
    text.setAttribute('y', y + h / 2 + px(4.2));
    cnt.setAttribute('x', gx + sq + px(5) + (tw ? tw + px(6) : 0) - (tw ? 0 : px(1)));
    cnt.setAttribute('y', y + h / 2 + px(4.2));
    g.appendChild(text);
    g.appendChild(cnt);
    // occupancy bar along the bottom edge (by task)
    if (o.bars && n) {
      let bx = x + px(5);
      const bw = full - px(10);
      for (const tk of TASKS) {
        const m = counts[tk.key] ?? 0;
        if (!m) continue;
        const w = (bw * m) / n;
        el('rect', { x: bx, y: y + h - px(3.5), width: Math.max(0, w - px(1)), height: px(2.5), fill: tk.color }, g);
        bx += w;
      }
    }
  }
  const rectOf = (r) => ({ x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 });

  const SCENES = {
    desktop: { id: 'd', view: [20, -10, 122, 128], marks: true, tint: true, chipMode: 'full', bars: true, selected: 2, antScale: 1, badgePx: 11 },
    phone: { id: 'p', view: [58, -6, 70, 68], marks: true, tint: true, chipMode: 'auto', bars: true, selected: 2, antScale: 1, badgePx: 12 },
    'phone-iso': { id: 'pi', view: [60, -3, 68, 38], marks: true, tint: true, chipMode: 'auto', bars: false, selected: 0, antScale: 1, badgePx: 12, isolate: 'nurse' },
  };
  document.querySelectorAll('svg.scene').forEach((svg) => {
    if (getComputedStyle(svg.closest('.frame')).display === 'none') return;
    buildScene(svg, SCENES[svg.dataset.scene]);
  });

  // ---------------------------------------------------------------- legends, stacks, charts
  const totals = { idle: 13, forage: 13, nurse: 15, undertake: 2, guard: 3, dig: 2, store: 1, scout: 0 };
  const inNest = {};
  for (const a of ANTS) inNest[a[2]] = (inNest[a[2]] ?? 0) + 1;
  function markSvg(key, size) {
    const s = el('svg', { viewBox: '-1.3 -1.3 2.6 2.6', width: size, height: size, class: 'badge', 'aria-hidden': 'true' });
    el('circle', { r: 1.15, fill: '#17130e', stroke: '#e8d9b5', 'stroke-width': 0.16 }, s);
    mark(s, key, 1.2);
    return s;
  }
  document.querySelectorAll('.task-legend').forEach((ul) => {
    const iso = ul.dataset.isolate;
    for (const tk of TASKS) {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      if (iso) b.setAttribute('aria-pressed', String(iso === tk.key));
      else b.setAttribute('aria-pressed', 'false');
      if (!inNest[tk.key] && !totals[tk.key]) b.classList.add('empty');
      b.appendChild(markSvg(tk.key, ul.classList.contains('touch') ? 20 : 16));
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = t('t' + tk.id);
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = String(inNest[tk.key] ?? 0);
      b.append(name, n);
      li.appendChild(b);
      ul.appendChild(li);
    }
  });
  document.querySelectorAll('.mk').forEach((m) => m.appendChild(markSvg(m.dataset.task, 14)));
  document.querySelectorAll('.stack').forEach((d) => {
    const [nurse, , idle] = d.dataset.stack.split(',').map(Number);
    const sum = nurse + idle;
    for (const [key, v] of [['nurse', nurse], ['idle', idle]]) {
      const s = document.createElement('span');
      s.dataset.series = 'task-' + TASK[key].id;
      s.style.setProperty('--w', (100 * v) / sum + '%');
      d.appendChild(s);
    }
  });

  // stacked area: 72 hourly samples ending at the fixture's task counts (illustrative history)
  const svgA = document.querySelector('svg.area');
  if (svgA) {
    const N = 72;
    const order = ['nurse', 'idle', 'forage', 'undertake', 'guard', 'dig', 'store'];
    const series = order.map((key) =>
      Array.from({ length: N }, (_, i) => {
        const f = i / (N - 1);
        const day = Math.sin(((i % 24) / 24) * Math.PI * 2 - Math.PI / 2);
        const end = totals[key];
        if (key === 'forage') return Math.max(4, end * (0.8 + 0.2 * f) + 3 * day);
        if (key === 'idle') return Math.max(4, end * (0.9 + 0.1 * f) - 2.5 * day);
        if (key === 'nurse') return end * (0.85 + 0.15 * f) + 0.8 * Math.sin(i / 5);
        if (key === 'dig') return i > 40 && i < 58 ? 4 : end;
        return end;
      }),
    );
    const W = 300, H = 92, max = 52;
    const base = new Array(N).fill(0);
    series.forEach((vals, si) => {
      const top = vals.map((v, i) => base[i] + v);
      const xs = (i) => (i / (N - 1)) * W;
      const ys = (v) => H - (v / max) * H;
      let d = `M0 ${ys(top[0])}`;
      for (let i = 1; i < N; i++) d += `L${xs(i).toFixed(1)} ${ys(top[i]).toFixed(1)}`;
      for (let i = N - 1; i >= 0; i--) d += `L${xs(i).toFixed(1)} ${ys(base[i]).toFixed(1)}`;
      const p = el('path', { d: d + 'Z', 'data-series': 'task-' + TASK[order[si]].id, class: 'area-part' }, svgA);
      p.setAttribute('stroke-width', '0.8');
      top.forEach((v, i) => (base[i] = v));
    });
    for (let d = 1; d < 3; d++) el('line', { x1: (d * W) / 3, x2: (d * W) / 3, y1: 0, y2: H, class: 'grid' }, svgA);
    const leg = document.querySelector('.series-legend');
    for (const key of order) {
      const li = document.createElement('li');
      li.appendChild(markSvg(key, 14));
      const s = document.createElement('span');
      s.textContent = t('t' + TASK[key].id);
      const n = document.createElement('b');
      n.textContent = totals[key];
      li.append(s, n);
      leg.appendChild(li);
    }
  }

  // where the workers are (by department; outside = 8)
  const where = document.querySelector('.where');
  if (where) {
    const rows = [
      ['brood', 10], ['queen', 6], ['store', 6], ['entry', 4], ['pupa', 4],
      ['midden', 2], ['general', 2], ['digging', 2], ['tunnels', 5], ['outside', 8],
    ];
    const bar = document.createElement('div');
    bar.className = 'where-bar';
    const list = document.createElement('ul');
    list.className = 'where-list';
    for (const [k, n] of rows) {
      const s = document.createElement('span');
      s.dataset.dept = k;
      s.style.setProperty('--w', (100 * n) / 49 + '%');
      bar.appendChild(s);
      const li = document.createElement('li');
      const sq = document.createElement('span');
      sq.className = 'dept-sq sm';
      sq.dataset.dept = k;
      if (['queen', 'brood', 'pupa', 'store', 'midden', 'entry', 'digging'].includes(k)) {
        const g = el('svg', { viewBox: '0 0 10 10' }, sq);
        el('use', { href: '#g-' + k }, g);
      }
      const name = document.createElement('span');
      name.textContent = t(k);
      const b = document.createElement('b');
      b.textContent = n;
      li.append(sq, name, b);
      list.appendChild(li);
    }
    where.append(bar, list);
  }
  root.dataset.ready = '1';
})();
