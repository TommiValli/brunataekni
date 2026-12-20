// Brunatækni: login and saving for the site editor at /admin
// Runs as a Cloudflare Worker. Settings (Settings → Variables and Secrets):
//   REPO            e.g. TommiValli/brunataekni
//   BRANCH          main
//   ALLOWED_ORIGINS https://brunataekni.is,https://tommivalli.github.io
//   GITHUB_TOKEN    (secret) fine-grained token: this repo only, Contents: Read and write
//   SESSION_SECRET  (secret) long random string
//   USERS           (secret) JSON: {"netfang":"pbkdf2$100000$salt$hash", ...} – created at /admin/new-account/

const EDITABLE = /^(index\.html|[a-z0-9-]+(\/[a-z0-9-]+)*\/index\.html|_data\/(company|process|sersvid)\.yml)$/;
const UPLOAD = /^assets\/img\/uploads\/[a-z0-9-]+\.(jpg|jpeg|png|webp)$/;
const MAX_UPLOAD = 6 * 1024 * 1024;
const enc = new TextEncoder();

const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function utf8ToB64(str) { const bytes = enc.encode(str); let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(bin); }
function b64ToUtf8(b64) { return new TextDecoder().decode(fromB64(b64.replace(/\n/g, ''))); }

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
async function makeToken(env, email) {
  const body = b64u(enc.encode(JSON.stringify({ e: email, x: Date.now() + 12 * 3600e3 })));
  return body + '.' + (await hmac(env.SESSION_SECRET, body));
}
async function readToken(env, req) {
  const t = (req.headers.get('Authorization') || '').replace(/^Bearer /, '');
  const [body, sig] = t.split('.');
  if (!body || !sig || (await hmac(env.SESSION_SECRET, body)) !== sig) return null;
  const p = JSON.parse(new TextDecoder().decode(fromB64(body.replace(/-/g, '+').replace(/_/g, '/'))));
  return p.x > Date.now() ? p.e : null;
}
async function checkPassword(stored, password) {
  const [alg, iter, salt, hash] = (stored || '').split('$');
  if (alg !== 'pbkdf2') return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromB64(salt), iterations: +iter }, key, 256);
  const got = btoa(String.fromCharCode(...new Uint8Array(bits)));
  let diff = got.length ^ hash.length;
  for (let i = 0; i < Math.min(got.length, hash.length); i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
function gh(env, path, init = {}) {
  return fetch(`https://api.github.com/repos/${env.REPO}/contents/${path}` + (init.method ? '' : `?ref=${env.BRANCH || 'main'}`), {
    ...init,
    headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'brunataekni-editor', Accept: 'application/vnd.github+json', ...(init.headers || {}) },
  });
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
    const cors = { 'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0] || '', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS', Vary: 'Origin' };
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
    const url = new URL(req.url);
    try {
      if (url.pathname === '/login' && req.method === 'POST') {
        const { email, password } = await req.json();
        const users = JSON.parse(env.USERS || '{}');
        const e = String(email || '').trim().toLowerCase();
        if (!(await checkPassword(users[e], String(password || '')))) return json({ error: 'Wrong email or password.' }, 401);
        return json({ token: await makeToken(env, e), email: e });
      }
      const user = await readToken(env, req);
      if (!user) return json({ error: 'Your session has expired. Please log in again.' }, 401);

      if (url.pathname === '/file' && req.method === 'GET') {
        const path = url.searchParams.get('path') || '';
        if (!EDITABLE.test(path)) return json({ error: 'This file can’t be edited.' }, 400);
        const r = await gh(env, path);
        if (!r.ok) return json({ error: `GitHub returned ${r.status}` }, 502);
        const f = await r.json();
        return json({ path, sha: f.sha, content: b64ToUtf8(f.content) });
      }
      if (url.pathname === '/file' && req.method === 'PUT') {
        const { path, content, sha } = await req.json();
        if (!EDITABLE.test(path)) return json({ error: 'This file can’t be edited.' }, 400);
        const r = await gh(env, path, { method: 'PUT', body: JSON.stringify({ message: `Site editor: ${path} (${user})`, content: utf8ToB64(content), sha, branch: env.BRANCH || 'main' }) });
        const out = await r.json();
        if (r.status === 409) return json({ error: 'Someone else changed this page in the meantime. Reload and try again.' }, 409);
        if (!r.ok) return json({ error: out.message || `GitHub returned ${r.status}` }, 502);
        return json({ sha: out.content.sha });
      }
      if (url.pathname === '/upload' && req.method === 'POST') {
        const { name, data } = await req.json();
        const safe = String(name || 'mynd').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[þ]/g, 'th').replace(/[ð]/g, 'd').replace(/[æ]/g, 'ae').replace(/[ö]/g, 'o')
          .replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'mynd';
        const ext = (String(name).match(/\.(jpe?g|png|webp)$/i) || ['', 'jpg'])[1].toLowerCase();
        const path = `assets/img/uploads/${safe}-${Date.now().toString(36)}.${ext}`;
        if (!UPLOAD.test(path)) return json({ error: 'Invalid file name.' }, 400);
        if (data.length * 0.75 > MAX_UPLOAD) return json({ error: 'The image is too large (max 6 MB).' }, 400);
        const r = await gh(env, path, { method: 'PUT', body: JSON.stringify({ message: `Site editor: new image ${path} (${user})`, content: data, branch: env.BRANCH || 'main' }) });
        if (!r.ok) return json({ error: `GitHub returned ${r.status}` }, 502);
        return json({ path: '/' + path });
      }
      if (url.pathname === '/me') return json({ email: user });
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      return json({ error: 'Error: ' + err.message }, 500);
    }
  },
};
