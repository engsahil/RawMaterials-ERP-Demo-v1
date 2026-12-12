import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createPublicKey, verify } from 'node:crypto';
const run = promisify(execFile),
  script = fileURLToPath(new URL('../scripts/license.mjs', import.meta.url));
test('publisher CLI keeps issuer secret outside the project and emits an independently verifiable license', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'servixa-issuer-')),
    cwd = join(tmp, 'app'),
    pem = join(tmp, 'issuer.pem');
  try {
    await mkdir(join(cwd, 'src', 'services'), { recursive: true });
    await assert.rejects(
      run(process.execPath, [script, 'keygen', join(cwd, '..private.pem')], { cwd }),
    );
    await run(process.execPath, [script, 'keygen', pem], { cwd });
    const pub = JSON.parse(await readFile(join(cwd, 'src/services/public-key.json'), 'utf8'));
    assert.equal(pub.d, undefined);
    await run(process.execPath, [script, 'sign', pem, 'qa-subject', '2099-12-31'], { cwd });
    const l = JSON.parse(await readFile(join(cwd, 'business.servixa-license'), 'utf8'));
    assert.ok(
      verify(
        'sha256',
        Buffer.from(l.body),
        { key: createPublicKey({ key: pub, format: 'jwk' }), dsaEncoding: 'ieee-p1363' },
        Buffer.from(l.signature, 'base64url'),
      ),
    );
    assert.equal(JSON.parse(Buffer.from(l.body, 'base64url')).businessId, 'qa-subject');
    await assert.rejects(run(process.execPath, [script, 'keygen', pem], { cwd }));
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
