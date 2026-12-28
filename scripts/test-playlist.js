'use strict';

/** Checks on the chunk playlist the highlight follows. */

const assert = require('assert');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(__dirname, '..', 'public', 'playlist.js'), 'utf8');
const windowShim = {};
new Function('window', source)(windowShim);
const Playlist = windowShim.Playlist;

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

check('a playlist of three visits 0, 1, 2 then ends', () => {
  let state = Playlist.start(Playlist.create(3));
  const seen = [];
  while (state.playing) {
    seen.push(state.index);
    state = Playlist.next(state);
  }
  assert.deepStrictEqual(seen, [0, 1, 2]);
  assert.strictEqual(state.done, true);
});

check('progress runs 0 to 1 and ends at 1', () => {
  let state = Playlist.start(Playlist.create(2));
  assert.strictEqual(Playlist.progress(state), 0);
  state = Playlist.next(state);
  assert.strictEqual(Playlist.progress(state), 0.5);
  state = Playlist.next(state);
  assert.strictEqual(Playlist.progress(state), 1);
});

check('paused means paused: next() does nothing', () => {
  let state = Playlist.start(Playlist.create(3));
  state = Playlist.pause(state);
  assert.strictEqual(Playlist.next(state).index, 0);
});

check('resume after pause continues where it stopped', () => {
  let state = Playlist.start(Playlist.create(3));
  state = Playlist.next(state);
  state = Playlist.pause(state);
  state = Playlist.resume(state);
  assert.strictEqual(state.index, 1);
  assert.strictEqual(state.playing, true);
});

check('an empty playlist never plays', () => {
  const state = Playlist.start(Playlist.create(0));
  assert.strictEqual(state.playing, false);
  assert.strictEqual(Playlist.progress(state), 0);
});

// Counted, not written down: a fixed "/5" fails the suite as soon as a sixth check is
// added, even when every check passes.
console.log(`\n${passed}/${total} playlist checks passed`);
process.exit(passed === total ? 0 : 1);
