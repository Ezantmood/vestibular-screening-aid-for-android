import type { Identity } from './records';

// A local re-entry lock for an already verified and unexpired Firebase session.
// No biometric template or PRF output is saved. Unsupported devices retain the
// email sign-in option, and signing out always ends the underlying session.
export type LocalPasskey = { id: number[]; salt: number[]; proof: number[] };
const encoder = new TextEncoder();
const challenge = () => crypto.getRandomValues(new Uint8Array(32));
const statement = (who: Identity) =>
  encoder.encode(['vsa-reopen-v1', location.origin, who.uid].join('/'));

export async function hasPlatformLock() {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}
async function evaluate(id: number[], salt: number[]) {
  const assertion = await navigator.credentials.get({
    publicKey: {
      challenge: challenge(),
      userVerification: 'required',
      timeout: 60000,
      allowCredentials: [{ type: 'public-key', id: new Uint8Array(id) }],
      extensions: { prf: { eval: { first: new Uint8Array(salt) } } },
    },
  });
  if (!(assertion instanceof PublicKeyCredential)) throw Error('Unavailable');
  const secret = assertion.getClientExtensionResults().prf?.results?.first;
  if (!secret) throw Error('No local PRF');
  return crypto.subtle.importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);
}
export async function setUpLocalLock(who: Identity): Promise<LocalPasskey> {
  const salt = Array.from(challenge());
  const result = await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Vestibular Screening Aid' },
      user: {
        id: await crypto.subtle.digest('SHA-256', statement(who)),
        name: who.email,
        displayName: 'Clinic workspace',
      },
      challenge: challenge(),
      timeout: 60000,
      attestation: 'none',
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        userVerification: 'required',
        residentKey: 'preferred',
      },
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      extensions: { prf: { eval: { first: new Uint8Array(salt) } } },
    },
  });
  if (!(result instanceof PublicKeyCredential)) throw Error('Unavailable');
  const id = Array.from(new Uint8Array(result.rawId));
  const ext = result.getClientExtensionResults().prf;
  if (!ext?.enabled) throw Error('No local PRF');
  const key = ext.results?.first
    ? await crypto.subtle.importKey(
        'raw',
        ext.results.first,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign'],
      )
    : await evaluate(id, salt);
  const proof = Array.from(new Uint8Array(await crypto.subtle.sign('HMAC', key, statement(who))));
  return { id, salt, proof };
}
export async function reopen(who: Identity, enrolled: LocalPasskey) {
  const key = await evaluate(enrolled.id, enrolled.salt);
  return crypto.subtle.verify('HMAC', key, new Uint8Array(enrolled.proof), statement(who));
}
