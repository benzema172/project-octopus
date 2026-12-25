// Local-only, encrypted original bytes. Metadata is explicitly restricted to public tender documents.
export const ORIGINAL_FILE_MAX=10*1024*1024, ORIGINAL_VAULT_MAX=80*1024*1024, ORIGINAL_CASE_MAX=24, ORIGINAL_RECORD_MAX=200;
const ITERATIONS=310_000, HASH=/^[a-f0-9]{64}$/, UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
export type OriginalMeta={id:string;scope:string;name:string;source:string;sha256:string;size:number;createdAt:string;salt:ArrayBuffer;iv:ArrayBuffer};
export type OriginalRecord={meta:OriginalMeta;cipher:ArrayBuffer};
export function originalScope(userId:string,workspaceId:string,tenderId:string){if(![userId,workspaceId,tenderId].every(v=>UUID.test(v)))throw Error('Nieprawidłowy zakres teczki.');return [userId,workspaceId,tenderId].map(v=>v.toLowerCase()).join('/');}
function validScope(s:string){return s.split('/').length===3&&s.split('/').every(v=>UUID.test(v));}
const hex=(bytes:ArrayBuffer)=>Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
export async function originalDigest(bytes:ArrayBuffer){return hex(await crypto.subtle.digest('SHA-256',bytes));}
const clean=(s:string,max:number)=>s.trim().length>0&&s.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(s);
export function validateOriginal(name:string,source:string,bytes:ArrayBuffer){
 if(!clean(name,200)||/[\\/:]/.test(name)||!clean(source,1000)||bytes.byteLength<4||bytes.byteLength>ORIGINAL_FILE_MAX)throw Error('Sprawdź nazwę, publiczne odwołanie i limit pliku 10 MiB.');
 const ext=name.split('.').at(-1)?.toLowerCase(),b=new Uint8Array(bytes);
 if(ext==='pdf'&&bytes.byteLength>=8&&[37,80,68,70,45].every((v,i)=>b[i]===v))return;
 if(['zip','docx','xlsx'].includes(ext??'')&&b[0]===80&&b[1]===75&&((b[2]===3&&b[3]===4)||(b[2]===5&&b[3]===6)))return;
 if((ext==='txt'||ext==='csv')&&!b.includes(0))return;
 throw Error('Nieobsługiwany format lub niezgodna sygnatura. PDF, ZIP, DOCX, XLSX, TXT, CSV.');
}
function checkPass(pass:string){if(pass.length<12||pass.length>200)throw Error('Hasło musi mieć 12–200 znaków.');}
const aad=(m:OriginalMeta)=>new TextEncoder().encode(JSON.stringify(['tender-original-v1',m.id,m.scope,m.name,m.source,m.sha256,m.size,m.createdAt]));
async function key(pass:string,salt:ArrayBuffer){checkPass(pass);const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(pass),'PBKDF2',false,['deriveKey']);return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:ITERATIONS},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);}
export function isOriginalMeta(m:OriginalMeta,scope:string){return validScope(scope)&&m.scope===scope&&HASH.test(m.sha256)&&m.id===scope+'/'+m.sha256&&clean(m.name,200)&&!/[\\/:]/.test(m.name)&&clean(m.source,1000)&&Number.isInteger(m.size)&&m.size>=4&&m.size<=ORIGINAL_FILE_MAX&&Number.isFinite(Date.parse(m.createdAt))&&m.salt instanceof ArrayBuffer&&m.salt.byteLength===16&&m.iv instanceof ArrayBuffer&&m.iv.byteLength===12;}
export async function encryptOriginal(scope:string,name:string,source:string,bytes:ArrayBuffer,pass:string):Promise<OriginalRecord>{
 if(!validScope(scope))throw Error('Nieprawidłowy zakres.');validateOriginal(name,source,bytes);checkPass(pass);
 const sha256=await originalDigest(bytes),salt=crypto.getRandomValues(new Uint8Array(16)).buffer,iv=crypto.getRandomValues(new Uint8Array(12)).buffer;
 const meta={id:scope+'/'+sha256,scope,name:name.trim(),source:source.trim(),sha256,size:bytes.byteLength,createdAt:new Date().toISOString(),salt,iv};
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad(meta)},await key(pass,salt),bytes);return {meta,cipher};
}
export async function decryptOriginal(record:OriginalRecord,scope:string,pass:string){
 const m=record.meta;if(!isOriginalMeta(m,scope)||!(record.cipher instanceof ArrayBuffer)||record.cipher.byteLength!==m.size+16)throw Error('Niespójny oryginał.');
 let bytes:ArrayBuffer;try{bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:m.iv,additionalData:aad(m)},await key(pass,m.salt),record.cipher);}catch{throw Error('Nieprawidłowe hasło lub zmieniony plik.');}
 if(bytes.byteLength!==m.size||await originalDigest(bytes)!==m.sha256)throw Error('Niezgodna suma SHA-256.');validateOriginal(m.name,m.source,bytes);return bytes;
}
export function originalAdmission(items:OriginalMeta[],m:OriginalMeta){
 if(items.some(x=>x.id===m.id))return 'duplicate';
 if(items.length>=ORIGINAL_RECORD_MAX||items.filter(x=>x.scope===m.scope).length>=ORIGINAL_CASE_MAX||items.reduce((sum,x)=>sum+x.size+16,0)+m.size+16>ORIGINAL_VAULT_MAX)return 'quota';
 return 'ok';
}
function openVault(){return new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open('octopus-tender-originals-v1',1);req.onupgradeneeded=()=>{req.result.createObjectStore('meta',{keyPath:'id'}).createIndex('scope','scope');req.result.createObjectStore('cipher');};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(Error('Nie udało się otworzyć lokalnej teczki.'));req.onblocked=()=>reject(Error('Zamknij starszą kartę aplikacji.'));});}
function request<T>(req:IDBRequest<T>){return new Promise<T>((resolve,reject)=>{req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
function completed(tx:IDBTransaction){return new Promise<void>((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(tx.error??Error('Operacja lokalna nie powiodła się.'));});}
export async function listOriginals(scope:string){const db=await openVault();try{const rows=await request<OriginalMeta[]>(db.transaction('meta').objectStore('meta').index('scope').getAll(scope));return rows.filter(m=>isOriginalMeta(m,scope)).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));}finally{db.close();}}
export async function addOriginal(record:OriginalRecord,scope:string){if(!isOriginalMeta(record.meta,scope)||record.cipher.byteLength!==record.meta.size+16)throw Error('Nieprawidłowy oryginał.');const db=await openVault();try{
 const tx=db.transaction(['meta','cipher'],'readwrite'),done=completed(tx);let status='';const req=tx.objectStore('meta').getAll();req.onsuccess=()=>{status=originalAdmission(req.result,record.meta);if(status==='ok'){tx.objectStore('meta').add(record.meta);tx.objectStore('cipher').add(record.cipher,record.meta.id);}};await done;if(status==='quota')throw Error('Limit lokalnej teczki: 24 pliki w sprawie, 200 plików lub 80 MiB łącznie.');if(status!=='ok')throw Error('Ten sam SHA-256 jest już zapisany w teczce.');
 }finally{db.close();}}
export async function getOriginal(scope:string,id:string):Promise<OriginalRecord>{const db=await openVault();try{const tx=db.transaction(['meta','cipher']),metaReq=tx.objectStore('meta').get(id),cipherReq=tx.objectStore('cipher').get(id);const [meta,cipher]=await Promise.all([request<OriginalMeta>(metaReq),request<ArrayBuffer>(cipherReq)]);if(!meta||!isOriginalMeta(meta,scope)||!cipher)throw Error('Nie znaleziono oryginału w tej teczce.');return {meta,cipher};}finally{db.close();}}
export async function removeOriginal(scope:string,id:string){const db=await openVault();try{const tx=db.transaction(['meta','cipher'],'readwrite'),done=completed(tx);const req=tx.objectStore('meta').get(id);req.onsuccess=()=>{if(req.result&&isOriginalMeta(req.result,scope)){tx.objectStore('meta').delete(id);tx.objectStore('cipher').delete(id);}};await done;}finally{db.close();}}
