'use strict';

/** Checks on where the code comes from: the link rewrite, the blocklist, the size cap. */

const assert = require('assert');

let passed = 0;
let failed = 0;
function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    console.log(`FAIL ${name}: ${error.message}`);
    failed += 1;
  }
}

// The module reads the global fetch, so each case installs its own.
function withFetch(response, fn) {
  const original = global.fetch;
  global.fetch = async () => response;
  try {
    return fn();
  } finally {
    global.fetch = original;
  }
}

function reply({ body = '', type = 'text/plain', status = 200, location = null } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => (name === 'content-type' ? type : name === 'location' ? location : null) },
    text: async () => body,
  };
}

const source = require('../server/source');

check('a GitHub blob link becomes the raw file, branch slashes included', () => {
  assert.deepStrictEqual(source.githubBlobToRaw('https://github.com/o/r/blob/main/src/app.js'), {
    raw: 'https://raw.githubusercontent.com/o/r/main/src/app.js',
    name: 'app.js',
  });
  assert.deepStrictEqual(source.githubBlobToRaw('https://github.com/o/r/blob/feature/login/src/app.js'), {
    raw: 'https://raw.githubusercontent.com/o/r/feature/login/src/app.js',
    name: 'app.js',
  });
});

check('an IPv4 address written the IPv6 way is refused', () => {
  for (const url of ['http://[::ffff:169.254.169.254]/latest/meta-data/', 'http://[::ffff:127.0.0.1]:8080/', 'http://[::ffff:a9fe:a9fe]/']) {
    assert.throws(() => source.assertFetchable(url), /cannot be read/, url);
  }
  assert.doesNotThrow(() => source.assertFetchable('http://[::ffff:8.8.8.8]/'));
});

const pending = [];
check('the size cap counts bytes, so a heavy file is refused', () => {
  const heavy = reply({ body: '₹'.repeat(150000) }); // 450 KB in UTF-8, 150000 characters
  pending.push(withFetch(heavy, () => source.loadSource({ url: 'https://example.com/heavy.txt' }))
    .then(() => { throw new Error('a 450 KB file was accepted'); }, (error) => {
      assert.match(error.message, /over 300 KB/);
    }));
});

check('a small text file comes back with its name', () => {
  const small = reply({ body: 'const a = 1;\n' });
  pending.push(withFetch(small, () => source.loadSource({ url: 'https://example.com/app.js' })).then((loaded) => {
    assert.strictEqual(loaded.code, 'const a = 1;\n');
    assert.strictEqual(loaded.name, 'app.js');
    assert.strictEqual(loaded.kind, 'url');
  }));
});

check('a link that is not text is refused', () => {
  const binary = reply({ type: 'image/png', body: 'x' });
  pending.push(withFetch(binary, () => source.loadSource({ url: 'https://example.com/a.png' }))
    .then(() => { throw new Error('an image was accepted'); }, (error) => {
      assert.match(error.message, /not a code file/);
    }));
});

Promise.all(pending).then(() => {
  console.log(`\n${passed}/${passed + failed} source checks passed`);
  process.exit(failed ? 1 : 0);
}, (error) => {
  console.log(`FAIL ${error.message}`);
  process.exit(1);
});
