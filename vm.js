// The virtual machine and its snapshot format.
//
// The machine is a CHIP-8: 4,096 bytes of memory, sixteen 8-bit registers,
// a 64x32 one-bit screen and a 16-key keypad.

// The game, assembled from game/race.asm by tools/assemble.js.
const ROM = '6d006c0000e06b0163116411653e660967006802691f6a196e0223226e002348236c2338231a2312f007300012286002f015231a2312232260018e03229285853f01226289853f01226a231a23123f0012f08040a400fc1ef0557c01607f8c021228753e228286001270793e22828a00234837ff77012348470f6803472c680400eec00340036001800480048004700900ee6005e0a112d86008e0a112e04b0000ee80508095816082a04f0012b281a08260531012c4411112be631112c4630942096319943000ee804080353f0012d4740200ee74fe00ee22e8340974fe00ee22e83419740200ee4b0000ee6b001338600cf0186212f007300012f66004f015231272ff320012f6807080d53f008d701204a3906006d04500eea395d565d9a500eea39afe1e60006107621fd011d02170083040132c00eea39d60186100d015a3a26020d01500eea3a7f733f065f02960016100d015a3a8f065f0296006d015a3a9f065f029600bd01500eea3a7fd33f065f02960316100d015a3a8f065f0296036d015a3a9f065f029603bd01500eecc7dff7dcc66bce7bc6633ccf0eaaaeaaaaeee4a4a4a4e';

// CHIP-8 programs expect the shapes of the digits 0-F to be in memory already.
const FONT =
  'f0909090f02060202070f010f080f0f010f010f09090f01010f080f010f0f080f090f0f010204040' +
  'f090f090f0f090f010f0f090f09090e090e090e0f0808080f0e0909090e0f080f080f0f080f08080';

const FONT_START = 0x50;
const PROGRAM_START = 0x200;
const INSTRUCTIONS_PER_TICK = 160; // one tick is 1/60 s

const hexToBytes = (hex) => Uint8Array.from(hex.match(/../g), (pair) => parseInt(pair, 16));

// Memory as it looks at power-on. Every device has this, so snapshots leave it out.
function startingImage(rom) {
  const image = new Uint8Array(4096);
  image.set(hexToBytes(FONT), FONT_START);
  image.set(hexToBytes(rom), PROGRAM_START);
  return image;
}

