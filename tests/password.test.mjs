import test from 'node:test';
import assert from 'node:assert/strict';
import { derivePassword } from '../worker/password.js';

test('the established compatibility implementation preserves the native stored-hash format and parameters',async()=>{
  const salt=new Uint8Array(16).fill(7),password='Local-interoperability-fixture';
  const expected=await derivePassword(password,salt,600000);
  const limited={importKey:crypto.subtle.importKey.bind(crypto.subtle),async deriveBits(){throw new Error('Pbkdf2 failed: iteration counts above 100000 are not supported');}};
  assert.deepEqual(await derivePassword(password,salt,600000,limited),expected);
  await assert.rejects(()=>derivePassword(password,salt,600000,{...limited,async deriveBits(){throw new Error('Unrelated runtime failure');}}),/Unrelated runtime failure/);
});
