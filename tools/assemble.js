// Assembles game/race.asm and writes the program into vm.js.
// Run with: node tools/assemble.js
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const START = 0x200;

const source = fs
  .readFileSync(path.join(root, 'game/race.asm'), 'utf8')
  .split('\n')
  .map((line) => line.replace(/;.*/, '').trim());

// First pass: find the address of every label.
const labels = {};
const program = []; // [address, text]
let address = START;
for (let line of source) {
  const label = line.match(/^(\w+):\s*(.*)$/);
  if (label) {
    labels[label[1]] = address;
    line = label[2];
  }
  if (!line) continue;
  const org = line.match(/^ORG (\w+)/);
  if (org) {
    address = parseInt(org[1], 16);
    continue;
  }
  program.push([address, line]);
  address += line.startsWith('DB') ? line.split(/\s+/).length - 1 : 2;
}

const isRegister = (text) => /^V[0-9A-F]$/.test(text);
const register = (text) => {
  if (!isRegister(text)) throw Error(`not a register: ${text}`);
  return parseInt(text[1], 16);
};
const target = (text) => {
  if (!(text in labels)) throw Error(`unknown label: ${text}`);
  return labels[text];
};

// Second pass: turn each line into a two-byte instruction.
function encode(line) {
  const [name, a, b, c] = line.split(/[\s,]+/);
  const x = () => register(a) << 8;
  const xy = () => x() | (register(b) << 4);
  switch (name) {
    case 'CLS': return 0x00e0;
    case 'RET': return 0x00ee;
    case 'JP': return 0x1000 | target(a);
    case 'CALL': return 0x2000 | target(a);
    case 'SE': return isRegister(b) ? 0x5000 | xy() : 0x3000 | x() | +b;
    case 'SNE': return isRegister(b) ? 0x9000 | xy() : 0x4000 | x() | +b;
    case 'AND': return 0x8002 | xy();
    case 'XOR': return 0x8003 | xy();
    case 'SUB': return 0x8005 | xy();
    case 'RND': return 0xc000 | x() | +b;
    case 'DRW': return 0xd000 | xy() | +c;
    case 'SKNP': return 0xe0a1 | x();
    case 'ADD':
      if (a === 'I') return 0xf01e | (register(b) << 8);
      return isRegister(b) ? 0x8004 | xy() : 0x7000 | x() | +b;
    case 'LD':
      if (a === 'I') return 0xa000 | target(b);
      if (a === 'DT') return 0xf015 | (register(b) << 8);
      if (a === 'ST') return 0xf018 | (register(b) << 8);
      if (a === 'F') return 0xf029 | (register(b) << 8);
      if (a === 'B') return 0xf033 | (register(b) << 8);
      if (a === '[I]') return 0xf055 | (register(b) << 8);
      if (b === 'DT') return 0xf007 | x();
      if (b === '[I]') return 0xf065 | x();
      return isRegister(b) ? 0x8000 | xy() : 0x6000 | x() | +b;
  }
  throw Error(`unknown instruction: ${line}`);
}

const bytes = [];
for (const [at, line] of program) {
  const data = line.startsWith('DB')
    ? line.split(/\s+/).slice(1).map((byte) => parseInt(byte, 16))
    : [encode(line) >> 8, encode(line) & 0xff];
  data.forEach((byte, i) => (bytes[at - START + i] = byte));
}

const hex = Array.from(bytes, (byte) => (byte || 0).toString(16).padStart(2, '0')).join('').replace(/(00)+$/, '');
const file = path.join(root, 'vm.js');
fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/const ROM = '[^']*'/, `const ROM = '${hex}'`));
console.log(`${hex.length / 2} bytes`);
