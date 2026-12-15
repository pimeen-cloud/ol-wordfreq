[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/pimeen-cloud/ol-wordfreq/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/pimeen-cloud/ol-wordfreq/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

# Fastest Top-10 Word Frequency Sprint in Node

`main.ts` reads the single `.in` file from `/input` (or
`$MAKEFUN_INPUT_DIR` when set) and writes the ten most frequent words
to the matching `.out` file in `/output` (or `$MAKEFUN_OUTPUT_DIR`),
one `word count` per line, count descending, ties broken by ascending
byte order. Fewer than ten distinct words simply produces fewer lines.

## How it works

Everything happens in one pass over the raw input bytes — no string
splitting, no regular expressions, no per-word allocation.

- While scanning a word, its letters are folded into a base-27
  polynomial hash (digits 0–25). For words up to six letters that value
  is an exact encoding of the word, so equality needs no further check.
  Longer words are confirmed by comparing the actual bytes (the native
  `Buffer.compare` once a word passes 48 letters), so two different
  words can never be merged by a hash collision, however crafted.
- Words of one to three letters skip the hash table: their hash indexes
  a small counting array directly.
- The rest go into an open-addressing hash table with linear probing.
  Each slot packs offset, length, hash and count into one
  `Int32Array`, so a probe touches a single cache line. The table is
  pre-sized from the input length; if the distinct-word count ever
  passes 70% load, counting restarts with a table twice as large, so
  no input can overflow it.
- The top ten are selected by scanning the occupied slots once and
  insertion-sorting into a ten-entry array ordered by count
  descending, then word bytes ascending — ties at tenth place are
  resolved exactly, including prefix words (`ab` before `aba`).

Two details mattered more than expected when measured:

- `require` instead of `import`: with no `package.json` beside it,
  Node runs `main.ts` as CommonJS and skips module-format detection,
  which cost more CPU than the counting itself on these input sizes.
- The word-scanning loop checks the buffer end explicitly instead of
  reading one byte past it as a sentinel; the out-of-bounds read made
  V8's typed-array load generic and slowed the loop noticeably.

## Measured

Local machine (shared, slow; Node 24), in-process medians of 25
interleaved runs, algorithm only, against a straightforward
latin1-scan + `Map` + top-10 baseline on synthetic inputs shaped like
the described tests plus the public practice file:

| input | size | this entry | Map baseline |
|---|---|---|---|
| practice (public) | 1.37 MB | 10.4 ms | 37.7 ms |
| 702 tiny words, 254k tokens | 0.71 MB | 3.2 ms | 22.1 ms |
| 38.4k distinct, all tied | 0.98 MB | 14.1 ms | 25.5 ms |
| 88k distinct, mostly once | 0.77 MB | 9.0 ms | 25.4 ms |
| 233k tokens, one line | 1.65 MB | 15.8 ms | 44.3 ms |
| prose-like, 30k distinct | 1.78 MB | 13.3 ms | 47.2 ms |
| 7 distinct, 430k tokens | 1.37 MB | 10.4 ms | 31.3 ms |
| long shared-prefix words | 4.58 MB | 18.3 ms | 36.6 ms |
| mixed-whitespace prose | 1.72 MB | 13.3 ms | 41.2 ms |

Total across the nine: about 108 ms vs 311 ms for the baseline.
Absolute numbers will differ on the grader; the ranking is what the
measurements support. Correctness was checked against the four public
examples and against a brute-force reference on randomized inputs
covering empty and whitespace-only text, CRLF/CR/tab mixes, missing
trailing whitespace, prefix ties, the word `constructor`, counts past
65,535, 3,000-letter words sharing a 2,999-letter prefix, and a
distinct-word flood that forces the table to restart larger.
