import publicKey from './public-key.json' with { type: 'json' };
import { need, today } from '../core/model.js';
const decode = (s) =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
export async function licenseStatus(license, businessId, active = false) {
  if (!license) return { state: 'Inactive', detail: 'No local license installed.' };
  try {
    need(
      typeof license.body === 'string' &&
        typeof license.signature === 'string' &&
        license.body.length < 10000,
      'Invalid license format.',
    );
    const key = await crypto.subtle.importKey(
      'jwk',
      publicKey,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    need(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        key,
        decode(license.signature),
        new TextEncoder().encode(license.body),
      ),
      'Signature verification failed.',
    );
    const data = JSON.parse(new TextDecoder().decode(decode(license.body)));
    need(
      data.application === 'Servixa Raw Materials ERP' && data.businessId === businessId,
      'License is not issued to this workspace.',
    );
    need(
      typeof data.licenseId === 'string' &&
        data.licenseId.length > 0 &&
        data.licenseId.length <= 160,
      'Invalid license identifier.',
    );
    need(
      /^\d{4}-\d{2}-\d{2}$/.test(data.expires) &&
        new Date(data.expires + 'T12:00Z').toISOString().slice(0, 10) === data.expires,
      'Invalid license expiry date.',
    );
    need(data.expires >= today(), 'License has expired.');
    return {
      state: active ? 'Activated' : 'Valid',
      detail: `Signed license · valid through ${data.expires}`,
      data,
    };
  } catch (e) {
    return { state: 'Invalid', detail: e.message };
  }
}
