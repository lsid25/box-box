// Trains the snapshot compressor and writes model.js. Takes a few seconds.
// Run with: node tools/train.js
//
// Frozen links only open with the model they were made with, so retraining
// breaks every old link.
const fs = require('fs');
const path = require('path');
const { Core, ROM } = require('../vm.js');

const counts = Core(ROM).learn();
const lines = [...counts]
  .filter(([, [zeros, ones]]) => zeros + ones > 1) // seen once says almost nothing
  .map(([context, [zeros, ones]]) => `${context} ${zeros} ${ones}`);

fs.writeFileSync(
  path.join(__dirname, '../model.js'),
  '// Written by tools/train.js. Each line: context, times the next bit was 0, times it was 1.\n' +
    'const MODEL=`' + lines.join('\n') + '`;\n' +
    'if(typeof module!=="undefined")module.exports=MODEL;\n',
);
console.log(`${lines.length} contexts`);
