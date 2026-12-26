'use strict';

/**
 * Cuts a file into chunks a person can hear explained one at a time.
 *
 * Chunk level, not word level, on purpose: the highlight in the page and the
 * audio both move a chunk at a time, so there is one clock and it cannot drift.
 * A chunk is 6 to 16 lines, and it ends at a blank line or a new top-level
 * declaration whenever one is close by, so a function is not cut in half.
 */

const DECLARATION = /^\s*(?:export\s+)?(?:async\s+)?(?:function|class|def|interface|struct|fn|func|const|let|var|type)\s+([A-Za-z_$][\w$]*)/;
const TOP_LEVEL = /^[^\s#/]/;

const LANGUAGE_BY_EXTENSION = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  java: 'java',
  kt: 'kotlin',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  cs: 'csharp',
  cpp: 'cpp',
  c: 'c',
  php: 'php',
  swift: 'swift',
};

function detectLanguage(filename = '', code = '') {
  const extension = String(filename).split('.').pop().toLowerCase();
  if (LANGUAGE_BY_EXTENSION[extension]) return LANGUAGE_BY_EXTENSION[extension];
  if (/^\s*(?:def |class |import |from \w+ import)/m.test(code)) return 'python';
  if (/^\s*(?:package |public class |private class |import java)/m.test(code)) return 'java';
  if (/^\s*(?:function |const |let |var |import .* from |export )/m.test(code)) return 'javascript';
  if (/^\s*func /m.test(code)) return 'go';
  return 'text';
}

function titleFor(lines, startLine, endLine) {
  for (const line of lines) {
    const match = line.match(DECLARATION);
    if (match) return match[1];
  }
  const first = lines.find((line) => line.trim().length) || '';
  if (/^\s*(?:import|#include|package|using)\b/.test(first)) return `imports (lines ${startLine}-${endLine})`;
  return `lines ${startLine}-${endLine}`;
}

/**
 * @param {string} code
 * @param {{maxLines?:number, minLines?:number}} [options]
 * @returns {Array<{index:number,startLine:number,endLine:number,code:string,title:string}>}
 */
function chunkCode(code, options = {}) {
  const maxLines = options.maxLines || 16;
  const minLines = options.minLines || 6;
  const lines = String(code).replace(/\r\n/g, '\n').split('\n');

  // trailing blank lines are not worth a chunk of their own
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();

  const chunks = [];
  let buffer = [];
  let start = 0;

  const close = (endIndex) => {
    if (!buffer.length) return;
    const body = buffer.join('\n');
    if (!body.trim()) {
      buffer = [];
      return;
    }
    const startLine = start + 1;
    const endLine = endIndex;
    chunks.push({
      index: chunks.length,
      startLine,
      endLine,
      code: body,
      title: titleFor(buffer, startLine, endLine),
    });
    buffer = [];
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const blank = !line.trim();

    if (blank && buffer.length >= minLines) {
      close(i); // the blank line itself belongs to neither chunk
      start = i + 1;
      continue;
    }

    const atTopLevel = TOP_LEVEL.test(line) && !blank;
    if (atTopLevel && buffer.length >= minLines && DECLARATION.test(line)) {
      // A decorator belongs to the declaration under it, so the cut moves up past
      // any @lines: hearing "@cache" at the end of the previous chunk explains nothing.
      let cut = i;
      while (cut - 1 >= start && /^\s*@/.test(lines[cut - 1])) cut -= 1;
      // the decorator lines are already in the buffer: take them back out, close
      // the chunk before them, and start the next chunk with them
      const carry = buffer.splice(Math.max(0, cut - start));
      close(i - carry.length);
      start = cut;
      buffer = carry;
    }

    if (!buffer.length) start = i;
    buffer.push(line);

    // over the limit: cut at the next blank line, or here if the block is done
    if (buffer.length >= maxLines) {
      const next = lines[i + 1];
      if (!next || !next.trim()) {
        close(i + 1);
        start = i + 1;
      } else if (buffer.length >= maxLines + 6) {
        close(i + 1);
        start = i + 1;
      }
    }
  }

  close(lines.length);
  return chunks;
}

module.exports = { chunkCode, detectLanguage };
