// Small text helpers the printed pages share.
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = n => Math.round(n).toLocaleString('en-US');
const items = n => `${n} item${n === 1 ? '' : 's'}`;
module.exports = { esc, num, items };
