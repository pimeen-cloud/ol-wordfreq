// Top-10 word frequency, built for speed.
//
// One pass over the raw input bytes. While scanning a word we fold its
// letters into a base-27 polynomial hash (digits 0..25). That hash is
// exact for words up to six letters, so short words never need a byte
// comparison; longer words are confirmed by comparing the actual bytes
// (native Buffer.compare once they get long), so hash collisions can
// never merge two different words.
//
// Words of one to three letters bypass the hash table entirely: their
// hash is a dense-enough index into a small counting array. Everything
// else goes into an open-addressing table (linear probing) whose slots
// pack offset, length, hash and count into one Int32Array, so a probe
// touches a single cache line. The table is pre-sized from the input
// length; if distinct words ever overflow it, counting restarts with a
// table twice as large, so no input can make it loop or miscount.
//
// Finally the ten best entries are kept in a tiny insertion-sorted
// array, ordered by count descending and then by the word's bytes
// ascending, which resolves ties at the tenth place exactly.

// require, not import: with no package.json beside it, Node runs this
// file as CommonJS and skips the module-format detection pass, which
// measurably costs more CPU than the counting itself on small inputs.
const { readFileSync, writeFileSync, readdirSync } = require('node:fs');

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

let inName = '';
for (const name of readdirSync(inDir)) {
  if (name.endsWith('.in')) { inName = name; break; }
  if (!inName) inName = name;
}
const buf = readFileSync(inDir + '/' + inName);
const n = buf.length;

// Count every word. Returns null if the table filled past its load
// limit, asking the caller to retry with a bigger one.
function count(cap) {
  const tab = new Int32Array(cap * 4); // per slot: offset+1, length, hash, count
  const mask = cap - 1;
  const shift = 32 - Math.log2(cap);
  const limit = cap * 0.7;
  const slots = [];                    // occupied slot indices, for the final scan
  const short = new Int32Array(19681); // counts for 1..3 letter words, by hash
  const shortOff = new Int32Array(19681);
  const shortUsed = [];
  let distinct = 0;
  let i = 0;
  while (i < n) {
    let b = buf[i];
    if (b >= 97 && b <= 122) {
      const start = i;
      let h = 0;
      do {
        h = (Math.imul(h, 27) + b - 97) | 0;
        i++;
        if (i >= n) break;
        b = buf[i];
      } while (b >= 97 && b <= 122);
      const len = i - start;
      if (len <= 3) {
        const si = (len === 1 ? 0 : len === 2 ? 26 : 755) + h;
        if (short[si] === 0) { shortOff[si] = start; shortUsed.push(si); }
        short[si]++;
        i++; // step over the separator that ended the word
        continue;
      }
      let idx = Math.imul(h, 0x9E3779B1) >>> shift;
      for (;;) {
        const base = idx << 2;
        const o = tab[base];
        if (o === 0) {
          tab[base] = start + 1;
          tab[base + 1] = len;
          tab[base + 2] = h;
          tab[base + 3] = 1;
          slots.push(idx);
          if (++distinct > limit) return null;
          break;
        }
        if (tab[base + 2] === h && tab[base + 1] === len) {
          if (len <= 6) { tab[base + 3]++; break; } // hash is exact here
          const oo = o - 1;
          if (len > 48) {
            if (buf.compare(buf, oo, oo + len, start, start + len) === 0) {
              tab[base + 3]++;
              break;
            }
          } else {
            let k = 0;
            while (k < len && buf[oo + k] === buf[start + k]) k++;
            if (k === len) { tab[base + 3]++; break; }
          }
        }
        idx = (idx + 1) & mask;
      }
      i++; // step over the separator that ended the word
    } else {
      i++;
    }
  }
  return [tab, slots, short, shortOff, shortUsed];
}

let cap = 8192;
while (cap < n / 6 && cap < 262144) cap <<= 1;
let counted = count(cap);
while (counted === null) {
  cap <<= 1;
  counted = count(cap);
}
const tab = counted[0];
const slots = counted[1];
const short = counted[2];
const shortOff = counted[3];
const shortUsed = counted[4];

// Lexicographic byte order: letter by letter, a word that is a prefix
// of another comes first.
function cmpWord(o1, l1, o2, l2) {
  const m = l1 < l2 ? l1 : l2;
  if (m > 48) return buf.compare(buf, o2, o2 + l2, o1, o1 + l1);
  for (let k = 0; k < m; k++) {
    const d = buf[o1 + k] - buf[o2 + k];
    if (d !== 0) return d;
  }
  return l1 - l2;
}

const topOff = new Int32Array(10);
const topLen = new Int32Array(10);
const topCnt = new Int32Array(10);
let topN = 0;

function consider(off, len, c) {
  if (topN === 10) {
    if (c < topCnt[9]) return;
    if (c === topCnt[9] && cmpWord(off, len, topOff[9], topLen[9]) > 0) return;
  }
  let j = topN < 10 ? topN : 9;
  while (j > 0 && (topCnt[j - 1] < c ||
      (topCnt[j - 1] === c && cmpWord(topOff[j - 1], topLen[j - 1], off, len) > 0))) {
    topOff[j] = topOff[j - 1];
    topLen[j] = topLen[j - 1];
    topCnt[j] = topCnt[j - 1];
    j--;
  }
  topOff[j] = off;
  topLen[j] = len;
  topCnt[j] = c;
  if (topN < 10) topN++;
}

for (let s = 0; s < slots.length; s++) {
  const base = slots[s] << 2;
  const c = tab[base + 3];
  if (topN === 10 && c < topCnt[9]) continue;
  consider(tab[base] - 1, tab[base + 1], c);
}
for (let s = 0; s < shortUsed.length; s++) {
  const si = shortUsed[s];
  const c = short[si];
  if (topN === 10 && c < topCnt[9]) continue;
  consider(shortOff[si], si < 26 ? 1 : si < 755 ? 2 : 3, c);
}

let out = '';
for (let s = 0; s < topN; s++) {
  out += buf.toString('latin1', topOff[s], topOff[s] + topLen[s]) + ' ' + topCnt[s] + '\n';
}
const outName = (inName.endsWith('.in') ? inName.slice(0, -3) : inName) + '.out';
writeFileSync(outDir + '/' + outName, out);
