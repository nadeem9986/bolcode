'use strict';

/**
 * Chooses the stub or the real Sarvam calls, and says which one answered.
 *
 * Speech to text never falls back: a made-up transcript of the learner's answer
 * would be worse than an error. The three chat-shaped calls may fall back to the
 * offline reader, and the response carries a note saying so.
 */

const config = require('./config');
const stub = require('./stub');
const sarvam = require('./sarvam');

function info() {
  return {
    mode: config.mode,
    live: config.mode === 'sarvam',
    models:
      config.mode === 'sarvam'
        ? { stt: config.sttModel, chat: config.chatModel, tts: config.ttsModel }
        : { stt: null, chat: null, tts: null },
    languages: config.languages,
  };
}

async function transcribe(input) {
  if (config.mode === 'stub') return stub.transcribe(input);
  const audio = Buffer.from(input.audioBase64 || '', 'base64');
  if (!audio.length) {
    throw new sarvam.SarvamError('No audio was sent. Record an answer, or type it.', 400, null);
  }
  return sarvam.transcribe(audio, {
    mimeType: input.mimeType,
    languageCode: input.language && input.language !== 'auto' ? input.language : 'unknown',
  });
}

async function explainChunk(chunk, options) {
  if (config.mode === 'stub') return stub.explainChunk(chunk, options);
  try {
    return await sarvam.explainChunk(chunk, options);
  } catch (error) {
    return withFallbackNote(stub.explainChunk(chunk, options), error);
  }
}

async function makeQuestion(options) {
  if (config.mode === 'stub') return stub.makeQuestion(options);
  try {
    return await sarvam.makeQuestion(options);
  } catch (error) {
    return withFallbackNote(stub.makeQuestion(options), error);
  }
}

async function gradeAnswer(options) {
  if (config.mode === 'stub') return stub.gradeAnswer(options);
  try {
    return await sarvam.gradeAnswer(options);
  } catch (error) {
    return withFallbackNote(stub.gradeAnswer(options), error);
  }
}

async function speak(text, language) {
  if (config.mode === 'stub') return stub.speak(text);
  return sarvam.speak(text, language);
}

function withFallbackNote(result, error) {
  return {
    ...result,
    provider: 'rules',
    notes: [
      `The Sarvam call failed (${error.message}), so this came from the offline reader instead.`,
    ].concat(result.notes || []),
  };
}

module.exports = { info, transcribe, explainChunk, makeQuestion, gradeAnswer, speak };
