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

// The server fetches whatever link a visitor pastes, so it must never be able to
// reach this machine or the network it sits in. Localhost, private ranges,
// link-local (where cloud metadata lives) and internal names are refused.
// An IPv4 address written the IPv6 way (::ffff:127.0.0.1, or ::ffff:7f00:1 in hex)
// reaches the same machine, so it is checked as the address it stands for. Without
// this, "[::ffff:169.254.169.254]" walked past every range below.
function ipv4InV6(host) {
  const match = /^::ffff:(.+)$/.exec(host);
  if (!match) return null;
  const rest = match[1];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(rest)) return rest;
  const hex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(rest);
  if (!hex) return null;
  const high = parseInt(hex[1], 16);
  const low = parseInt(hex[2], 16);
  return [high >> 8, high & 255, low >> 8, low & 255].join('.');
}

function blockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return 'no host';
  const mapped = ipv4InV6(host);
  if (mapped) return blockedHost(mapped);
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'a local name';
  if (host === '::1' || host === '::' || host === '0.0.0.0') return 'this machine';
  if (host.startsWith('fe80') || host.startsWith('fc') || host.startsWith('fd')) return 'a private address';
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    const a = Number(v4[1]);
    const b = Number(v4[2]);
    if (a === 0 || a === 10 || a === 127) return 'a private address';
    if (a === 169 && b === 254) return 'a link-local address';
    if (a === 172 && b >= 16 && b <= 31) return 'a private address';
    if (a === 192 && b === 168) return 'a private address';
    if (a === 100 && b >= 64 && b <= 127) return 'a private address';
  }
  return null;
}

function assertFetchable(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new SourceError('That does not look like a link.');
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new SourceError('Only http and https links can be read.');
  }
  const blocked = blockedHost(parsed.hostname);
  if (blocked) {
    throw new SourceError(`That link points at ${blocked}, so it cannot be read. Paste the code instead.`);
  }
  return parsed;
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

  // Follow redirects by hand so every hop is checked, not just the first one.
  let response;
  let hop = assertFetchable(target);
  try {
    for (let count = 0; count < 4; count += 1) {
      response = await fetch(hop, {
        headers: { 'User-Agent': 'bolcode', Accept: 'text/plain,*/*' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: 'manual',
      });
      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) break;
      hop = assertFetchable(new URL(location, hop).toString());
      target = hop.toString();
    }
  } catch (error) {
    if (error instanceof SourceError) throw error;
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
  // The limit is in bytes, so it is measured in bytes: counting characters let a 450 KB
  // file of rupee signs through as "150000" against a 300 KB limit.
  if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) {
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

module.exports = { loadSource, SourceError, githubBlobToRaw, assertFetchable };
