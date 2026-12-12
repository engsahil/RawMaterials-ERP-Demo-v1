// Publisher workstation only. Never package a private signing key with Servixa.
import {
  generateKeyPairSync,
  sign,
  randomUUID,
  createPrivateKey,
  createPublicKey,
} from 'node:crypto';
import { writeFileSync, readFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, relative, dirname, basename, join, sep, isAbsolute } from 'node:path';
const [op, path, arg, expires = '2099-12-31'] = process.argv.slice(2);
if (op === 'keygen') {
  if (!path) throw Error('Supply a new private-key path outside this project.');
  const destination = join(realpathSync(dirname(resolve(path))), basename(path));
  const rel = relative(realpathSync(process.cwd()), destination);
  if ((!rel.startsWith('..' + sep) && !isAbsolute(rel)) || existsSync(destination))
    throw Error('Supply a NEW private-key path outside this project.');
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  writeFileSync(destination, privateKey.export({ type: 'pkcs8', format: 'pem' }), {
    mode: 0o600,
    flag: 'wx',
  });
  writeFileSync(
    'src/services/public-key.json',
    JSON.stringify(publicKey.export({ format: 'jwk' }), null, 2) + '\n',
  );
  console.log('Public key installed. Keep the private file offline; rebuild before distribution.');
} else if (op === 'sign') {
  if (!path || !arg)
    throw Error('Usage: npm run license:sign -- /private/key.pem BUSINESS-ID [YYYY-MM-DD]');
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(expires) ||
    new Date(expires + 'T12:00Z').toISOString().slice(0, 10) !== expires
  )
    throw Error('Supply a valid YYYY-MM-DD expiry.');
  const issuer = createPrivateKey(readFileSync(path));
  const verification = createPublicKey(issuer).export({ format: 'jwk' });
  const embedded = JSON.parse(readFileSync('src/services/public-key.json', 'utf8'));
  if (
    verification.crv !== 'P-256' ||
    embedded.x !== verification.x ||
    embedded.y !== verification.y
  )
    throw Error('This issuer key does not match the embedded public key.');
  const payload = {
    application: 'Servixa Raw Materials ERP',
    licenseId: randomUUID(),
    businessId: arg,
    expires,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = sign('sha256', Buffer.from(body), {
    key: issuer,
    dsaEncoding: 'ieee-p1363',
  }).toString('base64url');
  writeFileSync('business.servixa-license', JSON.stringify({ body, signature }, null, 2));
  console.log('Wrote business.servixa-license');
} else throw Error('Use keygen or sign.');
