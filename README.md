# BolCode — hear your code explained

Paste a GitHub file link (or the code itself), and BolCode explains it out loud a
chunk at a time in Kannada, Hindi or English. The chunk being spoken is
highlighted while it plays. At the end it asks one question, you answer with your
voice, and it tells you what you got and what you left out.

Built for the **Sarvam Year-End Hackathon**, Track 4 *Learn a New Skill*.

![A chunk being explained, and an answer marked](docs/screenshot-marked.png)

## How it works

1. **Load.** A `github.com/owner/repo/blob/...` link is rewritten to its raw URL
   and fetched; pasted code works too. The file is cut into chunks of 6 to 16
   lines, ending at a blank line or a new declaration so a function is not split
   in half. Each chunk is named after what it declares (`total`, `summarise`).
2. **Explain.** For each chunk the **Sarvam chat model** writes two or three
   spoken sentences in the chosen language: what the code does, not what it looks
   like. **Bulbul** speaks them.
3. **Follow.** The page plays the chunks in order and highlights the one
   speaking. Chunk level, not word level: one clock, so the highlight cannot
   drift from the voice.
4. **Ask.** The chat model writes one question about the file and Bulbul asks it
   out loud.
5. **Mark.** **Saaras** transcribes the spoken answer, the chat model marks it
   `correct`, `partial` or `missed` with one line of feedback and what was
   missing, and Bulbul says the feedback back.

| Product | Where | What breaks without it |
| --- | --- | --- |
| Chat (`sarvam-105b`) | `server/sarvam.js`: `explainChunk`, `makeQuestion`, `gradeAnswer` | Explanations and marking have to come from reading the code's shape |
| Bulbul (`bulbul:v4-flash`) | `server/sarvam.js`: `speak` | Nothing is spoken: the app becomes a text tutor |
| Saaras (`saaras:v4`) | `server/sarvam.js`: `transcribe` | The answer has to be typed |

All three model calls use a JSON schema, so the page always receives the shape
it renders.

## Run it

Node 18 or newer, no dependencies, no build step.

```bash
git clone https://github.com/nadeem9986/bolcode
cd bolcode
node server/index.js      # http://localhost:3000
```

It starts in **stub mode** with a yellow badge, and the whole loop still works.

### Put the real models in

```bash
cp .env.example .env      # paste the key from https://indus.sarvam.ai
node server/index.js
```

`server/config.js` is the only place the key and the model names are read. The
badge turns green and every call switches to Sarvam.

## A two minute look

[docs/demo.mp4](docs/demo.mp4) is a 114 second walkthrough, recorded in stub mode: the
chunks highlight one at a time, the explanation follows, one question is asked at the
end, and the answer is marked. The app runs its own labelled stub until an API key is
added.

## What is real and what is stubbed

| Piece | No key (stub) | With a key |
| --- | --- | --- |
| Loading a link or code, chunking, highlighting, the playlist | **Real.** Chunking is checked line by line: every line lands in exactly one chunk. | Same. |
| Explanations | **Stub.** Written from the shape of the chunk (a function with N inputs, a class, a loop, a condition) by rules, in the chosen language. | **Real.** The chat model, in Kannada, Hindi or English. |
| Question | **Stub.** "What does `total` do?", from the same reading. | **Real.** The chat model. |
| Marking | **Stub.** Keyword matching against the key terms, which is crude: a good Kannada paraphrase that never says the English identifiers scores lower than it deserves. The proof pins that behaviour so it is not mistaken for the real thing. | **Real.** The chat model, which marks meaning and forgives speech-recognition spelling. |
| Voice out | **Stub.** Quiet tones, timed to the sentence, playable, labelled. | **Real.** Bulbul. |
| Speech in | **Stub.** The audio is uploaded, and the server says plainly that nothing decoded it; the typed answer is used instead. | **Real.** Saaras, auto-detected language. |

Every stub response carries `provider: "stub"` and a note the page shows in
amber. If a real chat call fails, the offline reader answers instead and the note
says so; speech to text never falls back to something invented.

## Proof

```bash
npm test        # 6 chunker checks + 5 playlist checks
npm run prove   # 19 checks end to end against a running server
```

`npm run prove` starts its own server on a spare port in stub mode and checks:
every line of the sample file is in exactly one chunk; one explanation per chunk
in order; every explanation has real WAV audio; the page's own playlist visits
every chunk once and then stops (that is the highlight contract); a question
comes back with key terms and audio; a correct answer is marked correct, a vague
one is not, an empty one is refused; a real GitHub link loads and a repository
link is refused with a reason. The run on 2026-12-26: **19/19**, kept in
[docs/PROOF.md](docs/PROOF.md).

Demo without a microphone:

- `http://localhost:3000/?demo=walk` — loads the sample file and walks it
- `http://localhost:3000/?demo=marked` — the same, with a marked answer

## Layout

```
server/
  config.js    the only place the key and model names are read
  sarvam.js    the three real Sarvam calls plus the tutor prompts
  stub.js      the labelled stand-in for each, and the offline reader
  provider.js  picks stub or Sarvam; speech never falls back silently
  chunker.js   code -> chunks, with line numbers and names
  source.js    GitHub blob link -> raw URL -> text
  index.js     HTTP server, no dependencies
public/
  index.html, app.js, styles.css, playlist.js
scripts/
  prove.js, test-chunker.js, test-playlist.js
examples/
  basket.js    the sample file
```

## API

```
GET  /api/health    which mode, which models
POST /api/load      { url } or { code, name }
                    -> { file, chunks:[{index,startLine,endLine,title,code}] }
POST /api/explain   { chunks, languageCode, fileName, fileLanguage }
                    -> { chunks:[{index,explanation,keyPoint,audio}] }
POST /api/question  { chunks, languageCode, fileName }
                    -> { question, expectedAnswer, keyTerms, audio }
POST /api/answer    { transcript, question, expectedAnswer, keyTerms, languageCode }
                    -> { verdict, feedback, missingPoints, audio }
POST /api/voice     { audioBase64, mimeType, language } -> { transcript }
```

Sarvam endpoints, all with the `api-subscription-key` header:
`POST /speech-to-text` (multipart), `POST /v2/chat/completions` (JSON schema
output), `POST /text-to-speech` (base64 WAV back).

## Limits

- Public files only. A private repo needs a token, and the app does not ask for one.
- 14 chunks per file, about 220 lines. Longer files are cut and the page says so.
- Chunk-level sync. Word-level highlighting would need timestamped speech, which
  the TTS response does not carry.
- The playlist is proven, the voice is proven, but nobody has listened to a real
  Bulbul run yet: that needs the key.
- Desktop Chrome tested; the layout stacks on a phone but has not been used on one.
