// Plays 20 races twice: once left alone, once moved to a new machine every 53 ticks.
// Both have to match on every single tick. Run with: npm test
const assert = require('assert');
const { Core, ROM, readModel, toText, fromText } = require('../vm.js');

const model = readModel(require('../model.js'));
const machine = () => Core(ROM, model);
const sizes = [];
let longestLink = 0;

for (let race = 1; race <= 20; race++) {
  const stays = machine();
  let moves = machine();
  stays.reset(race * 777);
  moves.reset(race * 777);

  for (let tick = 0; tick < 7200; tick++) {
    // Half the races are the autopilot, half have someone steering.
    if (race % 2 === 0 && tick % 97 === 0) {
      stays.keys = moves.keys = [0, 1 << 5, 1 << 8][(tick * race) % 3];
    }
    stays.tick();
    moves.tick();
    if (tick % 53 === 0) {
      const link = toText(moves.save());
      const { keys } = moves;
      moves = machine();
      moves.load(fromText(link));
      moves.keys = keys;
      sizes.push(fromText(link).length);
      longestLink = Math.max(longestLink, link.length);
    }
    assert.equal(moves.hash(), stays.hash(), `race ${race} drifted at tick ${tick}`);
  }
}
sizes.sort((a, b) => a - b);
console.log(`20 races, ${sizes.length} moves, no drift`);
console.log(`snapshots: ${sizes[0]} to ${sizes.at(-1)} bytes, median ${sizes[sizes.length >> 1]}`);
console.log(`longest link: ${longestLink} characters`);
assert(longestLink <= 128, 'too long for claude.ai links');

// Flip one bit at a time. Each copy has to be refused, or turn out to be the same machine.
const original = machine();
for (let i = 0; i < 500; i++) original.tick();
const snapshot = original.save();
for (let bit = 0; bit < snapshot.length * 8; bit++) {
  const damaged = snapshot.slice();
  damaged[bit >> 3] ^= 1 << (bit & 7);
  const copy = machine();
  let opened = true;
  try {
    copy.load(damaged);
  } catch {
    opened = false;
  }
  assert(!opened || copy.hash() === original.hash(), `bit ${bit} got through`);
}
console.log(`${snapshot.length * 8} damaged snapshots, none got through`);
