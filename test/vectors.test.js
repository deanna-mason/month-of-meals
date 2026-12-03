const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { toBinary, fromBinary, cosineTopK, saveF32, loadF32 } = require('../lib/vectors');

test('binary round trip', () => {
  const back = fromBinary(toBinary([0.5, -0.25, 1]));
  assert.deepEqual(Array.from(back), [0.5, -0.25, 1]);
});

test('cosineTopK ranks rows by dot product (rows are unit length)', () => {
  const m = new Float32Array([1, 0, 0, 1, 0.6, 0.8]);
  const top = cosineTopK(m, 2, [0, 1], 2);
  assert.deepEqual(top.map(t => t.index), [1, 2]);
  assert.ok(Math.abs(top[0].score - 1) < 1e-6);
});

test('saveF32 / loadF32 round trip', () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'v-')), 'x.f32');
  saveF32(p, [[1, 2], [3, 4]]);
  assert.deepEqual(Array.from(loadF32(p, 2)), [1, 2, 3, 4]);
});
