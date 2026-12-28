'use strict';

/** Checks on the chunker: coverage, size, names, language detection. */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { chunkCode, detectLanguage } = require('../server/chunker');

const sample = fs.readFileSync(path.join(__dirname, '..', 'examples', 'basket.js'), 'utf8');
const python = [
  'import json',
  '',
  'def load(path):',
  '    with open(path) as f:',
  '        return json.load(f)',
  '',
  'def save(path, data):',
  '    with open(path, "w") as f:',
  '        json.dump(data, f)',
  '',
  'if __name__ == "__main__":',
  '    print(load("x.json"))',
].join('\n');

let passed = 0;
let total = 0;
function check(name, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    console.log(`FAIL ${name}: ${error.message}`);
  }
}

check('every non-blank line lands in exactly one chunk', () => {
  const chunks = chunkCode(sample);
  const lines = sample.split('\n');
  const count = new Array(lines.length + 1).fill(0);
  chunks.forEach((chunk) => {
    for (let n = chunk.startLine; n <= chunk.endLine; n += 1) count[n] += 1;
  });
  lines.forEach((line, index) => {
    const number = index + 1;
    if (!line.trim()) return;
    assert.strictEqual(count[number], 1, `line ${number} counted ${count[number]} times`);
  });
});

check('no chunk is longer than the cap plus a block', () => {
  const chunks = chunkCode(sample, { maxLines: 10, minLines: 4 });
  chunks.forEach((chunk) => {
    const size = chunk.endLine - chunk.startLine + 1;
    assert.ok(size <= 16, `chunk ${chunk.index} is ${size} lines`);
  });
});

check('chunks are named after the function they start with', () => {
  const titles = chunkCode(sample).map((chunk) => chunk.title);
  assert.ok(titles.includes('total'), titles.join(','));
  assert.ok(titles.includes('summarise'), titles.join(','));
});

check('python is detected and split on def', () => {
  assert.strictEqual(detectLanguage('x.py', python), 'python');
  const chunks = chunkCode(python);
  const titles = chunks.map((chunk) => chunk.title);
  assert.ok(titles.includes('load'), titles.join(','));
  assert.ok(titles.includes('save'), titles.join(','));
});

check('an empty file gives no chunks instead of an empty one', () => {
  assert.strictEqual(chunkCode('   \n\n').length, 0);
});

check('a one-line file is still one chunk', () => {
  const chunks = chunkCode('console.log(1)');
  assert.strictEqual(chunks.length, 1);
  assert.strictEqual(chunks[0].startLine, 1);
  assert.strictEqual(chunks[0].endLine, 1);
});

check('a decorator stays with the function under it', () => {
  const source = ['import os', 'A = 1', 'B = 2', 'C = 3', 'D = 4', 'E = 5', '@cache', 'def compute(x):', '    return x * 2'].join('\n');
  const chunks = chunkCode(source);
  const withDecorator = chunks.find((chunk) => chunk.title === 'compute');
  assert.ok(withDecorator, chunks.map((c) => c.title).join(','));
  assert.ok(withDecorator.code.startsWith('@cache'), withDecorator.code);
  const before = chunks.find((chunk) => chunk.index === withDecorator.index - 1);
  assert.ok(!/^@cache/m.test(before.code), 'the decorator was left behind in the previous chunk');
});

check('a chunk of a function body keeps the function name, not a local variable', () => {
  const body = [];
  for (let n = 0; n < 12; n += 1) body.push(`  const part${n} = await step(${n});`);
  const source = ['async function send(url) {', ...body, '  return url;', '}'].join('\n');
  const titles = chunkCode(source, { maxLines: 6, minLines: 4 }).map((chunk) => chunk.title);
  assert.ok(titles.length > 1, titles.join(','));
  assert.ok(
    titles.every((title) => title === 'send' || title.startsWith('send (lines ')),
    `a chunk of send's body was named after a local: ${titles.join(',')}`,
  );
});

// The total is counted, not written down: a fixed "/8" failed the suite as soon as a
// ninth check was added, even though every check passed.
console.log(`\n${passed}/${total} chunker checks passed`);
process.exit(passed === total ? 0 : 1);
