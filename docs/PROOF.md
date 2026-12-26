# Proof: code in, spoken chunks out, one marked answer

`npm run prove` starts its own server on port 3198 in stub mode and drives it over HTTP.
Run at 2026-12-26T01:26:22.851Z — **19/19 checks passed**.

| Check | Result | Detail |
| --- | --- | --- |
| server is up | pass | mode=stub |
| sample file loads and is recognised as JavaScript | pass | 22 lines |
| the file splits into more than one chunk | pass | 3 chunks |
| every line is in exactly one chunk | pass | 18 lines, no gaps, no overlap |
| chunks are named after what they declare | pass | total, summarise, basket |
| one explanation came back per chunk | pass | 3 of 3 |
| explanations are in Kannada, as asked | pass | total ಎಂಬ ಫಂಕ್ಷನ್ ಇದೆ, ಇದು 2 ಇನ್‌ಪುಟ್ ತೆಗೆದುಕೊಳ್ಳುತ್ತದೆ ಮತ್ತು ಪಟ್ಟಿಯ ಪ್ರತಿ ಐಟಂ ಮೇಲೆ ಒಂದೇ ಕೆಲಸವನ್ನು ಮಾಡುತ್ತದೆ. |
| the order matches the chunks, which is what the highlight follows | pass | 0,1,2 |
| every chunk has real WAV audio | pass | 17.2s of audio in total |
| the playlist visits every chunk once, in order, and then ends | pass | visited 0,1,2 then done |
| a question came back in Kannada with key terms and audio | pass | total ಏನು ಮಾಡುತ್ತದೆ ಎಂದು ನಿಮ್ಮ ಮಾತಿನಲ್ಲಿ ಹೇಳಿ. · terms: total, loop, return |
| an answer that names the work is marked correct | pass | correct: ಸರಿ, ಉತ್ತರ ಸರಿಯಾಗಿದೆ. ಬಿಟ್ಟು ಹೋದದ್ದು: loop. |
| the stub is honest about its limit: a paraphrase without the terms is only partial | pass | partial: ಸ್ವಲ್ಪ ಸರಿ. ಇನ್ನೂ ಕೆಲವು ಅಂಶಗಳನ್ನು ಹೇಳಬೇಕಿತ್ತು. ಬಿಟ್ಟು ಹೋದದ್ದು: total, loop, return. |
| an answer with nothing in it is not marked correct | pass | missed: ಇದು ಸರಿ ಇಲ್ಲ. ಒಂದು ಸಲ ಕೇಳಿ ಮತ್ತೆ ಹೇಳಿ. ಬಿಟ್ಟು ಹೋದದ್ದು: total, loop, return. |
| the marking comes back spoken as well | pass | audio present |
| an empty answer is refused, not marked | pass | status 400 |
| a GitHub blob link loads the file behind it | pass | 200, 6 chunks from https://raw.githubusercontent.com/nadeem9986/bolkhata/main/server/wav.js |
| a repository link is refused with an explanation | pass | That is a repository link. Open the file you want inside it and paste that link, or paste the code itself. |
| an empty load is refused | pass | Paste a GitHub file link or some code. |

## What this proves, and what it does not

Proves: chunking covers every line exactly once; the explanations come back one per chunk, in the
order the highlight follows; each one carries real WAV audio; the playlist walks the chunks once
and stops; a question arrives with key terms and audio; a correct answer is marked correct and an
empty one is refused; a GitHub blob link loads and a repository link is refused.

Does not prove: listening. With no key, explanations and questions are written by rules from the
shape of the code, the voice is placeholder tones, and speech recognition is not running at all.
The stub says all of that in the response and the page shows it. The first real run is with a key.

Artifacts: proof-output/chunk-1.wav, question.wav, feedback.wav, prove.json (not committed).
