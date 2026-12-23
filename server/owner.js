/* The site owner signs in once with a long secret key. The key is the OWNER_KEY secret of the
   site and is never in the code. The browser gets a signed cookie in return: page scripts
   cannot read it, other sites cannot send it, and it ends after 30 days. A new OWNER_KEY
   makes every older cookie useless. */

const COOKIE = '__Host-tf_owner';
const DAYS = 30;
const text = new TextEncoder();

const hex = (buffer) => Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, '0')).join('');

const secretOf = (env) => (typeof env.OWNER_KEY === 'string' && env.OWNER_KEY.trim().length >= 20 ? env.OWNER_KEY.trim() : null);

async function sign(secret, message) {
  const key = await crypto.subtle.importKey('raw', text.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, text.encode(message)));
}

/* Compare two strings of the same kind without leaking how much of them matches. */
function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const cookie = (value, seconds) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Strict`;

export const ownerReady = (env) => secretOf(env) !== null;

export async function isOwner(request, env) {
  const secret = secretOf(env);
  const value = (request.headers.get('Cookie') || '').split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
  if (!secret || !value) return false;
  const [until, mark] = value.split('.');
  if (!/^\d{10,16}$/.test(until) || !mark || Number(until) < Date.now()) return false;
  return same(mark, await sign(secret, `owner until ${until}`));
}

/* The cookie for a right key, or null. Both sides are signed first, so their lengths are equal. */
export async function ownerSignIn(key, env) {
  const secret = secretOf(env);
  if (!secret || typeof key !== 'string') return null;
  if (!same(await sign(secret, key.trim()), await sign(secret, secret))) return null;
  const until = Date.now() + DAYS * 86400000;
  return cookie(`${until}.${await sign(secret, `owner until ${until}`)}`, DAYS * 86400);
}

export const ownerSignOut = () => cookie('', 0);
