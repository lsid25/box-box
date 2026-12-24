// The page: draws the two boxes, moves the machine between them, watches for a dead host,
// and turns snapshots into links.
{
  // Inside a frame the page can't read its own public address, so the claude.ai copy has it written in.
  const PUBLIC_URL = 'https://claude.ai/artifact/3YXs75dcGPbcSiR7Z1V6Ho';
  const STOPS = 40;
  const KEY_UP = 5;
  const KEY_DOWN = 8;

  const $ = (id) => document.getElementById(id);
  const table = readModel(MODEL);
  const newMachine = () => Core(ROM, table);
  const now = () => performance.timeOrigin + performance.now();
  const letter = (i) => 'AB'[i];
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const seconds = (ms) => (ms / 1000).toFixed(4) + ' s';
  // motion.js listens for these. The race works the same without it.
  const announce = (name, detail) => document.dispatchEvent(new CustomEvent('box:' + name, { detail }));
  const hex = (n) => n.toString(16).padStart(8, '0');

  // idle, running, moving, failing, freezing, frozen or arrived
  let mode = 'idle';
  let active = 0; // which box has the machine
  let keys = 0;
  let checkpoint = null; // latest snapshot from the active box
  let frozen = null; // snapshot waiting to be resumed
  let run = null; // progress of the 40-stop test
  let stops = []; // length of every stop so far, in ms
  let stoppedAt = 0;
  let killedAt = 0;
  let lastTick = 0;
  let lastFrameAt = 0;
  let missedBeats = 0;
  let repairing = false;
  let autopilot = 1;
  let announced44 = false;

  // --- Boxes ---------------------------------------------------------------

  const boxes = [0, 1].map((i) => {
    const el = $('box' + i);
    return {
      el,
      label: el.querySelector('.off'),
      canvas: el.querySelector('canvas'),
      ctx: el.querySelector('canvas').getContext('2d'),
      worker: null,
      glow: new Float32Array(64 * 32), // screen pixels fade out like an old display
      heat: new Float32Array(4096), // memory cells flash when written
      lastMemory: newMachine().BASE.slice(),
    };
  });

  function startWorker(i) {
    const box = boxes[i];
    box.worker = new Worker('host.js');
    box.worker.onmessage = ({ data }) => onHostMessage(i, data);
    box.el.classList.remove('dead');
    box.label.textContent = 'Empty';
  }

  function stopWorker(i) {
    boxes[i].worker?.terminate();
    boxes[i].worker = null;
  }

  function boot(i, options) {
    if (!boxes[i].worker) startWorker(i);
    boxes[i].worker.postMessage({ type: 'boot', keys, ...options });
  }

  const stopMachine = (options) => boxes[active].worker.postMessage({ type: 'stop', ...options });

  // --- Screen --------------------------------------------------------------

  // 128x96: the 64x32 screen at double size, then all 4,096 bytes of memory, one pixel each.
  const picture = new ImageData(128, 96);
  picture.data.fill(255);
  const BASE = newMachine().BASE;

  function paint(i, screen, memory) {
    const { ctx, glow, heat, lastMemory } = boxes[i];
    const px = picture.data;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const at = y * 64 + x;
        const lit = (screen[y * 8 + (x >> 3)] >> (7 - (x & 7))) & 1;
        const g = (glow[at] = lit ? 1 : glow[at] * 0.55);
        for (let dy = 0; dy < 2; dy++) {
          for (let dx = 0; dx < 2; dx++) {
            const p = ((y * 2 + dy) * 128 + x * 2 + dx) * 4;
            const shade = dx + dy === 2 ? 0.82 : 1; // darker corner, so pixels read as separate dots
            px[p] = (22 + 233 * g) * shade;
            px[p + 1] = (10 + 222 * g) * shade;
            px[p + 2] = (20 + 110 * g) * shade;
          }
        }
      }
    }
    for (let k = 0; k < 4096; k++) {
      heat[k] = memory[k] !== lastMemory[k] ? 1 : heat[k] * 0.93;
      lastMemory[k] = memory[k];
      const p = (64 * 128 + k) * 4;
      const used = memory[k] ? 1 : 0;
      const changed = memory[k] !== BASE[k];
      px[p] = changed ? 255 : 45 + used * 110;
      px[p + 1] = changed ? 190 + 50 * heat[k] : 10 + used * 60;
      px[p + 2] = changed ? 40 + 170 * heat[k] : 16 + used * 58;
    }
    ctx.putImageData(picture, 0, 0);
  }

  function showActive() {
    boxes.forEach((box, i) => box.el.classList.toggle('on', i === active));
    $('pit').classList.toggle('b', active === 1);
  }

  let quietUntil = 0;
  function say(text, holdFor = 0) {
    quietUntil = performance.now() + holdFor;
    $('say').textContent = text;
  }
  // For remarks that shouldn't replace a result someone is still reading.
  const mention = (text) => performance.now() > quietUntil && say(text);

  function showTime(ms, caption) {
    $('time').textContent = seconds(ms);
    $('caption').textContent = caption;
  }

  function setMode(next) {
    mode = next;
    const running = mode === 'running';
    for (const id of ['move', 'repeat', 'freeze']) $(id).disabled = !running;
    $('kill').disabled = !running || repairing;
    $('up').disabled = $('down').disabled = !running && mode !== 'moving';
    $('resume').hidden = mode !== 'arrived';
    $('frozen').hidden = mode !== 'frozen';
    $('lane').hidden = mode === 'frozen';
  }

  // --- Messages from the hosts ---------------------------------------------

  function onHostMessage(i, msg) {
    if (msg.type === 'frame') onFrame(i, msg);
    if (msg.type === 'up') onUp(i, msg);
    if (msg.type === 'stopped') onStopped(i, msg);
    if (msg.type === 'checkpoint' && i === active) {
      checkpoint = msg;
      showBytes(msg);
    }
  }

  function onFrame(i, msg) {
    if (i !== active || mode === 'frozen') return;
    missedBeats = 0;
    lastTick = msg.ticks;
    lastFrameAt = now();
    paint(i, msg.screen, msg.memory);
    announce('frame', { ...msg, canvas: boxes[i].canvas });

    if (autopilot && !msg.autopilot) mention('You have the wheel. Try moving it while you drive.');
    if (!autopilot && msg.autopilot && mode === 'running' && !run) {
      mention('Crashed. The autopilot has it until you press up or down.');
    }
    autopilot = msg.autopilot;

    if (msg.passed === 44 && !announced44 && mode === 'running') {
      announced44 = true;
      say('44 cars passed. It’s hammer time: top speed from here.');
    }
    if (msg.passed < 44) announced44 = false;
  }

  function onStopped(i, msg) {
    stoppedAt = msg.at;
    checkpoint = msg;
    if (mode === 'freezing') {
      frozen = msg.bytes;
      showLink(msg);
      return;
    }
    if (run) {
      if (!run.first) run.first = msg.bytes;
      else run.keyLog.push(...msg.keyLog);
      run.last = msg;
      if (run.left-- <= 0) {
        reportRun();
        run = null;
        boot(i, { snapshot: msg.bytes });
        return;
      }
    }
    animateMove(i);
    boot(1 - i, { snapshot: msg.bytes, hops: 1 });
  }

  function onUp(i, msg) {
    const moved = active !== i;
    active = i;
    missedBeats = 0;
    showActive();

    if (mode === 'failing') {
      const lost = Math.max(0, lastTick - checkpoint.ticks);
      setMode('running');
      showTime(msg.at - killedAt, 'From unplugged to racing again');
      say(
        `Box ${letter(1 - i)} went down. Box ${letter(i)} picked the race up from ` +
          (lost ? `${plural(lost, 'frame')} earlier.` : 'the same frame.'),
        5000,
      );
      return;
    }
    if (mode === 'moving' && moved) {
      const took = Math.max(0, msg.at - stoppedAt);
      stops.push(took);
      showTime(took, run ? `Stop ${stops.length - run.from} of ${STOPS}` : 'F1’s fastest stop is 1.80 s');
    }
    if (run) {
      setTimeout(stopMachine, 55);
      return;
    }
    if (mode === 'moving' && moved) say(`Now running on box ${letter(i)}. The checksum matched, so nothing was lost.`);
    setMode('running');
  }

  // --- Moving --------------------------------------------------------------

  function move() {
    if (mode !== 'running') return;
    setMode('moving');
    stopMachine();
  }
  $('move').onclick = move;

  function animateMove(from) {
    if (run || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const source = boxes[from].canvas;
    const copy = document.createElement('canvas');
    copy.width = 128;
    copy.height = 96;
    copy.className = 'moving';
    copy.getContext('2d').drawImage(source, 0, 0);
    $('lane').append(copy);

    const lane = $('lane').getBoundingClientRect();
    const a = source.getBoundingClientRect();
    const b = boxes[1 - from].canvas.getBoundingClientRect();
    const x = (r) => r.left - lane.left + r.width / 2 - 60;
    const y = (r) => r.top - lane.top + r.height / 2 - 45;
    copy.animate(
      [
        { transform: `translate(${x(a)}px, ${y(a)}px)` },
        { transform: `translate(${(x(a) + x(b)) / 2}px, -6px) rotate(${from ? -12 : 12}deg)`, easing: 'ease-in' },
        { transform: `translate(${x(b)}px, ${y(b)}px)`, opacity: 0.2 },
      ],
      { duration: 430, easing: 'ease-out' },
    ).onfinish = () => copy.remove();
  }

  $('repeat').onclick = () => {
    if (mode !== 'running') return;
    run = { left: STOPS, keyLog: [], first: null, last: null, from: stops.length };
    say(`${STOPS} stops. You can keep driving.`);
    move();
  };

  // Replays the same race, with the same key presses, on a machine that never moved,
  // then checks that both ended in exactly the same state.
  function reportRun() {
    const stayed = newMachine();
    stayed.load(run.first);
    const log = run.keyLog.sort((a, b) => a[0] - b[0]);
    let next = 0;
    while (stayed.ticks < run.last.ticks) {
      while (next < log.length && log[next][0] <= stayed.ticks) stayed.keys = log[next++][1];
      stayed.tick();
    }
    const travelled = newMachine();
    travelled.load(run.last.bytes);

    const times = stops.slice(run.from).sort((a, b) => a - b);
    showTime(times[times.length >> 1], `Median of ${times.length} stops. Slowest ${seconds(times.at(-1))}`);
    const [a, b] = [hex(travelled.hash()), hex(stayed.hash())];
    say(
      a === b
        ? `${times.length} stops, checksum ${a}. A copy that ran the same race without moving ended on the same one.`
        : `The checksums don’t match: ${a} after moving, ${b} without. That’s a bug.`,
      9000,
    );
  }

  // --- Failover ------------------------------------------------------------

  $('kill').onclick = () => {
    if (mode !== 'running' || !checkpoint) return;
    const i = active;
    stopWorker(i);
    killedAt = now();
    repairing = true;
    setMode('failing');
    boxes[i].el.classList.remove('on');
    boxes[i].el.classList.add('dead');
    boxes[i].label.textContent = 'Unplugged';
    setTimeout(() => {
      if (!boxes[i].worker) startWorker(i);
      repairing = false;
      setMode(mode);
    }, 2600);
  };

  // The active box sends a frame 60 times a second. Six checks in a row without one means it's gone.
  // The old host is always terminated first, so there can never be two copies running.
  setInterval(() => {
    if (mode !== 'running' && mode !== 'failing') return;
    if (++missedBeats !== 6) return;
    if (mode === 'running') killedAt = lastFrameAt;
    setMode('failing');
    stopWorker(active);
    boot(1 - active, { snapshot: checkpoint.bytes, hops: 1 });
  }, 50);

  // --- Freezing and arriving -----------------------------------------------

  $('freeze').onclick = () => {
    if (mode !== 'running') return;
    setMode('freezing');
    stopMachine({ fit: true });
  };

  function showLink(msg) {
    const page = window.self === window.top ? location.href.split('#')[0] : PUBLIC_URL;
    const link = page + '#' + toText(msg.bytes);
    const code = qrcode(0, 'M');
    code.addData(link);
    code.make();
    $('qr').innerHTML = code.createSvgTag({ cellSize: 4, margin: 12, scalable: true });
    $('link').value = link;
    $('copy').textContent = 'Copy link';
    setMode('frozen');
    showBytes(msg);
    $('frozen').scrollIntoView({ block: 'nearest' });
    say(`Stopped after ${plural(Math.round(msg.ticks / 60), 'second')} of racing. It takes up ${msg.bytes.length} bytes.`);
  }

  $('copy').onclick = async () => {
    $('link').select();
    try {
      await navigator.clipboard.writeText($('link').value);
      $('copy').textContent = 'Copied';
    } catch {
      $('copy').textContent = 'Press Ctrl+C or ⌘C';
    }
  };

  $('unfreeze').onclick = () => {
    setMode('moving');
    boot(active, { snapshot: frozen });
    say('Carrying on from the same frame.');
  };

  function timeAgo(minutes) {
    if (minutes < 2) return 'just now';
    if (minutes < 90) return `${minutes} minutes ago`;
    if (minutes < 2880) return `${Math.round(minutes / 60)} hours ago`;
    return `${Math.round(minutes / 1440)} days ago`;
  }

  // Throws if the text isn't a valid snapshot, before touching anything on the page.
  function arrive(text) {
    const bytes = fromText(text);
    const machine = newMachine();
    const takenAt = machine.load(bytes);

    run = null;
    [0, 1].forEach(stopWorker);
    active = 0;
    frozen = bytes;
    showActive();
    paint(0, machine.d, machine.m);
    checkpoint = { bytes, parts: machine.save(takenAt).parts, ticks: machine.ticks };
    showBytes(checkpoint, true);
    autopilot = machine.v[11];
    setMode('arrived');
    announce('arrived');
    announce('frame', { memory: machine.m, registers: machine.v, pc: machine.pc, i: machine.i, canvas: boxes[0].canvas });
    const age = Math.max(0, Math.floor(Date.now() / 60000) - takenAt);
    say(`This race was frozen ${timeAgo(age)}, with ${plural(machine.v[7], 'car')} passed. It’s yours now.`);
  }

  $('resume').onclick = () => {
    setMode('moving');
    boot(0, { snapshot: frozen, hops: 1 });
    say('Carrying on from the same frame. Press up or down to drive.');
  };

  const looksFrozen = (text) => text.length > 30;
  const DAMAGED = 'That link is incomplete or damaged. The checksum doesn’t match, so it wasn’t started.';

  $('paste').oninput = (event) => {
    const text = event.target.value.trim().split('#').pop();
    if (!looksFrozen(text)) return;
    try {
      arrive(text);
      event.target.value = '';
      $('resume').focus();
    } catch {
      say(DAMAGED, 4000);
    }
  };

  addEventListener('hashchange', () => {
    const text = location.hash.slice(1);
    if (!looksFrozen(text)) return;
    try {
      arrive(text);
    } catch {
      say(DAMAGED, 4000);
    }
  });

  // --- What's in the snapshot ----------------------------------------------

  const sections = [0, 1, 2, 3, 4].map((part) => document.querySelector(`#sections [data-part='${part}']`));
  let bytesShownAt = 0;

  function showBytes({ bytes, parts }, force = false) {
    if (!force && mode !== 'frozen' && performance.now() - bytesShownAt < 450) return;
    bytesShownAt = performance.now();
    $('size').textContent = bytes.length;
    let at = 0;
    parts.forEach((length, i) => {
      const part = [...bytes.subarray(at, at + length)];
      at += length;
      sections[i].querySelector('.count').textContent = length;
      sections[i].querySelector('.hex').textContent = part.map((b) => b.toString(16).padStart(2, '0')).join(' ');
    });
  }

  // --- Driving -------------------------------------------------------------

  function press(key, down) {
    const next = down ? keys | (1 << key) : keys & ~(1 << key);
    if (next === keys) return;
    keys = next;
    boxes[active].worker?.postMessage({ type: 'key', keys });
  }
  const letGo = () => {
    press(KEY_UP, false);
    press(KEY_DOWN, false);
  };

  const keyboard = { ArrowUp: KEY_UP, KeyW: KEY_UP, ArrowDown: KEY_DOWN, KeyS: KEY_DOWN };

  // Arrow keys go back to scrolling the page once the race is out of view.
  function raceInView() {
    const r = $('lane').getBoundingClientRect();
    return r.height > 0 && r.bottom > 70 && r.top < innerHeight * 0.6;
  }

  addEventListener('keydown', (event) => {
    const key = keyboard[event.code];
    if (!key || event.ctrlKey || event.metaKey || event.altKey || event.target.tagName === 'INPUT') return;
    if (mode === 'frozen' || mode === 'arrived' || !raceInView()) return;
    event.preventDefault();
    press(key, true);
  });
  addEventListener('keyup', (event) => keyboard[event.code] && press(keyboard[event.code], false));
  addEventListener('blur', letGo);

  for (const [id, key] of [['up', KEY_UP], ['down', KEY_DOWN]]) {
    const button = $(id);
    button.onpointerdown = (event) => {
      event.preventDefault();
      button.setPointerCapture(event.pointerId);
      press(key, true);
    };
    button.onpointerup = button.onpointercancel = () => press(key, false);
    button.oncontextmenu = (event) => event.preventDefault();
  }

  // Touching the top or bottom of the screen steers too.
  for (const { canvas } of boxes) {
    canvas.onpointerdown = (event) => {
      const r = canvas.getBoundingClientRect();
      canvas.setPointerCapture(event.pointerId);
      press(event.clientY - r.top < r.height * 0.4 ? KEY_UP : KEY_DOWN, true);
    };
    canvas.onpointerup = canvas.onpointercancel = letGo;
  }

  // --- Start ---------------------------------------------------------------

  function start(saved) {
    const text = location.hash.slice(1);
    if (looksFrozen(text)) {
      try {
        arrive(text);
        return;
      } catch {
        say(DAMAGED + ' Here’s a new race.', 6000);
      }
    }
    [0, 1].forEach(startWorker);
    if (saved?.machine) {
      try {
        const snapshot = fromText(saved.machine);
        newMachine().load(snapshot);
        boot(0, { snapshot });
        return;
      } catch {
        // an old or broken save: start fresh below
      }
    }
    boot(0, { seed: Date.now() & 0xffff });
  }

  setMode('idle');
  showActive();
  // On claude.ai, carry the race over when the page itself is updated.
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ machine: checkpoint ? toText(checkpoint.bytes) : null }));
  if (hot?.ready) hot.ready(start);
  else start(hot?.data);
}
