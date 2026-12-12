import { norm, need, text, id } from '../core/model.js';
import { commit, readRecord, snapshot } from '../db/index.js';
export const bytesTo64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b)));
export const from64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const digest = async (s) =>
  bytesTo64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
async function verifier(password, salt) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return bytesTo64(
    await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: from64(salt), iterations: 210000 },
      key,
      256,
    ),
  );
}
const equals = (a, b) =>
  a.length === b.length &&
  [...a].reduce((n, v, i) => n | (v.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;
export function username(v) {
  const n = norm(v);
  need(
    /^[a-z0-9._-]{3,50}$/.test(n),
    'Use 3–50 letters, numbers, periods, hyphens or underscores for the username.',
  );
  return n;
}
export function passwordValid(v) {
  need(
    typeof v === 'string' && v.length >= 8 && v.length <= 256,
    'Use a password of 8–256 characters.',
  );
  return v;
}
export async function signup(db, p) {
  const snap = await snapshot(db);
  need(
    !(await readRecord(db, 'accounts', 'admin')),
    'This device already has an owner. Sign in to the existing workspace.',
  );
  const salt = bytesTo64(crypto.getRandomValues(new Uint8Array(16))),
    token = id() + id();
  const a = {
    id: 'admin',
    username: username(p.username),
    salt,
    verifier: await verifier(passwordValid(p.password), salt),
    session: await digest(token),
    createdAt: new Date().toISOString(),
  };
  const cfg = {
    ...snap.data.settings[0],
    owner: text(p.owner, 'Owner name'),
    name: text(p.business, 'Business name'),
  };
  await commit(db, snap.revision, [
    { store: 'accounts', row: a },
    { store: 'settings', row: cfg },
  ]);
  return token;
}
export async function login(db, p) {
  const snap = await snapshot(db),
    a = await readRecord(db, 'accounts', 'admin');
  need(a, 'Create the local business account first.');
  const expected = await verifier(String(p.password), a.salt);
  need(
    norm(p.username) === a.username && equals(expected, a.verifier),
    'Username or password is incorrect.',
  );
  const token = id() + id();
  await commit(db, snap.revision, [
    { store: 'accounts', row: { ...a, session: await digest(token) } },
  ]);
  return token;
}
export async function authenticated(a, token) {
  return !!(a && token && a.session && equals(a.session, await digest(token)));
}
export async function logout(db) {
  const s = await snapshot(db),
    a = await readRecord(db, 'accounts', 'admin');
  if (a) await commit(db, s.revision, [{ store: 'accounts', row: { ...a, session: '' } }]);
}
export async function changeCredentials(db, p, token) {
  const s = await snapshot(db),
    a = await readRecord(db, 'accounts', 'admin');
  need(await authenticated(a, token), 'Sign in again.');
  need(equals(await verifier(p.current, a.salt), a.verifier), 'Current password is incorrect.');
  const salt = bytesTo64(crypto.getRandomValues(new Uint8Array(16)));
  await commit(db, s.revision, [
    {
      store: 'accounts',
      row: {
        ...a,
        username: username(p.username || a.username),
        ...(p.password ? { salt, verifier: await verifier(passwordValid(p.password), salt) } : {}),
      },
    },
  ]);
}
