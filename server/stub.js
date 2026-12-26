'use strict';

/**
 * The stub tutor: no key needed, and honest about it.
 *
 * Explanations come from reading the chunk's shape (a function, a class, a loop,
 * a condition, imports), questions from the same reading, and marking from how
 * many of the key terms the answer actually contains. It is plain logic, not a
 * model: every response says so.
 */

const { toneWav } = require('./wav');

const LANGUAGE_NAMES = { 'kn-IN': 'Kannada', 'hi-IN': 'Hindi', 'en-IN': 'English' };

function analyse(chunk) {
  const code = chunk.code || '';
  const lines = code.split('\n').filter((line) => line.trim());
  const declaration = code.match(/(?:function|class|def|interface|struct|fn|const|let|var)\s+([A-Za-z_$][\w$]*)/);
  const params = code.match(/\(([^)]*)\)/);
  const paramNames = params && params[1].trim() ? params[1].split(',').map((part) => part.trim().split(/[:=]/)[0]) : [];

  return {
    name: declaration ? declaration[1] : null,
    isClass: /^\s*(?:export\s+)?class\s+/m.test(code),
    isFunction: /(?:function\s+\w+|=>\s*\{|def\s+\w+)/.test(code),
    params: paramNames,
    hasLoop: /\b(for|while|forEach|map)\b/.test(code),
    hasIf: /\bif\s*\(|\bif\s+/.test(code),
    hasReturn: /\breturn\b/.test(code),
    hasFetch: /\bfetch\(|requests\.|axios|http\.|readFile/.test(code),
    hasConsole: /\bconsole\.log|print\(/.test(code),
    hasImport: /^\s*(?:import|from|#include|package|require\()/m.test(code),
    lineCount: lines.length,
  };
}

function doesSentence(info, language) {
  const pick = (kn, hi, en) => (language === 'kn-IN' ? kn : language === 'hi-IN' ? hi : en);

  if (info.hasFetch && info.hasReturn) {
    return pick('ಹೊರಗಿನಿಂದ ಡೇಟಾ ತಂದು ಅದನ್ನು ಹಿಂತಿರುಗಿಸುತ್ತದೆ.', 'बाहर से डेटा लाकर लौटाता है।', 'it fetches data and hands it back.');
  }
  if (info.hasLoop) {
    return pick('ಪಟ್ಟಿಯ ಪ್ರತಿ ಐಟಂ ಮೇಲೆ ಒಂದೇ ಕೆಲಸವನ್ನು ಮಾಡುತ್ತದೆ.', 'सूची के हर आइटम पर एक ही काम करता है।', 'it does the same thing to every item in a list.');
  }
  if (info.hasIf) {
    return pick('ಷರತ್ತು ನೋಡಿ, ಸರಿಯಾದರೆ ಒಂದು ದಾರಿ ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ.', 'शर्त देखकर सही होने पर एक रास्ता चुनता है।', 'it checks a condition and takes one path when it holds.');
  }
  if (info.hasReturn) {
    return pick('ಫಲಿತಾಂಶವನ್ನು ಹಿಂತಿರುಗಿಸುತ್ತದೆ.', 'नतीजा लौटाता है।', 'it returns a result.');
  }
  if (info.hasConsole) {
    return pick('ಫಲಿತಾಂಶವನ್ನು ತೆರೆ ಮೇಲೆ ತೋರಿಸುತ್ತದೆ.', 'नतीजा स्क्रीन पर दिखाता है।', 'it prints the result so you can see it.');
  }
  return pick('ಇಲ್ಲಿ ಕೆಲವು ಮೌಲ್ಯಗಳನ್ನು ಸಿದ್ಧಪಡಿಸುತ್ತದೆ.', 'यहाँ कुछ वैल्यू तैयार करता है।', 'it sets up some values.');
}

function explainChunk(chunk, options) {
  const language = options.language;
  const info = analyse(chunk);
  const pick = (kn, hi, en) => (language === 'kn-IN' ? kn : language === 'hi-IN' ? hi : en);

  let explanation;
  if (info.isClass && info.name) {
    explanation = pick(
      `${info.name} ಎಂಬ ಕ್ಲಾಸ್ ಇದೆ. ಇದು ಒಂದೇ ರೀತಿಯ ವಸ್ತುಗಳನ್ನು ಒಟ್ಟಿಗೆ ಇಡುತ್ತದೆ, ಮತ್ತು ಅವುಗಳ ಮೇಲೆ ಕೆಲಸ ಮಾಡುವ ವಿಧಾನಗಳನ್ನು ಹೊಂದಿದೆ.`,
      `${info.name} नाम की एक क्लास है। यह एक जैसी चीज़ों को एक साथ रखती है और उन पर काम करने के तरीके रखती है।`,
      `This is a class called ${info.name}. It keeps related data together and holds the methods that work on it.`
    );
  } else if (info.name && info.isFunction) {
    const params = info.params.length
      ? pick(`${info.params.length} ಇನ್‌ಪುಟ್ ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ`, `${info.params.length} इनपुट लेता है`, `takes ${info.params.length} input${info.params.length === 1 ? '' : 's'}`)
      : pick('ಇನ್‌ಪುಟ್ ಇಲ್ಲ', 'कोई इनपुट नहीं लेता', 'takes no input');
    explanation = pick(
      `${info.name} ಎಂಬ ಫಂಕ್ಷನ್ ಇದೆ, ಇದು ${params} ಮತ್ತು ${doesSentence(info, language)}`,
      `${info.name} नाम का एक फंक्शन है, यह ${params} और ${doesSentence(info, language)}`,
      `There is a function called ${info.name}. It ${params} and ${doesSentence(info, language)}`
    );
  } else if (info.hasImport) {
    explanation = pick(
      'ಈ ಭಾಗದಲ್ಲಿ ಬೇಕಾದ ಲೈಬ್ರರಿಗಳನ್ನು ತರಲಾಗಿದೆ. ಇವು ಮುಂದಿನ ಕೋಡ್ ಬಳಸುವ ಸಾಧನಗಳನ್ನು ಸಿದ್ಧಪಡಿಸುತ್ತವೆ.',
      'इस हिस्से में ज़रूरी लाइब्रेरी लाई गई हैं। ये आगे के कोड के लिए औज़ार तैयार करती हैं।',
      'This part pulls in the libraries the rest of the file uses.'
    );
  } else {
    explanation = pick(
      `ಈ ಭಾಗದಲ್ಲಿ ${info.lineCount} ಸಾಲುಗಳಿವೆ ಮತ್ತು ${doesSentence(info, language)}`,
      `इस हिस्से में ${info.lineCount} लाइनें हैं और यह ${doesSentence(info, language)}`,
      `This chunk is ${info.lineCount} lines and ${doesSentence(info, language)}`
    );
  }

  return {
    explanation,
    keyPoint: pick('ಮುಖ್ಯ ಅಂಶ: ಇದು ಏನು ಮಾಡುತ್ತದೆ ಎಂದು ನೆನಪಿಡಿ, ಹೇಗೆ ಬರೆಯಲಾಗಿದೆ ಎಂದಲ್ಲ.', 'मुख्य बात: यह क्या करता है यह याद रखें, कैसे लिखा है वह नहीं।', 'Key point: remember what it does, not how it is written.'),
    provider: 'stub',
    model: null,
    notes: ['Stub: this explanation was written from the shape of the code, not by the Sarvam chat model.'],
  };
}

function makeQuestion(options) {
  const language = options.language;
  const pick = (kn, hi, en) => (language === 'kn-IN' ? kn : language === 'hi-IN' ? hi : en);
  const chunks = options.chunks || [];
  const interesting = chunks.find((chunk) => analyse(chunk).name) || chunks[0] || { code: options.code || '', title: 'this file' };
  const info = analyse(interesting);

  const question = info.name
    ? pick(
        `${info.name} ಏನು ಮಾಡುತ್ತದೆ ಎಂದು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ಹೇಳಿ.`,
        `${info.name} क्या करता है, अपने शब्दों में बताइए।`,
        `In your own words, what does ${info.name} do?`
      )
    : pick('ಈ ಭಾಗ ಏನು ಮಾಡುತ್ತದೆ?', 'यह हिस्सा क्या करता है?', 'What does this part of the code do?');

  const expectedAnswer = doesSentence(info, language);
  const keyTerms = [info.name, info.hasLoop ? 'loop' : null, info.hasReturn ? 'return' : null, info.hasFetch ? 'data' : null]
    .filter(Boolean)
    .slice(0, 4);

  return {
    question,
    expectedAnswer,
    keyTerms,
    provider: 'stub',
    model: null,
    notes: ['Stub: this question was written from the shape of the code, not by the Sarvam chat model.'],
  };
}

function gradeAnswer(options) {
  const language = options.language;
  const pick = (kn, hi, en) => (language === 'kn-IN' ? kn : language === 'hi-IN' ? hi : en);
  const transcript = String(options.transcript || '').toLowerCase();
  const terms = (options.keyTerms || []).filter(Boolean);
  const expectedWords = String(options.expectedAnswer || '')
    .toLowerCase()
    // \p{M} matters: Kannada and Hindi vowel signs are combining marks, and
    // without them a word is split at every matra and nothing matches.
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((word) => word.length > 2);

  const hitTerms = terms.filter((term) => transcript.includes(String(term).toLowerCase()));
  const hitWords = expectedWords.filter((word) => transcript.includes(word));
  const termScore = terms.length ? hitTerms.length / terms.length : 0;
  const wordScore = expectedWords.length ? Math.min(1, hitWords.length / Math.max(3, expectedWords.length / 3)) : 0;
  const score = Math.max(termScore, wordScore * 0.8);

  let verdict = 'missed';
  if (score >= 0.6) verdict = 'correct';
  else if (score >= 0.2) verdict = 'partial';

  const missing = terms.filter((term) => !hitTerms.includes(term));
  const feedback =
    verdict === 'correct'
      ? pick('ಸರಿ, ಉತ್ತರ ಸರಿಯಾಗಿದೆ.', 'सही, जवाब ठीक है।', 'That is right.')
      : verdict === 'partial'
        ? pick('ಸ್ವಲ್ಪ ಸರಿ. ಇನ್ನೂ ಕೆಲವು ಅಂಶಗಳನ್ನು ಹೇಳಬೇಕಿತ್ತು.', 'थोड़ा सही। कुछ बातें छूट गईं।', 'Partly right. Something is missing.')
        : pick('ಇದು ಸರಿ ಇಲ್ಲ. ಒಂದು ಸಲ ಕೇಳಿ ಮತ್ತೆ ಹೇಳಿ.', 'यह सही नहीं है। एक बार सुनकर फिर बताइए।', 'Not quite. Listen once more and try again.');

  return {
    verdict,
    feedback: missing.length
      ? `${feedback} ${pick('ಬಿಟ್ಟು ಹೋದದ್ದು:', 'छूटा हुआ:', 'Missing:')} ${missing.join(', ')}.`
      : feedback,
    missingPoints: missing,
    provider: 'stub',
    model: null,
    notes: ['Stub: marked by matching key terms in the answer, not by the Sarvam chat model.'],
  };
}

function transcribe({ typedText, audioBase64, language }) {
  const typed = (typedText || '').trim();
  if (typed) {
    return {
      transcript: typed,
      languageCode: language && language !== 'unknown' ? language : 'en-IN',
      provider: 'stub',
      model: null,
      notes: ['Stub: no speech model is running, so the text typed next to the mic was used.'],
    };
  }
  return {
    transcript: 'it takes the input and returns the result',
    languageCode: language && language !== 'unknown' ? language : 'en-IN',
    provider: 'stub',
    model: null,
    notes: [
      `Stub: the audio was received (${Math.round(((audioBase64 || '').length * 3) / 4 / 1024)} KB) but nothing decoded it.`,
      'The answer below is a sample sentence, not what was said.',
    ],
  };
}

function speak(text) {
  const audio = toneWav(text);
  return {
    audioBase64: audio.buffer.toString('base64'),
    mimeType: audio.mimeType,
    durationSec: audio.durationSec,
    provider: 'stub',
    model: null,
    notes: ['Stub: placeholder tones timed to the sentence, not Bulbul speaking it.'],
  };
}

module.exports = { explainChunk, makeQuestion, gradeAnswer, transcribe, speak, analyse, LANGUAGE_NAMES };
