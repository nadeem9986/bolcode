'use strict';

/**
 * The Sarvam calls behind the tutor.
 *
 *   Saaras  POST /speech-to-text        the learner's spoken answer -> text
 *   chat    POST /v2/chat/completions   explain a chunk, ask a question, mark an answer
 *   Bulbul  POST /text-to-speech        every explanation, question and reply, spoken
 *
 * Endpoints and model ids follow the docs read on 2026-12-25; auth is the
 * `api-subscription-key` header. All three model calls use a JSON schema so the
 * page always receives the shape it renders.
 */

const config = require('./config');

const LANGUAGE_NAME = {
  'kn-IN': 'Kannada',
  'hi-IN': 'Hindi',
  'en-IN': 'English',
};

class SarvamError extends Error {
  constructor(message, status, body) {
    super(message);
    this.name = 'SarvamError';
    this.status = status;
    this.body = body;
  }
}

async function call(url, options) {
  let response;
  try {
    response = await fetch(url, { ...options, signal: AbortSignal.timeout(config.timeoutMs) });
  } catch (error) {
    throw new SarvamError(`Could not reach Sarvam (${error.message})`, 0, null);
  }
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  if (!response.ok) {
    const detail =
      (body && body.error && (body.error.message || body.error.code)) ||
      (body && body.detail) ||
      text.slice(0, 200);
    const hint =
      response.status === 403
        ? ' Check SARVAM_API_KEY in .env.'
        : response.status === 402
          ? ' The Sarvam account has no credits left.'
          : '';
    throw new SarvamError(`Sarvam returned ${response.status}: ${detail}.${hint}`, response.status, body);
  }
  return body;
}

async function transcribe(audio, options = {}) {
  const form = new FormData();
  form.append('file', new Blob([audio], { type: options.mimeType || 'audio/webm' }), options.filename || 'answer.webm');
  form.append('model', config.sttModel);
  form.append('language_code', options.languageCode || 'unknown');
  form.append('mode', 'transcribe');

  const body = await call(`${config.baseUrl}/speech-to-text`, {
    method: 'POST',
    headers: { 'api-subscription-key': config.apiKey },
    body: form,
  });

  return {
    transcript: (body && body.transcript) || '',
    languageCode: (body && body.language_code) || options.languageCode || 'unknown',
    provider: 'sarvam',
    model: config.sttModel,
    notes: [],
  };
}

async function speak(text, language = 'kn-IN') {
  const body = await call(`${config.baseUrl}/text-to-speech`, {
    method: 'POST',
    headers: { 'api-subscription-key': config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: String(text).slice(0, 2500),
      language_code: language,
      speaker: config.ttsSpeaker,
      model: config.ttsModel,
      speech_sample_rate: 22050,
    }),
  });

  const audio = body && Array.isArray(body.audios) ? body.audios[0] : null;
  if (!audio) throw new SarvamError('Sarvam returned no audio.', 0, body);
  return {
    audioBase64: audio,
    mimeType: 'audio/wav',
    durationSec: null,
    provider: 'sarvam',
    model: config.ttsModel,
    notes: [],
  };
}

async function chat({ system, user, schema, name, maxTokens = 500 }) {
  const body = await call(`${config.baseUrl}/v2/chat/completions`, {
    method: 'POST',
    headers: { 'api-subscription-key': config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.chatModel,
      temperature: 0.2,
      max_tokens: maxTokens,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: { name, strict: true, schema },
      },
    }),
  });

  const content =
    body && body.choices && body.choices[0] && body.choices[0].message
      ? body.choices[0].message.content
      : '';
  try {
    return JSON.parse(content);
  } catch {
    throw new SarvamError('The chat model did not return JSON.', 0, content);
  }
}

function languageName(code) {
  return LANGUAGE_NAME[code] || 'Kannada';
}

const EXPLAIN_SCHEMA = {
  type: 'object',
  properties: {
    explanation: { type: 'string', description: 'Two or three short spoken sentences.' },
    keyPoint: { type: 'string', description: 'One line, what to remember.' },
  },
  required: ['explanation', 'keyPoint'],
  additionalProperties: false,
};

