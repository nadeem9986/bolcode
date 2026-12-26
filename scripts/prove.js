'use strict';

/**
 * End-to-end proof with the stub: code in, chunks out, one spoken explanation
 * per chunk in order, one question, one marked answer.
 *
 *   node scripts/prove.js
 *
 * Starts its own server on a spare port with SARVAM_MODE=stub. Exit 0 means
 * every check passed. Artifacts land in proof-output/.
 */

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const PORT = Number(process.env.PROOF_PORT || 3198);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.join(__dirname, '..', 'proof-output');

// the page's own playlist logic, loaded exactly as the browser loads it
const playlistSource = fs.readFileSync(path.join(__dirname, '..', 'public', 'playlist.js'), 'utf8');
const windowShim = {};
new Function('window', playlistSource)(windowShim);
const Playlist = windowShim.Playlist;

const results = [];
function check(name, condition, detail) {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
}

const SAMPLE = fs.readFileSync(path.join(__dirname, '..', 'examples', 'basket.js'), 'utf8');

async function post(route, body) {
  const response = await fetch(BASE + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  return { status: response.status, data };
}

async function waitForServer(timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(BASE + '/api/health');
      if (response.ok) return await response.json();
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 120));
  }
  throw new Error('The server did not come up.');
}

function wavBytes(base64) {
  return Buffer.from(base64, 'base64');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), SARVAM_MODE: 'stub' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => process.stdout.write(`  server | ${chunk}`));
  server.stderr.on('data', (chunk) => process.stderr.write(`  server! ${chunk}`));

  let exitCode = 1;
  try {
    const health = await waitForServer();
    check('server is up', health.ok === true, `mode=${health.mode}`);

    /* 1. load: code -> chunks that cover every line once */
    const loaded = await post('/api/load', { code: SAMPLE, name: 'basket.js' });
    const chunks = loaded.data.chunks || [];
    const file = loaded.data.file || {};
    check('sample file loads and is recognised as JavaScript', file.language === 'javascript', `${file.lineCount} lines`);
    check('the file splits into more than one chunk', chunks.length >= 3, `${chunks.length} chunks`);

    const covered = new Array(SAMPLE.split('\n').length + 2).fill(0);
    for (const chunk of chunks) {
      for (let line = chunk.startLine; line <= chunk.endLine; line += 1) covered[line] += 1;
    }
    const nonBlank = SAMPLE.split('\n')
      .map((line, index) => ({ line, number: index + 1 }))
      .filter((item) => item.line.trim())
      .map((item) => item.number);
    const missed = nonBlank.filter((number) => covered[number] === 0);
    const doubled = nonBlank.filter((number) => covered[number] > 1);
    check(
      'every line is in exactly one chunk',
      missed.length === 0 && doubled.length === 0,
      missed.length || doubled.length ? `missing ${missed}, doubled ${doubled}` : `${nonBlank.length} lines, no gaps, no overlap`
    );
    check(
      'chunks are named after what they declare',
      chunks.some((chunk) => chunk.title === 'total') && chunks.some((chunk) => chunk.title === 'summarise'),
      chunks.map((chunk) => chunk.title).join(', ')
    );

    /* 2. explain: one spoken explanation per chunk, in order */
    const explained = await post('/api/explain', {
      chunks,
      languageCode: 'kn',
      fileName: file.name,
      fileLanguage: file.language,
    });
    const spoken = explained.data.chunks || [];
    check('one explanation came back per chunk', spoken.length === chunks.length, `${spoken.length} of ${chunks.length}`);
    check(
      'explanations are in Kannada, as asked',
      spoken.every((item) => /[\u0C80-\u0CFF]/.test(item.explanation)),
      (spoken[0] && spoken[0].explanation) || ''
    );
    check(
      'the order matches the chunks, which is what the highlight follows',
      spoken.every((item, index) => item.index === chunks[index].index),
      spoken.map((item) => item.index).join(',')
    );

    let totalSeconds = 0;
    let allWav = true;
    spoken.forEach((item, index) => {
      if (!item.audio || !item.audio.base64) {
        allWav = false;
        return;
      }
      const bytes = wavBytes(item.audio.base64);
      if (bytes.slice(0, 4).toString('ascii') !== 'RIFF') allWav = false;
      totalSeconds += bytes.length / 32000;
      if (index === 0) fs.writeFileSync(path.join(OUT, 'chunk-1.wav'), bytes);
    });
    check('every chunk has real WAV audio', allWav, `${totalSeconds.toFixed(1)}s of audio in total`);

    /* 3. the sync contract: the page's own playlist walks 0..n-1 once, then stops */
    let state = Playlist.start(Playlist.create(spoken.length));
    const visited = [];
    while (state.playing) {
      visited.push(state.index);
      state = Playlist.next(state);
      if (visited.length > spoken.length + 2) break;
    }
    check(
      'the playlist visits every chunk once, in order, and then ends',
      visited.length === spoken.length &&
        visited.every((value, index) => value === index) &&
        state.done === true &&
        Playlist.progress(state) === 1,
      `visited ${visited.join(',')} then done`
    );

    /* 4. question */
    const asked = await post('/api/question', {
      chunks,
      languageCode: 'kn',
      fileName: file.name,
      fileLanguage: file.language,
    });
    check(
      'a question came back in Kannada with key terms and audio',
      Boolean(asked.data.question) &&
        /[\u0C80-\u0CFF]/.test(asked.data.question) &&
        (asked.data.keyTerms || []).length > 0 &&
        Boolean(asked.data.audio && asked.data.audio.base64),
      `${asked.data.question} · terms: ${(asked.data.keyTerms || []).join(', ')}`
    );
    if (asked.data.audio) fs.writeFileSync(path.join(OUT, 'question.wav'), wavBytes(asked.data.audio.base64));

    /* 5. marking */
    const markedCorrect = await post('/api/answer', {
      transcript: 'total ಫಂಕ್ಷನ್ ಪ್ರತಿ ಐಟಂ ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆ ಗುಣಿಸಿ ಕೂಡಿಸಿ, ನಂತರ tax ಸೇರಿಸಿ return ಮಾಡುತ್ತದೆ',
      question: asked.data.question,
      expectedAnswer: asked.data.expectedAnswer,
      keyTerms: asked.data.keyTerms,
      languageCode: 'kn',
    });
    check(
      'an answer that names the work is marked correct',
      markedCorrect.data.verdict === 'correct',
      `${markedCorrect.data.verdict}: ${markedCorrect.data.feedback}`
    );

    // The stub marks by key terms, so a good Kannada paraphrase that never says
    // the English identifiers scores lower than it deserves. That is the stub's
    // limit, not the app's: with a key the chat model marks the meaning. The
    // proof pins the documented behaviour so a change here is noticed.
    const markedParaphrase = await post('/api/answer', {
      transcript: 'ಪ್ರತಿ ಐಟಂ ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆಯನ್ನು ಗುಣಿಸಿ ಕೂಡಿಸುತ್ತದೆ',
      question: asked.data.question,
      expectedAnswer: asked.data.expectedAnswer,
      keyTerms: asked.data.keyTerms,
      languageCode: 'kn',
    });
    check(
      'the stub is honest about its limit: a paraphrase without the terms is only partial',
      markedParaphrase.data.verdict === 'partial',
      `${markedParaphrase.data.verdict}: ${markedParaphrase.data.feedback}`
    );

    const markedVague = await post('/api/answer', {
      transcript: 'ಗೊತ್ತಿಲ್ಲ',
      question: asked.data.question,
      expectedAnswer: asked.data.expectedAnswer,
      keyTerms: asked.data.keyTerms,
      languageCode: 'kn',
    });
    check(
      'an answer with nothing in it is not marked correct',
      markedVague.data.verdict !== 'correct',
      `${markedVague.data.verdict}: ${markedVague.data.feedback}`
    );
    check(
      'the marking comes back spoken as well',
      Boolean(markedVague.data.audio && markedVague.data.audio.base64),
      markedVague.data.audioError || 'audio present'
    );
    if (markedVague.data.audio) fs.writeFileSync(path.join(OUT, 'feedback.wav'), wavBytes(markedVague.data.audio.base64));

    const emptyAnswer = await post('/api/answer', { transcript: '   ' });
    check('an empty answer is refused, not marked', emptyAnswer.status === 400, `status ${emptyAnswer.status}`);

    /* 6. a real GitHub link, rewritten to raw and fetched */
    const link = await post('/api/load', {
      url: 'https://github.com/nadeem9986/bolkhata/blob/main/server/wav.js',
    });
    check(
      'a GitHub blob link loads the file behind it',
      link.status === 200 && (link.data.chunks || []).length > 0 && link.data.file.name === 'wav.js',
      `${link.status}, ${(link.data.chunks || []).length} chunks from ${link.data.file && link.data.file.url}`
    );

    const repoRoot = await post('/api/load', { url: 'https://github.com/nadeem9986/bolkhata' });
    check(
      'a repository link is refused with an explanation',
      repoRoot.status === 400 && /Open the file you want/.test(repoRoot.data.error.message),
      repoRoot.data.error && repoRoot.data.error.message
    );

    const nothing = await post('/api/load', {});
    check('an empty load is refused', nothing.status === 400, nothing.data.error && nothing.data.error.message);

    const passed = results.filter((result) => result.pass).length;
    console.log(`\n${passed}/${results.length} checks passed`);
    console.log(`Artifacts in ${OUT}`);
    exitCode = passed === results.length ? 0 : 1;

    fs.writeFileSync(
      path.join(OUT, 'prove.json'),
      JSON.stringify({ at: new Date().toISOString(), mode: 'stub', passed, total: results.length, results }, null, 2)
    );
  } catch (error) {
    console.error('PROOF FAILED:', error.message);
    exitCode = 1;
  } finally {
    server.kill();
  }

  process.exit(exitCode);
}

main();
