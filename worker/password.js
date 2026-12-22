import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

// Preserve the existing PBKDF2-SHA256 parameters and stored-hash format on Workers.
// Use the native implementation where supported, and the established library when
// the hosting runtime cannot accept this iteration count.
export async function derivePassword(password, salt, iterations, subtle = crypto.subtle) {
  const bytes = new TextEncoder().encode(password);
  const key = await subtle.importKey('raw', bytes, 'PBKDF2', false, ['deriveBits']);
  try {
    return new Uint8Array(await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256));
  } catch (error) {
    if (!/iteration counts above.*not supported/i.test(String(error?.message))) throw error;
    return pbkdf2Async(sha256, bytes, salt, { c: iterations, dkLen: 32 });
  }
}
