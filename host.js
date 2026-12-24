// One host: a worker thread that can run the machine. The two hosts share no memory
// and only ever pass snapshots, so moving the machine works the same as it would
// between two separate computers.
//
// Messages in:   boot {snapshot|seed, keys, hops}   stop {fit}   key {keys}
// Messages out:  frame   checkpoint   up (first instruction has run)   stopped {snapshot}

importScripts('vm.js', 'model.js');

const table = readModel(MODEL);
const TICK = 1000 / 60;
const CHECKPOINT_EVERY = 15; // ticks, so a quarter of a second
const LINK_LIMIT = 95; // bytes, or 128 letters and digits: the most that claude.ai passes in a link

let machine = null;
let running = false;
let lastTime = 0;
let owed = 0; // milliseconds of machine time we still have to run
let keys = 0;
let keyLog = []; // [tick, keys] for every change, so a race can be replayed exactly
let ticksSinceBoot = 0;

const now = () => performance.timeOrigin + performance.now(); // comparable between threads

function sendFrame() {
  const { d, m, v, pc, i, ticks } = machine;
  postMessage({
    type: 'frame',
    screen: d.slice(),
    memory: m.slice(),
    registers: v.slice(),
    pc,
    i,
    ticks,
    passed: v[7],
    autopilot: v[11],
  });
}

function sendCheckpoint() {
  const bytes = machine.save();
  postMessage({ type: 'checkpoint', bytes, parts: bytes.parts, ticks: machine.ticks });
}

setInterval(() => {
  if (!running) return;
  const time = performance.now();
  owed = Math.min(owed + time - lastTime, 100);
  lastTime = time;
  let ran = false;
  for (; owed >= TICK; owed -= TICK) {
    if (machine.keys !== keys) {
      machine.keys = keys;
      keyLog.push([machine.ticks, keys]);
    }
    machine.tick();
    ran = true;
    if (++ticksSinceBoot % CHECKPOINT_EVERY === 0) sendCheckpoint();
  }
  if (ran) sendFrame();
}, 6);

function boot({ snapshot, seed, hops = 0, keys: held }) {
  machine = Core(ROM, table);
  if (snapshot) {
    machine.load(snapshot);
  } else {
    machine.reset(seed);
    for (let i = 0; i < 240; i++) machine.tick(); // start with some traffic on the road
  }
  machine.hops += hops;
  machine.keys = keys = held;
  keyLog = [[machine.ticks, keys]];
  machine.tick();
  const at = now();
  running = true;
  lastTime = performance.now();
  owed = 0;
  postMessage({ type: 'up', at });
  sendFrame();
}

function stop({ fit }) {
  if (!running) return;
  running = false;
  const at = now();
  let bytes = machine.save();
  // For a link, run on a frame at a time until the state is small enough. It nearly always is already.
  for (let i = 0; fit && i < 240 && bytes.length > LINK_LIMIT; i++) {
    machine.tick();
    bytes = machine.save();
  }
  postMessage({ type: 'stopped', at, bytes, parts: bytes.parts, keyLog, ticks: machine.ticks });
  machine = null;
}

onmessage = ({ data }) => {
  if (data.type === 'key') keys = data.keys;
  if (data.type === 'boot') boot(data);
  if (data.type === 'stop') stop(data);
};
