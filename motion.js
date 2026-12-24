// Everything that moves apart from the race itself: the pixel portrait, the layers at
// different depths, and the machine's snapshot pulled apart into sheets.
{
  const CREAM = '#fff1d6';
  const $ = (id) => document.getElementById(id);
  const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const hasMouse = matchMedia('(hover: hover)').matches;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const root = document.documentElement;

  // Pointer position from -1 to 1, followed with a short lag so layers glide.
  const pointer = { x: 0, y: 0, toX: 0, toY: 0, pageX: -1e4, pageY: -1e4 };
  let scroll = scrollY;

  // --- Portrait ------------------------------------------------------------

  const rows = PORTRAIT.trim().split('\n');
  const COLS = rows[0].length;
  const ROWS = rows.length;
  const FACE = { x: 0.4 * COLS, y: 0.5 * ROWS, size: 0.24 * COLS };

  const dots = [];
  rows.forEach((row, y) =>
    [...row].forEach((level, x) => {
      if (level === '.') return;
      const fromFace = Math.hypot(x - FACE.x, y - FACE.y) / FACE.size;
      dots.push({
        x,
        y,
        light: parseInt(level, 36) / 35,
        near: Math.exp(-(fromFace ** 2) / 2), // the face sits closer than the shoulders
        chance: Math.random(),
        startX: Math.random(),
        startY: Math.random(),
        dx: 0, // pushed out of place by the pointer
        dy: 0,
        vx: 0,
        vy: 0,
      });
    }),
  );

  const stage = $('stage');
  const canvas = $('pixels');
  const ctx = canvas.getContext('2d');
  let ratio = 1;
  let home = null; // where the portrait sits, in stage coordinates
  let screen = null; // the computer screen it pours into
  let fallFrom = 0;
  let fallTo = 1;
  let assembled = still ? 1 : 0;
  let poured = 0;
  let moving = true;

  // Position inside the stage, ignoring any transforms.
  function place(el) {
    let x = 0;
    let y = 0;
    for (let node = el; node && node !== stage; node = node.offsetParent) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight };
  }

  function measure() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    ratio = Math.min(devicePixelRatio || 1, w > 900 ? 1.5 : 2);
    if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      canvas.style.width = w + 'px';
      canvas.style.height = h + 'px';
    }
    home = place($('portrait'));
    const target = document.querySelector('.box.on .screen') || document.querySelector('.box .screen');
    const spot = place(target);
    if (spot.w) screen = spot;
    fallFrom = Math.max(0, home.y + home.h * 0.55 - innerHeight * 0.75);
    fallTo = Math.max(fallFrom + 200, screen.y - innerHeight * 0.4);
    measureLayers();
    layTrack();
    moving = true;
  }

  function drawPortrait(dt) {
    if (assembled < 1) assembled = clamp(assembled + dt / 1900);
    const goal = still ? 0 : clamp((scroll - fallFrom) / (fallTo - fallFrom));
    poured = Math.abs(goal - poured) < 0.0005 ? goal : mix(poured, goal, 1 - Math.exp(-dt / 90));

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const cell = home.w / COLS;
    const small = screen.w / COLS;
    const reach = Math.max(46, home.w * 0.13);
    const px = pointer.pageX;
    const py = pointer.pageY;
    const loose = [];
    let energy = 0;

    ctx.fillStyle = CREAM;
    for (const dot of dots) {
      const strength = dot.light;
      if (strength < 0.05) continue;

      const drop = smooth(clamp((poured - (1 - dot.y / ROWS) * 0.55 - dot.chance * 0.12) / 0.33));
      if (drop >= 1) continue;

      let x = home.x + (dot.x + 0.5) * cell + pointer.x * (dot.near * 15 - 6);
      let y = home.y + (dot.y + 0.5) * cell + pointer.y * (dot.near * 10 - 4);

      if (assembled < 1) {
        const t = clamp((assembled - dot.chance * 0.35 - (1 - dot.y / ROWS) * 0.2) / 0.45);
        const eased = 1 - (1 - t) ** 4;
        x = mix(dot.startX * stage.clientWidth, x, eased);
        y = mix(home.y + home.h * (0.2 + dot.startY), y, eased);
      }

      if (!still && drop === 0) {
        const ax = x + dot.dx - px;
        const ay = y + dot.dy - py;
        const distance = Math.hypot(ax, ay);
        if (distance < reach && distance > 0) {
          const push = (1 - distance / reach) * 3.2;
          dot.vx += (ax / distance) * push;
          dot.vy += (ay / distance) * push;
        }
        dot.vx = (dot.vx - dot.dx * 0.05) * 0.84;
        dot.vy = (dot.vy - dot.dy * 0.05) * 0.84;
        dot.dx += dot.vx;
        dot.dy += dot.vy;
        energy = Math.max(energy, Math.abs(dot.vx) + Math.abs(dot.vy));
        x += dot.dx;
        y += dot.dy;
      }

      let size = Math.sqrt(strength) * cell * 1.03;
      if (drop > 0) {
        x = mix(x, screen.x + (dot.x + 0.5) * small, smooth(clamp(drop * 1.25)));
        y = mix(y, screen.y + (dot.y / ROWS) * screen.h, drop * drop);
        size = mix(size, small, drop);
      }
      if (Math.abs(dot.dx) + Math.abs(dot.dy) > 5 && drop === 0) loose.push(x, y, size);
      else ctx.fillRect(x - size / 2, y - size / 2, size, size);
    }

    // Pixels knocked out of place turn yellow until they settle.
    ctx.fillStyle = '#ffcf33';
    for (let i = 0; i < loose.length; i += 3) {
      const size = loose[i + 2];
      ctx.fillRect(loose[i] - size / 2, loose[i + 1] - size / 2, size, size);
    }
    moving = assembled < 1 || poured !== goal || energy > 0.02;
  }

  // --- Layers --------------------------------------------------------------

  const layers = [...document.querySelectorAll('[data-depth]')].map((el) => ({
    el,
    depth: +el.dataset.depth,
    dragX: 0,
    dragY: 0,
  }));
  const slider = document.querySelector('[data-slide]');
  const nested = [...document.querySelectorAll('[data-nest] > *')];
  const nest = $('nest');
  const stack = $('stack');
  const sheets = [...document.querySelectorAll('.sheet')];
  const drifting = still ? [] : [...document.querySelectorAll('[data-drift]')];
  const spots = new Map();
  let picked = -1;

  function measureLayers() {
    for (const el of [stack, nest, ...drifting]) {
      const r = el.getBoundingClientRect();
      const moved = parseFloat((el.style.translate || '0 0').split(' ')[1]) || 0;
      spots.set(el, r.top - moved + scrollY + r.height / 2);
    }
  }

  // How far an element's middle is through the window: 0 at the bottom, 1 at the top.
  const progress = (el) => clamp(1 - (spots.get(el) - scroll) / innerHeight, -0.2, 1.2);

  function moveLayers() {
    if (scroll < stage.clientHeight) {
      for (const { el, depth, dragX, dragY } of layers) {
        const x = pointer.x * depth * -13 + dragX;
        const y = pointer.y * depth * -9 - (still ? 0 : scroll * depth * 0.16) + dragY;
        el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
        if ('roll' in el.dataset) el.style.rotate = `${(scroll * 0.5 + pointer.x * 20).toFixed(1)}deg`;
      }
      if (!still) slider.style.backgroundPositionX = `${(-scroll * 0.6) % 80}px`;
    }

    const open = still ? 1 : smooth(clamp((progress(stack) - 0.12) / 0.4));
    const gap = mix(8, innerWidth < 860 ? 66 : 92, open);
    sheets.forEach((sheet, i) => {
      const lift = i === picked ? 46 : 0;
      sheet.style.transform =
        `rotateX(${(56 - pointer.y * 7).toFixed(1)}deg) rotateZ(${(-34 + pointer.x * 9).toFixed(1)}deg) ` +
        `translate3d(${lift}px, ${-lift}px, ${((i - 2) * gap).toFixed(1)}px)`;
    });

    for (const el of drifting) {
      const depth = +el.dataset.drift;
      const y = innerWidth < 640 ? 0 : (progress(el) - 0.5) * depth * 70;
      el.style.translate = `${(pointer.x * depth * -6).toFixed(1)}px ${y.toFixed(1)}px`;
    }

    const slide = still ? 0 : progress(nest) - 0.5;
    nested.forEach((el, i) => {
      const depth = i + 1;
      el.style.translate = `${(pointer.x * depth * -9).toFixed(1)}px ${((pointer.y * -6 - slide * 34) * depth).toFixed(1)}px`;
    });
  }

  document.querySelectorAll('#sections [data-part]').forEach((row) => {
    const pick = (part) => () => {
      picked = part;
      sheets.forEach((sheet, i) => sheet.classList.toggle('picked', i === picked));
      wake();
    };
    row.onpointerenter = pick(+row.dataset.part);
    row.onpointerleave = pick(-1);
  });

  // The windows can be dragged by their title bars.
  let topmost = 5;
  for (const layer of layers) {
    const bar = layer.el.querySelector?.('.bar');
    if (!bar) continue;
    bar.onpointerdown = (event) => {
      bar.setPointerCapture(event.pointerId);
      layer.el.style.zIndex = ++topmost;
      const fromX = event.clientX - layer.dragX;
      const fromY = event.clientY - layer.dragY;
      bar.onpointermove = (move) => {
        layer.dragX = move.clientX - fromX;
        layer.dragY = move.clientY - fromY;
        wake();
      };
    };
    bar.onpointerup = bar.onpointercancel = () => (bar.onpointermove = null);
  }

  // --- The track and the car -----------------------------------------------

  // Corners as [across, down], both from 0 to 1. The last one is the finish line.
  const CORNERS = [
    [0.3, -0.02], [0.52, 0.03], [0.06, 0.075], [0.4, 0.125], [0.93, 0.17], [0.9, 0.24], [0.14, 0.3],
    [0.08, 0.37], [0.6, 0.43], [0.94, 0.5], [0.5, 0.56], [0.05, 0.63], [0.3, 0.7], [0.95, 0.77],
    [0.72, 0.84], [0.1, 0.9], [0.5, 1],
  ];
  const circuit = $('circuit');
  const racer = $('racer');
  const tracks = [...document.querySelectorAll('[data-track]')];
  let route = []; // points along the track, for finding the car's place quickly
  let carAt = 0;
  let trackSize = '';
  let words = []; // where the text is, so the car can dim as it passes underneath

  function layTrack() {
    const w = document.documentElement.clientWidth;
    const h = document.body.offsetHeight;
    words = [...document.querySelectorAll('h1, h2, h3, section p, .greeting p, #sections, .drive span, figcaption')].map((el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left - 14, right: r.right + 14, top: r.top + scrollY - 14, bottom: r.bottom + scrollY + 14 };
    });
    if (trackSize === w + 'x' + h) return;
    trackSize = w + 'x' + h;
    circuit.setAttribute('width', w);
    circuit.setAttribute('height', h);
    // the finish line sits just above the watch and lap time
    CORNERS.at(-1)[1] = ($('lap').parentElement.getBoundingClientRect().top + scrollY - 34) / h;
    let d = '';
    CORNERS.forEach(([across, down], i) => {
      const x = across * w;
      const y = down * h;
      if (!i) return (d = `M${x} ${y}`);
      const [px, py] = [CORNERS[i - 1][0] * w, CORNERS[i - 1][1] * h];
      const bend = (y - py) * 0.62;
      d += `C${px} ${py + bend} ${x} ${y - bend} ${x} ${y}`;
    });
    for (const path of tracks) path.setAttribute('d', d);

    const total = tracks[0].getTotalLength();
    route = [];
    for (let s = 0; s <= total; s += 8) route.push(tracks[0].getPointAtLength(s));

    const end = route.at(-1);
    let flag = '';
    for (let row = 0; row < 3; row++)
      for (let col = 0; col < 8; col++)
        flag += `<rect x="${end.x - 32 + col * 8}" y="${end.y - 12 + row * 8}" width="8" height="8" fill="${(row + col) % 2 ? '#160609' : '#fff1d6'}"/>`;
    $('finish').innerHTML = flag;
  }

  // Keeps the car a little below the middle of the window, following the road there.
  function drive(dt) {
    if (!route.length) return false;
    const bottom = document.body.offsetHeight - innerHeight;
    const share = bottom > 0 ? clamp(scroll / bottom) : 0;
    const goalY = scroll + innerHeight * mix(0.42, 0.8, share);
    let low = 0;
    let high = route.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (route[mid].y <= goalY) low = mid;
      else high = mid - 1;
    }
    const gap = low - carAt;
    carAt = still || Math.abs(gap) > 500 ? low : carAt + gap * (1 - Math.exp(-dt / 220));
    const at = clamp(Math.round(carAt), 0, route.length - 1);
    const here = route[at];
    const back = route[Math.max(0, at - 3)];
    const front = route[Math.min(route.length - 1, at + 3)];
    const angle = (Math.atan2(front.y - back.y, front.x - back.x) * 180) / Math.PI;
    racer.setAttribute('transform', `translate(${here.x.toFixed(1)} ${here.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
    const under = words.some((t) => here.x > t.left && here.x < t.right && here.y > t.top && here.y < t.bottom);
    racer.classList.toggle('under', under);
    return Math.abs(low - carAt) > 0.6;
  }

  // --- Lap time: top of the page to the bottom --------------------------------

  let lapStarted = 0;
  let lapDone = false;
  addEventListener('scroll', () => {
    if (scrollY < 5) {
      lapStarted = 0;
      lapDone = false;
    } else if (!lapStarted) lapStarted = performance.now();
  }, { passive: true });

  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting || lapDone || !lapStarted) return;
    lapDone = true;
    const lap = (performance.now() - lapStarted) / 1000;
    let best = null;
    try {
      best = +localStorage.getItem('box-box-lap') || null;
      if (!best || lap < best) localStorage.setItem('box-box-lap', lap);
    } catch {
      // storage can be blocked; the lap still counts
    }
    const show = (s) => (s < 60 ? s.toFixed(3) + '\u00a0s' : `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, '0')}`);
    if (!best) $('lap').textContent = `You did a lap of this page in ${show(lap)}.`;
    else if (lap < best) $('lap').textContent = `${show(lap)}. That’s your fastest lap of this page.`;
    else $('lap').textContent = `${show(lap)}. Your fastest lap of this page is ${show(best)}.`;
  }, { threshold: 0.6 }).observe($('lap'));

  // --- One square per byte ---------------------------------------------------

  function drawSquares() {
    const el = $('squares');
    const w = Math.round(el.clientWidth * Math.min(devicePixelRatio || 1, 2));
    if (!w || el.width === w) return;
    const h = Math.round(w / 1.12);
    el.width = w;
    el.height = h;
    const c = el.getContext('2d');
    const across = 70;
    const cell = w / across;
    for (let n = 0; n < 4380; n++) {
      const x = n % across;
      const y = Math.floor(n / across);
      c.fillStyle = n < 38 ? '#ffcf33' : n < 170 ? '#fff1d6' : '#8a2a36';
      const size = cell * (n < 170 ? 0.86 : 0.6);
      c.fillRect((x + 0.5) * cell - size / 2, (y + 0.5) * cell - size / 2, size, size);
    }
  }
  new ResizeObserver(drawSquares).observe($('squares'));

  // --- Photos: pixels on top, the real one underneath -------------------------

  function drawPhoto(button) {
    const el = button.querySelector('canvas');
    const grid = PHOTOS[button.dataset.photo].trim().split('\n');
    const w = Math.round(button.clientWidth * Math.min(devicePixelRatio || 1, 2));
    if (!w || el.width === w) return;
    const cell = w / grid[0].length;
    el.width = w;
    el.height = Math.round(cell * grid.length);
    const c = el.getContext('2d');
    c.fillStyle = CREAM;
    grid.forEach((row, y) =>
      [...row].forEach((level, x) => {
        const size = Math.sqrt(parseInt(level, 36) / 35) * cell;
        if (size > 0.5) c.fillRect((x + 0.5) * cell - size / 2, (y + 0.5) * cell - size / 2, size, size);
      }),
    );
  }
  const photoSizes = new ResizeObserver((entries) => entries.forEach((entry) => drawPhoto(entry.target)));
  document.querySelectorAll('.photo').forEach((button) => {
    button.querySelector('img').src = REAL_PHOTOS[button.dataset.photo];
    photoSizes.observe(button);
    const el = button.querySelector('canvas');
    const hole = button.dataset.photo === 'watch' ? 46 : 120;
    button.onpointermove = (event) => {
      if (event.pointerType !== 'mouse') return;
      const r = button.getBoundingClientRect();
      el.style.setProperty('--x', event.clientX - r.left + 'px');
      el.style.setProperty('--y', event.clientY - r.top + 'px');
      el.style.setProperty('--hole', hole + 'px');
    };
    button.onpointerleave = () => el.style.setProperty('--hole', '0px');
    button.onclick = () => button.setAttribute('aria-pressed', button.getAttribute('aria-pressed') !== 'true');
  });

  // --- Pixel cartoons for the four buttons -------------------------------------

  const CAR = ['11..11..', '.111111.', '11111111', '.111111.', '11..11..'];
  const YELLOW = '#ffcf33';
  const DIM = '#8a2a36';

  function sprite(c, rows, x, y, colour) {
    c.fillStyle = colour;
    rows.forEach((row, j) => [...row].forEach((on, i) => on === '1' && c.fillRect(Math.round(x) + i, Math.round(y) + j, 1, 1)));
  }
  function computer(c, x, y, colour) {
    c.fillStyle = colour;
    c.fillRect(x, y, 18, 1);
    c.fillRect(x, y + 13, 18, 1);
    c.fillRect(x, y, 1, 14);
    c.fillRect(x + 17, y, 1, 14);
    c.fillRect(x + 2, y + 14, 3, 2);
    c.fillRect(x + 13, y + 14, 3, 2);
  }
  // Each takes the step number and draws one frame. 48 steps make a loop, at 12 a second.
  const cartoons = {
    move(c, t) {
      const back = t >= 24;
      const s = clamp(((t % 24) - 8) / 9);
      const x = back ? mix(46, 10, s) : mix(10, 46, s);
      computer(c, 5, 6, s < 0.5 !== back ? CREAM : DIM);
      computer(c, 41, 6, s < 0.5 !== back ? DIM : CREAM);
      sprite(c, CAR, x, 10 - Math.sin(s * Math.PI) * 9, YELLOW);
    },
    kill(c, t) {
      const dead = t >= 14 && t < 42;
      const risen = t >= 22;
      computer(c, 5, dead ? 7 : 6, dead ? DIM : CREAM);
      computer(c, 41, 6, risen ? CREAM : DIM);
      if (t < 14) sprite(c, CAR, 10, 10, YELLOW);
      if (dead) {
        c.fillStyle = CREAM;
        for (let k = 0; k < 3; k++) {
          const rise = (t + k * 4) % 12;
          c.fillRect(10 + k * 3 + (rise % 3), 6 - rise * 0.5, 2, 2);
        }
      }
      if (risen && (t > 27 || t % 2)) sprite(c, CAR, 46, 10, YELLOW);
      if (!risen) for (let k = 0; k < 3; k++) { c.fillStyle = t % 4 < 2 && t < 14 ? YELLOW : DIM; c.fillRect(28 + k * 3, 12, 1, 1); }
    },
    test(c, t) {
      const x = (t * 2) % 48;
      c.fillStyle = DIM;
      c.fillRect(4, 12, 56, 1);
      sprite(c, CAR, 6 + x * 0.9, t % 6 < 3 ? 2 : 5, YELLOW); // the one that keeps moving
      sprite(c, CAR, 6 + x * 0.9, 17, CREAM); // the one that stays put
      if (x > 40) {
        c.fillStyle = CREAM;
        c.fillRect(58, 10, 4, 1);
        c.fillRect(58, 14, 4, 1);
      }
    },
    link(c, t) {
      const s = clamp((t - 8) / 14);
      const out = clamp((t - 30) / 10);
      computer(c, 5, 6, t < 14 ? CREAM : DIM);
      const phone = out > 0 ? CREAM : DIM;
      c.fillStyle = phone;
      c.fillRect(46, 4, 12, 1); c.fillRect(46, 21, 12, 1); c.fillRect(46, 4, 1, 18); c.fillRect(57, 4, 1, 18);
      let k = 0;
      CAR.forEach((row, j) => [...row].forEach((on, i) => {
        if (on !== '1') return;
        k++;
        // the car becomes a line of squares, travels, and is put back together
        const sx = 10 + i, sy = 10 + j, lx = 24 + (k % 20), ly = 13 + (k > 20 ? 1 : 0), ex = 48 + i, ey = 10 + j;
        const x = out ? mix(lx, ex, out) : mix(sx, lx, s);
        const y = out ? mix(ly, ey, out) : mix(sy, ly, s);
        c.fillStyle = YELLOW;
        c.fillRect(Math.round(x), Math.round(y), 1, 1);
      }));
    },
  };
  const visible = new Set();
  const seen = new IntersectionObserver((entries) => entries.forEach((e) => (e.isIntersecting ? visible.add(e.target) : visible.delete(e.target))));
  let step = 0;
  const drawCartoon = (el, t) => {
    const c = el.getContext('2d');
    c.clearRect(0, 0, el.width, el.height);
    cartoons[el.dataset.cartoon](c, t);
  };
  document.querySelectorAll('.cartoon').forEach((el) => {
    seen.observe(el);
    drawCartoon(el, 4);
  });
  if (!still) {
    setInterval(() => {
      step = (step + 1) % 48;
      visible.forEach((el) => drawCartoon(el, step));
    }, 84);
  }

  // --- Live views of the machine -------------------------------------------

  const hex = (n, width) => n.toString(16).toUpperCase().padStart(width, '0');
  const memoryViews = [$('live-memory'), $('sheet-memory')].map((el) => {
    const c = el.getContext('2d');
    return { el, c, image: c.createImageData(el.width, el.height) };
  });
  const screenViews = [$('sheet-screen'), $('nest-screen')].map((el) => el.getContext('2d'));
  let before = null;
  let heat = new Float32Array(4096);
  let drawnAt = 0;

  document.addEventListener('box:frame', ({ detail }) => {
    const time = performance.now();
    if (time - drawnAt < 45) return;
    drawnAt = time;
    const { memory, registers, pc, i, canvas: source } = detail;
    for (const view of screenViews) view.drawImage(source, 0, 0, 128, 64, 0, 0, 128, 64);

    before ||= memory.slice();
    for (let k = 0; k < 4096; k++) heat[k] = memory[k] !== before[k] ? 1 : heat[k] * 0.88;
    before = memory;
    for (const { el, c, image } of memoryViews) {
      // The game only uses the first quarter of memory, so zoom in on that.
      const count = el.width * el.height;
      const from = el.id === 'live-memory' ? 0 : 0x200 - 96 * 4;
      for (let k = 0; k < count; k++) {
        const at = from + k;
        const p = k * 4;
        const v = at < 0 ? 0 : memory[at] || 0;
        const h = heat[at] || 0;
        image.data[p] = 45 + (v ? 90 + v * 0.35 : 0) + h * 160;
        image.data[p + 1] = 8 + (v ? 40 + v * 0.4 : 0) + h * 180;
        image.data[p + 2] = 15 + (v ? 38 + v * 0.35 : 0) + h * 20;
        image.data[p + 3] = 255;
      }
      c.putImageData(image, 0, 0);
    }

    const v = [...registers].map((n) => hex(n, 2));
    $('live-cpu').textContent = `PC ${hex(pc, 3)}   I ${hex(i, 3)}\n${v.slice(0, 5).join(' ')}\n${v.slice(5, 10).join(' ')}`;
    $('sheet-cpu').textContent = `PC ${hex(pc, 3)}   I ${hex(i, 3)}\n${v.slice(0, 8).join(' ')}\n${v.slice(8).join(' ')}`;
    for (const part of [0, 1]) {
      document.querySelector(`[data-copy='${part}']`).textContent =
        document.querySelector(`#sections [data-part='${part}'] .hex`).textContent;
    }
  });

  // Someone opening a frozen link came for the race, so skip the introduction.
  const goToRace = () => {
    assembled = 1;
    $('race').scrollIntoView();
  };
  document.addEventListener('box:arrived', () => {
    goToRace();
    document.fonts?.ready.then(goToRace);
  });

  // --- Loop: runs only while something is still moving -----------------------

  let running = false;
  let last = 0;
  function loop(time) {
    const dt = clamp(time - last, 1, 50); // the first frame's time can be earlier than "now"
    last = time;
    const follow = still ? 1 : 1 - Math.exp(-dt / 110);
    pointer.x = mix(pointer.x, pointer.toX, follow);
    pointer.y = mix(pointer.y, pointer.toY, follow);
    scroll = mix(scroll, scrollY, still ? 1 : 1 - Math.exp(-dt / 60));
    if (Math.abs(scroll - scrollY) < 0.3) scroll = scrollY;
    const settled = Math.abs(pointer.x - pointer.toX) + Math.abs(pointer.y - pointer.toY) < 0.002 && scroll === scrollY;

    if (scroll < stage.clientHeight || poured < 1) drawPortrait(dt);
    else moving = false;
    moveLayers();
    const driving = drive(dt);

    if (moving || driving || !settled) requestAnimationFrame(loop);
    else running = false;
  }
  function wake() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(loop);
  }

  addEventListener('scroll', wake, { passive: true });
  addEventListener('pointermove', (event) => {
    if (still) return;
    const r = stage.getBoundingClientRect();
    pointer.pageX = event.clientX - r.left;
    pointer.pageY = event.clientY - r.top;
    if (hasMouse && event.pointerType === 'mouse') {
      pointer.toX = (event.clientX / innerWidth) * 2 - 1;
      pointer.toY = (event.clientY / innerHeight) * 2 - 1;
    }
    wake();
  });
  const pointerGone = () => {
    pointer.pageX = pointer.pageY = -1e4;
    wake();
  };
  addEventListener('pointerup', (event) => event.pointerType !== 'mouse' && pointerGone());
  root.addEventListener('pointerleave', pointerGone);

  const remeasure = () => {
    measure();
    wake();
  };
  const sizes = new ResizeObserver(remeasure);
  sizes.observe(stage);
  sizes.observe(document.body);
  remeasure();
}
