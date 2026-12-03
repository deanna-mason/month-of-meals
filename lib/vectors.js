const fs = require('fs');
const { Binary } = require('mongodb');

const toBinary = numbers => Binary.fromFloat32Array(Float32Array.from(numbers));
const fromBinary = binary => binary.toFloat32Array();

function cosineTopK(matrix, dims, query, k) {
  const rows = matrix.length / dims;
  const best = [];
  for (let r = 0; r < rows; r++) {
    let dot = 0;
    const o = r * dims;
    for (let i = 0; i < dims; i++) dot += matrix[o + i] * query[i];
    if (best.length < k || dot > best[best.length - 1].score) {
      best.push({ index: r, score: dot });
      best.sort((a, b) => b.score - a.score);
      if (best.length > k) best.pop();
    }
  }
  return best;
}

function saveF32(file, rows) {
  const flat = new Float32Array(rows.length * (rows[0]?.length || 0));
  rows.forEach((row, r) => flat.set(row, r * row.length));
  fs.writeFileSync(file, Buffer.from(flat.buffer));
}

function loadF32(file, dims) {
  const buf = fs.readFileSync(file);
  // copy so an odd byteOffset in Node's buffer pool can't throw
  const out = new Float32Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length));
  if (out.length % dims !== 0) throw new Error(`${file} is not a multiple of ${dims} numbers`);
  return out;
}

module.exports = { toBinary, fromBinary, cosineTopK, saveF32, loadF32 };