function Core(rom, model) {
  const BASE = startingImage(rom);
  const c = { BASE, model, keys: 0 };

  c.reset = (seed) => {
    c.m = BASE.slice(); // memory
    c.v = new Uint8Array(16); // registers V0-VF
    c.d = new Uint8Array(256); // screen, one bit per pixel
    c.st = []; // call stack
    c.pc = PROGRAM_START; // next instruction
    c.i = 0; // address register
    c.dt = 0; // delay timer
    c.snd = 0; // sound timer
    c.rng = seed & 0xffff || 44; // random number state, part of the machine so replays match
    c.ticks = 0;
    c.hops = 0; // how many times it has been moved
  };

  function random() {
    let x = c.rng;
    x ^= (x << 7) & 0xffff;
    x ^= x >> 9;
    x ^= (x << 8) & 0xffff;
    c.rng = x;
    return x & 0xff;
  }

  // Sprites are XORed onto the screen. VF is set if any lit pixel was turned off,
  // which is how the game detects a crash.
  function drawSprite(x, y, rows) {
    const { m, d, v } = c;
    const byteX = x >> 3;
    const shift = x & 7;
    let collided = 0;
    for (let r = 0; r < rows && y + r < 32; r++) {
      const bits = m[(c.i + r) & 0xfff];
      const at = (y + r) * 8 + byteX;
      const left = bits >> shift;
      const right = (bits << (8 - shift)) & 0xff;
      if (d[at] & left) collided = 1;
      d[at] ^= left;
      if (byteX < 7) {
        if (d[at + 1] & right) collided = 1;
        d[at + 1] ^= right;
      }
    }
    v[15] = collided;
  }

  function arithmetic(x, y, op) {
    const v = c.v;
    let flag;
    switch (op) {
      case 0x0: v[x] = v[y]; return;
      case 0x1: v[x] |= v[y]; return;
      case 0x2: v[x] &= v[y]; return;
      case 0x3: v[x] ^= v[y]; return;
      case 0x4: flag = v[x] + v[y] > 255; v[x] += v[y]; break;
      case 0x5: flag = v[x] >= v[y]; v[x] -= v[y]; break;
      case 0x6: flag = v[x] & 1; v[x] >>= 1; break;
      case 0x7: flag = v[y] >= v[x]; v[x] = v[y] - v[x]; break;
      case 0xe: flag = v[x] >> 7; v[x] <<= 1; break;
      default: return;
    }
    v[15] = flag;
  }

  function misc(x, op) {
    const { m, v } = c;
    switch (op) {
      case 0x07: v[x] = c.dt; break;
      case 0x0a: // wait for a key by repeating this instruction
        if (c.keys) v[x] = 31 - Math.clz32(c.keys);
        else c.pc -= 2;
        break;
      case 0x15: c.dt = v[x]; break;
      case 0x18: c.snd = v[x]; break;
      case 0x1e: c.i = (c.i + v[x]) & 0xfff; break;
      case 0x29: c.i = FONT_START + (v[x] & 15) * 5; break;
      case 0x33: // decimal digits
        m[c.i] = v[x] / 100;
        m[(c.i + 1) & 0xfff] = (v[x] / 10) % 10;
        m[(c.i + 2) & 0xfff] = v[x] % 10;
        break;
      case 0x55: for (let j = 0; j <= x; j++) m[(c.i + j) & 0xfff] = v[j]; break;
      case 0x65: for (let j = 0; j <= x; j++) v[j] = m[(c.i + j) & 0xfff]; break;
    }
  }

  function step() {
    const { m, v } = c;
    const op = (m[c.pc] << 8) | m[(c.pc + 1) & 0xfff];
    const x = (op >> 8) & 15;
    const y = (op >> 4) & 15;
    const byte = op & 0xff;
    const address = op & 0xfff;
    c.pc = (c.pc + 2) & 0xfff;

    switch (op >> 12) {
      case 0x0:
        if (op === 0x00e0) c.d.fill(0);
        else if (op === 0x00ee) c.pc = c.st.pop() ?? PROGRAM_START;
        break;
      case 0x1: c.pc = address; break;
      case 0x2:
        if (c.st.length < 16) c.st.push(c.pc);
        c.pc = address;
        break;
      case 0x3: if (v[x] === byte) c.pc += 2; break;
      case 0x4: if (v[x] !== byte) c.pc += 2; break;
      case 0x5: if (v[x] === v[y]) c.pc += 2; break;
      case 0x6: v[x] = byte; break;
      case 0x7: v[x] += byte; break;
      case 0x8: arithmetic(x, y, op & 15); break;
      case 0x9: if (v[x] !== v[y]) c.pc += 2; break;
      case 0xa: c.i = address; break;
      case 0xb: c.pc = (address + v[0]) & 0xfff; break;
      case 0xc: v[x] = random() & byte; break;
      case 0xd: drawSprite(v[x] & 63, v[y] & 31, op & 15); break;
      case 0xe: {
        const pressed = (c.keys >> (v[x] & 15)) & 1;
        if ((byte === 0x9e && pressed) || (byte === 0xa1 && !pressed)) c.pc += 2;
        break;
      }
      case 0xf: misc(x, byte); break;
    }
  }

  c.tick = () => {
    for (let n = 0; n < INSTRUCTIONS_PER_TICK; n++) step();
    if (c.dt) c.dt--;
    if (c.snd) c.snd--;
    c.ticks = (c.ticks + 1) >>> 0;
  };

  // 32-bit FNV-1a over the full state. Used to check that nothing changed in transit.
  c.hash = () => {
    let h = 0x811c9dc5;
    const add = (b) => {
      h = Math.imul(h ^ b, 0x01000193) >>> 0;
    };
    c.m.forEach(add);
    c.d.forEach(add);
    c.v.forEach(add);
    for (const word of [c.pc, c.i, c.rng, c.ticks & 0xffff, c.ticks >>> 16, ...c.st]) {
      add(word & 0xff);
      add(word >> 8);
    }
    add(c.dt);
    add(c.snd);
    add(c.st.length);
    return h;
  };

  // --- Snapshots -----------------------------------------------------------
  //
  // walk() visits every bit of the machine in a fixed order, handing each one to
  // bit(context, value) and storing whatever comes back. Training, saving and
  // loading all use this one function with a different bit():
  //   training counts the value, saving encodes it, loading ignores it and returns
  //   the decoded one.
  // The context string names what's already known about that bit, for example the
  // pixels next to it. See docs/how-it-works.md.
  function walk(bit, sectionDone) {
    const byte = (ctx, value) => {
      let node = 1;
      for (let k = 7; k >= 0; k--) node = (node << 1) | bit(ctx + '.' + node, (value >> k) & 1);
      return node & 0xff;
    };
    const word = (ctx, value) => (byte(ctx + 'h', value >> 8) << 8) | byte(ctx + 'l', value & 0xff);

    // 1. Processor
    c.pc = word('pc', c.pc) & 0xfff;
    c.i = word('i' + c.pc, c.i) & 0xfff;
    c.dt = byte('dt', c.dt);
    c.snd = byte('s', c.snd);
    c.rng = word('r', c.rng);
    c.ticks = (word('t', c.ticks >>> 16) * 65536 + word('u', c.ticks & 0xffff)) >>> 0;

    const v = c.v;
    for (const j of [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0, 1, 2]) {
      let hint = '';
      if (j === 4) hint = '_' + v[3]; // the car is usually at or near its target
      else if (j === 9) hint = '_' + v[5]; // the two rivals stay a fixed distance apart
      else if (j < 3) hint = '_' + c.pc; // scratch registers depend on what the code was doing
      v[j] = byte('v' + j + hint, v[j]);
    }

    const depth = byte('n', c.st.length) & 15;
    const stack = [];
    for (let j = 0; j < depth; j++) stack.push(word('k' + j, c.st[j] || 0) & 0xfff);
    c.st = stack;
    sectionDone();

    // 2. Memory, as 64 blocks of 64 bytes. Blocks that match the starting image cost almost nothing.
    let previous = 0;
    for (let block = 0; block < 64; block++) {
      const start = block * 64;
      let differs = 0;
      for (let k = 0; k < 64; k++) if (c.m[start + k] !== BASE[start + k]) differs = 1;
      if (!bit('q' + block, differs)) {
        c.m.set(BASE.subarray(start, start + 64), start);
        continue;
      }
      let changed = 1;
      for (let k = 0; k < 64; k++) {
        const at = start + k;
        changed = bit('f' + at + '.' + changed, c.m[at] !== BASE[at] ? 1 : 0);
        if (!changed) {
          c.m[at] = BASE[at];
          continue;
        }
        // From 0x400 up is the steering log, where each entry is close to the two before it.
        const beforeThat = k || block & 1 ? c.m[at - 2] : 0;
        previous = byte('b' + (block < 16 ? at : previous + '_' + beforeThat), c.m[at]);
        c.m[at] = previous;
      }
    }
    sectionDone();

    // 3. Screen. Each pixel is guessed from the twelve nearest ones already sent.
    const pixel = (x, y) =>
      x < 0 || x > 63 || y < 0 ? 0 : (c.d[y * 8 + (x >> 3)] >> (7 - (x & 7))) & 1;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 64; x++) {
        const near =
          pixel(x - 1, y) |
          (pixel(x - 2, y) << 1) |
          (pixel(x - 3, y) << 2) |
          (pixel(x - 1, y - 1) << 3) |
          (pixel(x, y - 1) << 4) |
          (pixel(x + 1, y - 1) << 5) |
          (pixel(x + 2, y - 1) << 6) |
          (pixel(x, y - 2) << 7) |
          (pixel(x - 1, y - 2) << 8) |
          (pixel(x + 1, y - 2) << 9) |
          (pixel(x - 2, y - 1) << 10) |
          (pixel(x - 4, y) << 11);
        let zone;
        if (y < 5 || y === 7 || y === 31) zone = y + '_' + x; // score line and kerbs never move
        else if (y < 8) zone = 'z';
        else zone = 't' + (x < 14); // the player's car is always in the first 14 columns
        const lit = bit('p' + zone + '.' + (y < 5 ? near & 0x7ff : near), pixel(x, y));
        const at = y * 8 + (x >> 3);
        const mask = 128 >> (x & 7);
        c.d[at] = lit ? c.d[at] | mask : c.d[at] & ~mask;
      }
    }
    sectionDone();
  }

  // Plays 30 scripted races and counts how often each bit is 0 or 1 in each context.
  // Only tools/train.js calls this. The result ships as model.js.
  c.learn = () => {
    const counts = new Map();
    let dice = 7;
    for (let race = 0; race < 30; race++) {
      c.reset(race * 7919 + 11);
      c.keys = 0;
      for (let t = 1; t <= 3600; t++) {
        // The first six races are left to the autopilot. The rest get random steering.
        if (race > 5 && t % 23 === 0) {
          dice = (dice * 75) % 65537;
          c.keys = [0, 0, 32, 256][dice & 3];
        }
        c.tick();
        if (t % 8) continue;
        walk((ctx, b) => {
          let entry = counts.get(ctx);
          if (!entry) counts.set(ctx, (entry = [0, 0]));
          entry[b]++;
          return b;
        }, () => {});
      }
    }
    c.keys = 0;
    c.reset(44);
    return counts;
  };

  // Splits the coder's current range in proportion to how likely a 1 is.
  // Whole numbers only, so a phone and a laptop always agree.
  function split(low, high, ctx) {
    const entry = c.model.get(ctx);
    const zeros = entry ? entry[0] : 0;
    const ones = entry ? entry[1] : 0;
    const top = (16 * ones + (ones ? 1 : 0) + 1) * 65536;
    const bottom = 16 * (zeros + ones) + 2 + (zeros ? 1 : 0) + (ones ? 1 : 0);
    const chance = Math.max(32, Math.min(65504, Math.floor(top / bottom)));
    const range = high - low;
    return low + Math.floor(range / 65536) * chance + Math.floor(((range % 65536) * chance) / 65536);
  }

  const sameTopByte = (a, b) => (a ^ b) >>> 24 === 0;
  // The checksum covers the time and move count as well as the machine.
  const seal = (time, hops) => (Math.imul(c.hash() ^ time, 0x01000193) + hops) >>> 0;
  const EPOCH = 29454000; // in minutes: three bytes of time last until 2057

  // Layout: time (3), moves (1-2), checksum (4), then processor, memory and screen.
  c.save = (minutes = Math.floor(Date.now() / 60000)) => {
    const out = [];
    const ends = [];
    let low = 0;
    let high = 0xffffffff;

    walk((ctx, b) => {
      const middle = split(low, high, ctx);
      if (b) high = middle;
      else low = middle + 1;
      while (sameTopByte(low, high)) {
        out.push(high >>> 24);
        low = (low << 8) >>> 0;
        high = ((high << 8) | 0xff) >>> 0;
      }
      return b;
    }, () => ends.push(out.length));

    // Finish with the fewest bytes that land inside the range. Missing bytes are read as zero.
    for (let k = 24; low > 0 && k >= 0; k -= 8) {
      const unit = 2 ** k;
      const value = Math.ceil(low / unit) * unit;
      if (value > high) continue;
      for (let z = 24; z >= k; z -= 8) out.push(Math.floor(value / 2 ** z) & 0xff);
      break;
    }
    ends[2] = out.length;

    const time = Math.max(0, minutes - EPOCH);
    const hops = Math.min(c.hops, 0x7fff);
    const label = [(time >> 16) & 0xff, (time >> 8) & 0xff, time & 0xff];
    if (hops < 128) label.push(hops);
    else label.push(128 | (hops >> 8), hops & 0xff);
    const sum = seal(time, hops);
    const check = [sum >>> 24, (sum >>> 16) & 0xff, (sum >>> 8) & 0xff, sum & 0xff];

    const bytes = Uint8Array.from([...label, ...check, ...out]);
    bytes.parts = [label.length, check.length, ends[0], ends[1] - ends[0], ends[2] - ends[1]];
    return bytes;
  };

  // Restores a snapshot and returns the minute it was taken. Throws if the checksum is wrong.
  c.load = (b) => {
    if (b.length < 10) throw Error('too short');
    let p = 0;
    const next = () => b[p++] || 0;
    const time = (next() << 16) | (next() << 8) | next();
    let hops = next();
    if (hops & 128) hops = ((hops & 127) << 8) | next();
    const sum = ((next() << 24) | (next() << 16) | (next() << 8) | next()) >>> 0;

    let low = 0;
    let high = 0xffffffff;
    let code = ((next() << 24) | (next() << 16) | (next() << 8) | next()) >>> 0;
    c.reset(44);
    walk((ctx) => {
      const middle = split(low, high, ctx);
      const b1 = code <= middle ? 1 : 0;
      if (b1) high = middle;
      else low = middle + 1;
      while (sameTopByte(low, high)) {
        low = (low << 8) >>> 0;
        high = ((high << 8) | 0xff) >>> 0;
        code = ((code << 8) | next()) >>> 0;
      }
      return b1;
    }, () => {});

    if (sum !== seal(time, hops)) throw Error('checksum');
    c.hops = hops;
    return time + EPOCH;
  };

  c.reset(44);
  return c;
}

// model.js as a lookup table: context -> [zeros, ones]
const readModel = (text) =>
  new Map(
    text.split('\n').map((line) => {
      const [context, zeros, ones] = line.split(' ');
      return [context, [+zeros, +ones]];
    }),
  );

// Links carry snapshots as letters and digits only, since some apps mangle anything else.
const DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function toText(bytes) {
  let n = 1n; // a leading 1 keeps zeros at the front
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let text = '';
  for (; n; n /= 62n) text = DIGITS[Number(n % 62n)] + text;
  return text;
}

function fromText(text) {
  if (text.length > 4000 || /[^0-9A-Za-z]/.test(text)) throw Error('not a snapshot');
  let n = 0n;
  for (const ch of text) n = n * 62n + BigInt(DIGITS.indexOf(ch));
  const hex = n.toString(16);
  if (hex[0] !== '1' || hex.length < 3 || hex.length % 2 === 0) throw Error('not a snapshot');
  return hexToBytes(hex.slice(1));
}

if (typeof module !== 'undefined') module.exports = { Core, ROM, readModel, toText, fromText };
