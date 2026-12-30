/* BolCode front end. No framework, no build step. */
(function () {
  'use strict';

  var $ = function (id) {
    return document.getElementById(id);
  };

  var els = {
    providerBadge: $('providerBadge'),
    lang: $('lang'),
    loadForm: $('loadForm'),
    urlInput: $('urlInput'),
    codeInput: $('codeInput'),
    sampleBtn: $('sampleBtn'),
    loadError: $('loadError'),
    workArea: $('workArea'),
    fileName: $('fileName'),
    fileMeta: $('fileMeta'),
    codeView: $('codeView'),
    startBtn: $('startBtn'),
    stopBtn: $('stopBtn'),
    questionBtn: $('questionBtn'),
    progressBar: $('progressBar'),
    playError: $('playError'),
    chunkBadge: $('chunkBadge'),
    chunkTitle: $('chunkTitle'),
    explanation: $('explanation'),
    keyPoint: $('keyPoint'),
    audio: $('audio'),
    explainNotes: $('explainNotes'),
    questionCard: $('questionCard'),
    questionText: $('questionText'),
    verdictBadge: $('verdictBadge'),
    recordBtn: $('recordBtn'),
    playQuestionBtn: $('playQuestionBtn'),
    answerForm: $('answerForm'),
    answerInput: $('answerInput'),
    heardAnswer: $('heardAnswer'),
    feedback: $('feedback'),
    answerNotes: $('answerNotes'),
  };

  var state = {
    file: null,
    chunks: [],
    explained: [],
    playlist: Playlist.create(0),
    question: null,
  };

  var recorder = null;
  var recordChunks = [];
  var recordTimer = null;
  var recordStarted = 0;

  var SAMPLE = [
    'function total(items, taxRate) {',
    '  let sum = 0;',
    '  for (const item of items) {',
    '    sum += item.price * item.qty;',
    '  }',
    '  const tax = sum * taxRate;',
    '  return sum + tax;',
    '}',
    '',
    'function summarise(items) {',
    '  const total = total(items, 0.05);',
    '  const count = items.length;',
    '  return `Rs ${total} for ${count} items`;',
    '}',
    '',
    'const basket = [',
    '  { price: 200, qty: 1 },',
    '  { price: 50, qty: 3 },',
    '];',
    '',
    'console.log(summarise(basket));',
  ].join('\n');

  function languageCode() {
    return { kn: 'kn-IN', hi: 'hi-IN', en: 'en-IN' }[els.lang.value] || 'kn-IN';
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showError(target, message) {
    target.textContent = message || '';
    target.hidden = !message;
  }

  function post(route, body) {
    return fetch(route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (response) {
      return response.json().then(function (data) {
        if (!response.ok) throw new Error((data.error && data.error.message) || 'The server said no.');
        return data;
      });
    });
  }

  function health() {
    fetch('/api/health')
      .then(function (r) {
        return r.json();
      })
      .then(function (info) {
        if (info.live) {
          els.providerBadge.textContent = 'Sarvam live · ' + info.models.chat;
          els.providerBadge.className = 'badge badge-live';
        } else {
          els.providerBadge.textContent = 'Stub mode · no Sarvam key';
          els.providerBadge.className = 'badge badge-stub';
          els.providerBadge.title = 'Paste SARVAM_API_KEY into .env and restart to use the real models.';
        }
      })
      .catch(function () {
        els.providerBadge.textContent = 'server not reachable';
        els.providerBadge.className = 'badge badge-stub';
      });
  }

  /* ---------------- loading ---------------- */

  function load(input) {
    showError(els.loadError, '');
    return post('/api/load', input)
      .then(function (data) {
        state.file = data.file;
        state.chunks = data.chunks;
        state.explained = [];
        state.playlist = Playlist.create(0);
        state.question = null;

        els.fileName.textContent = data.file.name;
        els.fileMeta.textContent =
          data.file.language + ' · ' + data.file.lineCount + ' lines · ' + data.chunks.length + ' chunks' +
          (data.truncated ? ' (only the first 14 are read)' : '');
        els.workArea.hidden = false;
        els.questionCard.hidden = true;
        els.startBtn.hidden = false;
        els.stopBtn.hidden = true;
        els.questionBtn.hidden = true;
        els.explanation.textContent = '';
        els.keyPoint.textContent = '';
        els.chunkTitle.textContent = 'Press "Walk me through it".';
        els.chunkBadge.textContent = '—';
        els.progressBar.style.width = '0%';

        renderCode();
        els.workArea.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return data;
      })
      .catch(function (error) {
        showError(els.loadError, error.message);
      });
  }

  function renderCode() {
    els.codeView.innerHTML = state.chunks
      .map(function (chunk) {
        return (
          '<div class="chunk" data-index="' + chunk.index + '">' +
          '<div class="chunk-head">' +
          '<span class="lines">' + chunk.startLine + '–' + chunk.endLine + '</span>' +
          '<span class="title">' + escapeHtml(chunk.title) + '</span>' +
          '</div>' +
          '<pre>' + escapeHtml(chunk.code) + '</pre>' +
          '</div>'
        );
      })
      .join('');
  }

  function highlight(index) {
    Array.prototype.forEach.call(els.codeView.querySelectorAll('.chunk'), function (node) {
      node.classList.toggle('active', Number(node.dataset.index) === index);
    });
    var active = els.codeView.querySelector('.chunk.active');
    if (active && active.scrollIntoView) {
      active.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  /* ---------------- the walkthrough ---------------- */

  function walk() {
    if (!state.chunks.length) return;
    showError(els.playError, '');
    els.startBtn.disabled = true;
    els.startBtn.textContent = 'Preparing…';

    post('/api/explain', {
      chunks: state.chunks,
      languageCode: els.lang.value,
      fileName: state.file.name,
      fileLanguage: state.file.language,
    })
      .then(function (data) {
        state.explained = data.chunks;
        state.playlist = Playlist.start(Playlist.create(data.chunks.length));

        els.explainNotes.innerHTML = (data.notes || [])
          .map(function (note) {
            return '<p>' + escapeHtml(note) + '</p>';
          })
          .join('');

        els.startBtn.disabled = false;
        els.startBtn.textContent = 'Start again';
        els.stopBtn.hidden = false;
        els.questionBtn.hidden = false;

        playCurrent();
      })
      .catch(function (error) {
        els.startBtn.disabled = false;
        els.startBtn.textContent = 'Walk me through it';
        showError(els.playError, error.message);
      });
  }

  function playCurrent() {
    var chunk = state.explained[state.playlist.index];
    if (!chunk) return finish();

    highlight(chunk.index);
    els.chunkBadge.textContent = 'chunk ' + (chunk.index + 1) + ' of ' + state.explained.length;
    els.chunkTitle.textContent = state.chunks[chunk.index].title;
    els.explanation.textContent = chunk.explanation;
    els.keyPoint.textContent = chunk.keyPoint || '';
    els.progressBar.style.width = Math.round(Playlist.progress(state.playlist) * 100) + '%';

    if (chunk.audio && chunk.audio.base64) {
      nextBtn.hidden = true;
      els.audio.src = 'data:' + chunk.audio.mimeType + ';base64,' + chunk.audio.base64;
      els.audio.play().catch(function () {
        // autoplay refused: the text is already on screen, and the button works
      });
    } else {
      // Only the audio's "ended" event moved the walk on, so a chunk with no voice
      // left it stuck on that chunk with no way forward. The words are on screen, so
      // the reader gets a button instead.
      if (chunk.audioError) showError(els.playError, 'The voice for this chunk failed: ' + chunk.audioError);
      els.audio.removeAttribute('src');
      nextBtn.hidden = false;
    }
  }

  function finish() {
    nextBtn.hidden = true;
    state.playlist = Playlist.pause(state.playlist);
    els.progressBar.style.width = '100%';
    els.chunkBadge.textContent = 'done';
    els.chunkTitle.textContent = 'That was the whole file.';
    els.stopBtn.hidden = true;
    els.questionBtn.hidden = false;
    els.questionBtn.classList.add('primary');
  }

  function advance() {
    state.playlist = Playlist.next(state.playlist);
    if (state.playlist.done) finish();
    else playCurrent();
  }

  // The button a chunk without a voice would otherwise leave the reader without.
  var nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'ghost';
  nextBtn.textContent = 'Next chunk';
  nextBtn.hidden = true;
  nextBtn.addEventListener('click', function () {
    showError(els.playError, '');
    advance();
  });
  if (els.stopBtn.parentNode) els.stopBtn.parentNode.insertBefore(nextBtn, els.stopBtn.nextSibling);

  els.audio.addEventListener('ended', advance);

  els.startBtn.addEventListener('click', walk);

  els.stopBtn.addEventListener('click', function () {
    if (state.playlist.playing) {
      state.playlist = Playlist.pause(state.playlist);
      els.audio.pause();
      els.stopBtn.textContent = 'Resume';
    } else {
      state.playlist = Playlist.resume(state.playlist);
      els.stopBtn.textContent = 'Pause';
      if (els.audio.src) els.audio.play().catch(function () {});
      else playCurrent();
    }
  });

  /* ---------------- the question ---------------- */

  function ask() {
    els.questionBtn.disabled = true;
    post('/api/question', {
      chunks: state.chunks,
      languageCode: els.lang.value,
      fileName: state.file.name,
      fileLanguage: state.file.language,
    })
      .then(function (data) {
        state.question = data;
        els.questionCard.hidden = false;
        els.questionText.textContent = data.question;
        els.verdictBadge.hidden = true;
        els.feedback.textContent = '';
        els.heardAnswer.textContent = '';
        els.answerNotes.innerHTML = (data.notes || [])
          .map(function (note) {
            return '<p>' + escapeHtml(note) + '</p>';
          })
          .join('');
        els.questionCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        if (data.audio && data.audio.base64) {
          els.audio.src = 'data:' + data.audio.mimeType + ';base64,' + data.audio.base64;
          els.audio.play().catch(function () {});
        } else if (data.audioError) {
          // The question is on screen but the voice is not coming; say why, the way
          // the chunk walkthrough already does, instead of leaving a silent page.
          showError(els.playError, 'The voice for the question failed: ' + data.audioError);
        }
      })
      .catch(function (error) {
        showError(els.playError, error.message);
      })
      .finally(function () {
        els.questionBtn.disabled = false;
      });
  }

  els.questionBtn.addEventListener('click', ask);

  // The selector said English while the panel still showed Kannada: the language was read
  // only when a request went out, so a change took effect at the next chunk and nothing on
  // screen said so. A change now re-asks for what is on screen, in the language selected.
  els.lang.addEventListener('change', function () {
    if (!state.chunks.length) return;
    if (state.explained && state.explained.length) {
      var index = state.playlist ? state.playlist.index : 0;
      post('/api/explain', {
        chunks: state.chunks,
        languageCode: els.lang.value,
        fileName: state.file.name,
        fileLanguage: state.file.language,
      })
        .then(function (data) {
          state.explained = data.chunks;
          // Mid-walk the chunk is played again, so the voice and the words agree.
          if (state.playlist && state.playlist.playing) playCurrent();
          else {
            var chunk = state.explained[index];
            if (!chunk) return;
            els.explanation.textContent = chunk.explanation;
            els.keyPoint.textContent = chunk.keyPoint || '';
          }
        })
        .catch(function () { /* keep the words that are already there rather than break the walk */ });
      return;
    }
    // A question on screen: asked again in the new language, but never over an answer
    // that was already marked.
    if (!els.questionCard.hidden && els.verdictBadge.hidden) ask();
  });

  els.playQuestionBtn.addEventListener('click', function () {
    if (!state.question || !state.question.audio) return;
    els.audio.src = 'data:' + state.question.audio.mimeType + ';base64,' + state.question.audio.base64;
    els.audio.play().catch(function () {});
  });

  /* ---------------- the answer ---------------- */

  function mark(transcript) {
    if (!state.question) return;
    els.feedback.textContent = 'Marking…';
    post('/api/answer', {
      transcript: transcript,
      question: state.question.question,
      expectedAnswer: state.question.expectedAnswer,
      keyTerms: state.question.keyTerms,
      languageCode: els.lang.value,
    })
      .then(function (data) {
        els.heardAnswer.textContent = 'You said: ' + transcript;
        els.verdictBadge.hidden = false;
        els.verdictBadge.textContent = data.verdict;
        els.verdictBadge.className = 'badge ' + (data.verdict === 'correct' ? 'badge-live' : data.verdict === 'partial' ? 'badge-stub' : 'badge-bad');
        els.feedback.textContent = data.feedback;
        els.answerNotes.innerHTML = (data.notes || [])
          .map(function (note) {
            return '<p>' + escapeHtml(note) + '</p>';
          })
          .join('');
        if (data.audio && data.audio.base64) {
          els.audio.src = 'data:' + data.audio.mimeType + ';base64,' + data.audio.base64;
          els.audio.play().catch(function () {});
        } else if (data.audioError) {
          els.answerNotes.innerHTML = els.answerNotes.innerHTML
            + '<p>' + escapeHtml('The voice for this reply failed: ' + data.audioError) + '</p>';
        }
      })
      .catch(function (error) {
        els.feedback.textContent = error.message;
      });
  }

  els.answerForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = els.answerInput.value.trim();
    if (!text) {
      // Pressing "Mark it" with an empty box used to do nothing at all, which reads as a
      // button that does not work. Say what is missing instead.
      els.feedback.textContent = 'Type your answer, or hold the button and say it.';
      els.answerInput.focus();
      return;
    }
    mark(text);
    els.answerInput.value = '';
  });

  function pickMime() {
    var options = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'];
    for (var i = 0; i < options.length; i += 1) {
      if (window.MediaRecorder && MediaRecorder.isTypeSupported(options[i])) return options[i];
    }
    return '';
  }

  function startRecording() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError(els.playError, 'This browser has no microphone. Type the answer instead.');
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ audio: true })
      .then(function (stream) {
        recordChunks = [];
        recorder = new MediaRecorder(stream, { mimeType: pickMime() });
        recorder.ondataavailable = function (event) {
          if (event.data && event.data.size) recordChunks.push(event.data);
        };
        recorder.onstop = function () {
          stream.getTracks().forEach(function (track) {
            track.stop();
          });
          clearInterval(recordTimer);
          els.recordBtn.textContent = 'Hold to answer';
          els.recordBtn.classList.remove('recording');
          var blob = new Blob(recordChunks, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 1200) {
            showError(els.playError, 'That was too short. Hold the button while you speak.');
            return;
          }
          var reader = new FileReader();
          reader.onload = function () {
            var base64 = String(reader.result).split(',')[1] || '';
            els.feedback.textContent = 'Listening…';
            post('/api/voice', { audioBase64: base64, mimeType: blob.type, language: languageCode() })
              .then(function (data) {
                els.feedback.textContent = '';
                mark(data.transcript);
              })
              .catch(function (error) {
                els.feedback.textContent = error.message;
              });
          };
          reader.readAsDataURL(blob);
        };
        recorder.start();
        recordStarted = Date.now();
        els.recordBtn.classList.add('recording');
        recordTimer = setInterval(function () {
          els.recordBtn.textContent = 'Recording… ' + Math.round((Date.now() - recordStarted) / 1000) + 's';
          if (Date.now() - recordStarted > 30000) stopRecording();
        }, 250);
      })
      .catch(function (error) {
        showError(els.playError, 'The microphone was refused (' + error.name + '). Type the answer instead.');
      });
  }

  function stopRecording() {
    if (recorder && recorder.state === 'recording') recorder.stop();
  }

  els.recordBtn.addEventListener('click', function () {
    if (recorder && recorder.state === 'recording') stopRecording();
    else startRecording();
  });

  /* ---------------- wiring ---------------- */

  els.loadForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var url = els.urlInput.value.trim();
    var code = els.codeInput.value;
    if (!url && !code.trim()) {
      showError(els.loadError, 'Paste a link or some code.');
      return;
    }
    load(url ? { url: url } : { code: code, name: 'pasted-code.txt' });
  });

  els.sampleBtn.addEventListener('click', function () {
    els.urlInput.value = '';
    els.codeInput.value = SAMPLE;
    load({ code: SAMPLE, name: 'basket.js' });
  });

  var params = new URLSearchParams(window.location.search);
  if (params.get('demo')) {
    els.codeInput.value = SAMPLE;
    load({ code: SAMPLE, name: 'basket.js' }).then(function () {
      {
        walk();
        // the first audio play is refused without a gesture in a headless run,
        // so move the highlight by hand for a screenshot
        setTimeout(function () {
          state.playlist = { ...state.playlist, index: Math.min(1, state.explained.length - 1) };
          playCurrent();
        }, 900);
      }
      if (params.get('demo') === 'marked') {
        setTimeout(function () {
          state.question = {
            question: 'ಈ ಕೋಡ್ ಒಟ್ಟು ಬೆಲೆಯನ್ನು ಹೇಗೆ ಲೆಕ್ಕ ಹಾಕುತ್ತದೆ?',
            expectedAnswer: 'ಐಟಂಗಳ ಬೆಲೆ ಮತ್ತು ಸಂಖ್ಯೆಯನ್ನು ಗುಣಿಸಿ ಕೂಡಿಸಿ, ನಂತರ ತೆರಿಗೆ ಸೇರಿಸುತ್ತದೆ.',
            keyTerms: ['total', 'tax', 'items'],
            audio: null,
          };
          els.questionCard.hidden = false;
          els.questionText.textContent = state.question.question;
          els.verdictBadge.hidden = false;
          els.verdictBadge.textContent = 'partial';
          els.verdictBadge.className = 'badge badge-stub';
          els.heardAnswer.textContent = 'You said: items ka price add karta hai';
          els.feedback.textContent = 'ಸ್ವಲ್ಪ ಸರಿ. ತೆರಿಗೆ ಸೇರಿಸುವುದನ್ನು ಹೇಳಲಿಲ್ಲ.';
        }, 1400);
      }
    });
  }

  health();
})();
