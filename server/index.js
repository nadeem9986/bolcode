'use strict';

/**
 * BolCode server. No dependencies.
 *
 *   GET  /api/health    which mode, which models
 *   POST /api/load      a GitHub file link or pasted code -> chunks
 *   POST /api/explain   chunks -> one spoken explanation each, in order
 *   POST /api/question  the file -> one spoken question
 *   POST /api/answer    the learner's transcript -> a mark and a spoken reply
 *   POST /api/voice     audio -> transcript (the spoken answer)
 *   GET  /*             the app in public/
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

const config = require('./config');
const provider = require('./provider');
const { chunkCode, detectLanguage } = require('./chunker');
const { loadSource, SourceError } = require('./source');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
};
const MAX_CHUNKS = 14;

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error('That request is too large.'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('The request body must be JSON.'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handleLoad(req, res) {
  const body = await readBody(req);
  const source = await loadSource(body);
  const language = detectLanguage(source.name, source.code);
  // one chunking, used for both the chunks the page gets and the flag that says
  // whether it got all of them: two calls with different options can disagree
  const all = chunkCode(source.code, { maxLines: 16, minLines: 6 });
  const chunks = all.slice(0, MAX_CHUNKS);

  if (!chunks.length) throw new SourceError('That file has no code to explain.');

  return sendJson(res, 200, {
    file: {
      name: source.name,
      language,
      lineCount: source.code.replace(/\n$/, '').split('\n').length, // the last newline ends the last line, it does not start another
      kind: source.kind,
      url: source.url,
    },
    chunks,
    truncated: all.length > MAX_CHUNKS,
  });
}

async function handleExplain(req, res) {
  const body = await readBody(req, 4 * 1024 * 1024);
  // Only chunks with code in them are worth explaining: an empty one came back as
  // "this part has 0 lines", spoken as if it were an explanation of something.
  const chunks = (Array.isArray(body.chunks) ? body.chunks : [])
    .filter((chunk) => chunk && typeof chunk.code === 'string' && chunk.code.trim())
    .slice(0, MAX_CHUNKS);
  if (!chunks.length) return sendJson(res, 400, { error: { message: 'No chunks were sent.' } });

  const language = config.languages[body.languageCode] || body.languageCode || config.defaultLanguage;
  const fileLanguage = body.fileLanguage || 'code';
  const fileName = body.fileName || 'this file';

  const out = [];
  const notes = new Set();

  for (const chunk of chunks) {
    const explained = await provider.explainChunk(chunk, {
      language,
      fileName,
      fileLanguage,
      total: chunks.length,
    });
    (explained.notes || []).forEach((note) => notes.add(note));

    let audio = null;
    let audioError = null;
    try {
      const spoken = await provider.speak(explained.explanation, language);
      audio = { base64: spoken.audioBase64, mimeType: spoken.mimeType, durationSec: spoken.durationSec };
      (spoken.notes || []).forEach((note) => notes.add(note));
    } catch (error) {
      audioError = error.message;
    }

    out.push({
      index: chunk.index,
      explanation: explained.explanation,
      keyPoint: explained.keyPoint,
      provider: explained.provider,
      audio,
      audioError,
    });
  }

  return sendJson(res, 200, {
    chunks: out,
    language,
    provider: config.mode,
    notes: [...notes],
  });
}

async function handleQuestion(req, res) {
  const body = await readBody(req, 4 * 1024 * 1024);
  const chunks = Array.isArray(body.chunks) ? body.chunks.slice(0, MAX_CHUNKS) : [];
  // A question about no code is a question with nothing to answer: the page would
  // speak "what does this part do?" with no part behind it.
  if (!chunks.length) return sendJson(res, 400, { error: { message: 'No chunks were sent.' } });
  const language = config.languages[body.languageCode] || body.languageCode || config.defaultLanguage;
  const code = chunks.map((chunk) => chunk.code).join('\n\n');

  const question = await provider.makeQuestion({
    fileName: body.fileName || 'this file',
    fileLanguage: body.fileLanguage || 'code',
    chunks,
    code,
    language,
  });

  const payload = {
    question: question.question,
    expectedAnswer: question.expectedAnswer,
    keyTerms: question.keyTerms,
    provider: question.provider,
    notes: question.notes || [],
    audio: null,
    audioError: null,
  };

  try {
    const spoken = await provider.speak(question.question, language);
    payload.audio = { base64: spoken.audioBase64, mimeType: spoken.mimeType, durationSec: spoken.durationSec };
    payload.notes = payload.notes.concat(spoken.notes || []);
  } catch (error) {
    payload.audioError = error.message;
  }

  return sendJson(res, 200, payload);
}

async function handleAnswer(req, res) {
  const body = await readBody(req);
  const language = config.languages[body.languageCode] || body.languageCode || config.defaultLanguage;
  const transcript = String(body.transcript || '').trim();
  if (!transcript) return sendJson(res, 400, { error: { message: 'There is no answer to mark.' } });
  // Marking against no question told the learner "not quite" about something that
  // was never asked; say what is missing instead.
  if (!String(body.question || '').trim()) return sendJson(res, 400, { error: { message: 'There is no question to mark against.' } });

  const marked = await provider.gradeAnswer({
    question: body.question || '',
    expectedAnswer: body.expectedAnswer || '',
    keyTerms: Array.isArray(body.keyTerms) ? body.keyTerms : [],
    transcript,
    language,
  });

  const payload = {
    verdict: marked.verdict,
    feedback: marked.feedback,
    missingPoints: marked.missingPoints,
    provider: marked.provider,
    notes: marked.notes || [],
    audio: null,
    audioError: null,
  };

  try {
    const spoken = await provider.speak(marked.feedback, language);
    payload.audio = { base64: spoken.audioBase64, mimeType: spoken.mimeType, durationSec: spoken.durationSec };
    payload.notes = payload.notes.concat(spoken.notes || []);
  } catch (error) {
    payload.audioError = error.message;
  }

  return sendJson(res, 200, payload);
}

async function handleVoice(req, res) {
  const body = await readBody(req, Math.ceil((config.maxAudioBytes * 4) / 3) + 65536);
  const typedText = typeof body.typedText === 'string' ? body.typedText.trim() : '';
  const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
  if (!typedText && !audioBase64) {
    return sendJson(res, 400, { error: { message: 'Send audio or typedText.' } });
  }

  const heard = await provider.transcribe({
    typedText,
    audioBase64,
    mimeType: body.mimeType || 'audio/webm',
    language: body.language || 'auto',
  });

  return sendJson(res, 200, {
    transcript: heard.transcript,
    languageCode: heard.languageCode,
    provider: heard.provider,
    notes: heard.notes || [],
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const requested = url.pathname === '/' ? '/index.html' : url.pathname;
  const filePath = path.join(PUBLIC_DIR, path.normalize(requested).replace(/^(\.\.[/\\])+/, ''));

  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, data) => {
    if (error) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES[path.extname(filePath)] || 'application/octet-stream',
      'Content-Length': data.length,
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  const url = new URL(req.url, 'http://localhost');
  let status = 200;

  try {
    if (req.method === 'GET' && url.pathname === '/api/health') {
      return sendJson(res, 200, { ok: true, ...provider.info() });
    }
    if (req.method === 'POST' && url.pathname === '/api/load') return await handleLoad(req, res);
    if (req.method === 'POST' && url.pathname === '/api/explain') return await handleExplain(req, res);
    if (req.method === 'POST' && url.pathname === '/api/question') return await handleQuestion(req, res);
    if (req.method === 'POST' && url.pathname === '/api/answer') return await handleAnswer(req, res);
    if (req.method === 'POST' && url.pathname === '/api/voice') return await handleVoice(req, res);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      status = 405;
      return sendJson(res, 405, { error: { message: `${req.method} is not allowed here.` } });
    }
    return serveStatic(req, res);
  } catch (error) {
    status = error.status || 500;
    console.error(`${req.method} ${url.pathname} -> ${status}: ${error.message}`);
    return sendJson(res, status, { error: { message: error.message } });
  } finally {
    if (url.pathname.startsWith('/api/')) {
      console.log(`${req.method} ${url.pathname} ${status} ${Date.now() - started}ms`);
    }
  }
});

if (require.main === module) {
  server.listen(config.port, () => {
    const state = config.mode === 'sarvam' ? 'live Sarvam calls' : 'stub (no SARVAM_API_KEY)';
    console.log(`BolCode on http://localhost:${config.port} - ${state}`);
  });
}

module.exports = { server };