async function explainChunk(chunk, options) {
  const language = languageName(options.language);
  const result = await chat({
    system: [
      'You are a patient code tutor for an Indian learner who is listening, not reading.',
      `Explain the chunk in ${language} only, in two or three short sentences, the way you would say it out loud.`,
      'Say what the code does and why, not what it looks like. Do not read punctuation or brackets aloud.',
      'If it is a function, say what goes in and what comes out. Never mention line numbers.',
    ].join(' '),
    user: [
      `File: ${options.fileName} (${options.fileLanguage})`,
      `Chunk ${chunk.index + 1} of ${options.total}, around "${chunk.title}".`,
      'Code:',
      chunk.code,
    ].join('\n'),
    schema: EXPLAIN_SCHEMA,
    name: 'chunk_explanation',
    maxTokens: 400,
  });

  return {
    explanation: String(result.explanation || '').slice(0, 1200),
    keyPoint: String(result.keyPoint || '').slice(0, 300),
    provider: 'sarvam',
    model: config.chatModel,
    notes: [],
  };
}

const QUESTION_SCHEMA = {
  type: 'object',
  properties: {
    question: { type: 'string' },
    expectedAnswer: { type: 'string' },
    keyTerms: { type: 'array', items: { type: 'string' } },
  },
  required: ['question', 'expectedAnswer', 'keyTerms'],
  additionalProperties: false,
};

async function makeQuestion(options) {
  const language = languageName(options.language);
  const result = await chat({
    system: [
      'You write one spoken comprehension question about a piece of code.',
      `Write the question in ${language}, answerable in one or two spoken sentences.`,
      'It must check understanding of what the code does, not syntax trivia.',
      'Give the expected answer in the same language, and two to four key terms (single words or short phrases) that a correct answer would contain.',
    ].join(' '),
    user: [
      `File: ${options.fileName} (${options.fileLanguage})`,
      'Code:',
      options.code.slice(0, 6000),
    ].join('\n'),
    schema: QUESTION_SCHEMA,
    name: 'tutor_question',
    maxTokens: 500,
  });

  return {
    question: String(result.question || '').slice(0, 500),
    expectedAnswer: String(result.expectedAnswer || '').slice(0, 800),
    keyTerms: (result.keyTerms || []).map((term) => String(term).slice(0, 60)).slice(0, 6),
    provider: 'sarvam',
    model: config.chatModel,
    notes: [],
  };
}

const GRADE_SCHEMA = {
  type: 'object',
  properties: {
    verdict: { type: 'string', enum: ['correct', 'partial', 'missed'] },
    feedback: { type: 'string' },
    missingPoints: { type: 'array', items: { type: 'string' } },
  },
  required: ['verdict', 'feedback', 'missingPoints'],
  additionalProperties: false,
};

async function gradeAnswer(options) {
  const language = languageName(options.language);
  const result = await chat({
    system: [
      'You mark a learner\'s spoken answer about code.',
      'The answer came from speech recognition, so forgive spelling, filler words and word order.',
      `verdict is correct, partial or missed. feedback is one or two kind, specific sentences in ${language}.`,
      'missingPoints lists what a full answer should have said and this one did not, in the same language.',
    ].join(' '),
    user: [
      `Question: ${options.question}`,
      `Expected answer: ${options.expectedAnswer}`,
      `Key terms: ${(options.keyTerms || []).join(', ')}`,
      `Learner said: ${options.transcript}`,
    ].join('\n'),
    schema: GRADE_SCHEMA,
    name: 'answer_marking',
    maxTokens: 400,
  });

  return {
    verdict: ['correct', 'partial', 'missed'].includes(result.verdict) ? result.verdict : 'partial',
    feedback: String(result.feedback || '').slice(0, 800),
    missingPoints: (result.missingPoints || []).map((point) => String(point).slice(0, 200)).slice(0, 5),
    provider: 'sarvam',
    model: config.chatModel,
    notes: [],
  };
}

module.exports = {
  transcribe,
  speak,
  explainChunk,
  makeQuestion,
  gradeAnswer,
  SarvamError,
  languageName,
};
