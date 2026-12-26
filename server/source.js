'use strict';

/**
 * Where the code comes from: a GitHub link, any raw text URL, or pasted text.
 *
 * Only public pages, and only text. A github.com/.../blob/... link is rewritten
 * to its raw form, because that is the URL that returns the file rather than a
 * page full of HTML around it.
 */

const MAX_BYTES = 300 * 1024;
const TIMEOUT_MS = 15000;

class SourceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SourceError';
    this.status = 400;
  }
}

function githubBlobToRaw(url) {
  const match = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/([^/]+)\/(.+)$/);
  if (!match) return null;
  const [, owner, repo, branch, path] = match;
  return {
    raw: `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${path}`,
    name: path.split('/').pop(),
  };
}

function nameFromUrl(url) {
  try {
    const parsed = new URL(url);
    const last = parsed.pathname.split('/').filter(Boolean).pop() || 'file.txt';
    return decodeURIComponent(last);
  } catch {
    return 'file.txt';
  }
}

async function fetchText(url) {
  let target = url;
  let name = nameFromUrl(url);

  const blob = githubBlobToRaw(url);
  if (blob) {
    target = blob.raw;
    name = blob.name;
  }

  if (/^https?:\/\/github\.com\/[^/]+\/[^/]+\/?$/.test(url)) {
    throw new SourceError(
      'That is a repository link. Open the file you want inside it and paste that link, or paste the code itself.'
    );
  }

  let response;
  try {
    response = await fetch(target, {
      headers: { 'User-Agent': 'bolcode', Accept: 'text/plain,*/*' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: 'follow',
    });
  } catch (error) {
    throw new SourceError(`Could not reach that link (${error.message}).`);
  }

  if (!response.ok) {
    throw new SourceError(
      `That link answered ${response.status}. A private file cannot be read without signing in, so paste the code instead.`
    );
  }

  const type = response.headers.get('content-type') || '';
  if (!/text|json|xml|javascript|plain/i.test(type)) {
    throw new SourceError(`That link is ${type || 'not text'}, not a code file.`);
  }

  const text = await response.text();
  if (text.length > MAX_BYTES) {
    throw new SourceError('That file is over 300 KB. Paste the part you want explained.');
  }
  if (!text.trim()) throw new SourceError('That file is empty.');

  return { code: text, name, url: target };
}

/**
 * @param {{url?:string, code?:string, name?:string}} input
 */
async function loadSource(input) {
  const url = (input.url || '').trim();
  const code = typeof input.code === 'string' ? input.code : '';

  if (url) {
    const fetched = await fetchText(url);
    return { ...fetched, kind: 'url' };
  }
  if (code.trim()) {
    return {
      code,
      name: (input.name || '').trim() || 'pasted-code.txt',
      url: null,
      kind: 'text',
    };
  }
  throw new SourceError('Paste a GitHub file link or some code.');
}

module.exports = { loadSource, SourceError, githubBlobToRaw };
