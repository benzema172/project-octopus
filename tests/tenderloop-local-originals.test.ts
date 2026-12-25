import {describe,it,expect} from 'vitest';
import {encryptOriginal,decryptOriginal,originalScope,originalAdmission,validateOriginal,ORIGINAL_VAULT_MAX} from '../lib/tenders/local-originals';
const ids=['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003'];
const scope=originalScope(ids[0],ids[1],ids[2]);const source='SWZ, testowy załącznik',pass='correct-test-passphrase';
const bytes=new TextEncoder().encode('%PDF-1.4 fixture').buffer;
describe('local encrypted originals',()=>{
 it('round-trips exact bytes, scope and metadata bound to authentication',async()=>{const r=await encryptOriginal(scope,'test.pdf',source,bytes,pass);expect(r.cipher.byteLength).toBe(bytes.byteLength+16);expect(await decryptOriginal(r,scope,pass)).toEqual(bytes);await expect(decryptOriginal(r,scope,'wrong-test-passphrase')).rejects.toThrow();await expect(decryptOriginal({...r,meta:{...r.meta,name:'other.pdf'}},scope,pass)).rejects.toThrow();await expect(decryptOriginal(r,originalScope(ids[2],ids[1],ids[0]),pass)).rejects.toThrow();});
 it('rejects invalid extension, binary mismatch, paths, missing source and weak passphrase',async()=>{expect(()=>validateOriginal('bad.exe',source,bytes)).toThrow();expect(()=>validateOriginal('../doc.pdf',source,bytes)).toThrow();expect(()=>validateOriginal('test.pdf','',bytes)).toThrow();expect(()=>validateOriginal('test.pdf',source,new TextEncoder().encode('not a pdf').buffer)).toThrow();await expect(encryptOriginal(scope,'test.pdf',source,bytes,'short')).rejects.toThrow();});
 it('blocks duplicate and bounded total even if names differ',async()=>{const {meta}=await encryptOriginal(scope,'test.pdf',source,bytes,pass);expect(originalAdmission([],meta)).toBe('ok');expect(originalAdmission([meta],{...meta,name:'new.pdf'})).toBe('duplicate');expect(originalAdmission([{...meta,id:'prior',size:ORIGINAL_VAULT_MAX}],meta)).toBe('quota');});
});
