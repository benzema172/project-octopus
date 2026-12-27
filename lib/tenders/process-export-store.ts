import {emptyExportBook,readExportBook,scopeOk,MAX_EXPORT_SCOPES,type ExportBook} from "./process-export";
const openDb=()=>new Promise<IDBDatabase>((resolve,reject)=>{const r=indexedDB.open("octopus-tender-process-export-v1",1);r.onupgradeneeded=()=>r.result.createObjectStore("outboxes",{keyPath:"scope"});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(Error("Nie udało się otworzyć kolejki lokalnej."));r.onblocked=()=>reject(Error("Zamknij starszą kartę aplikacji."));});
export async function loadExportBook(scope:string):Promise<ExportBook>{
 if(!scopeOk(scope))throw Error("Nieprawidłowy zakres.");
 const db=await openDb();try{return await new Promise((resolve,reject)=>{const r=db.transaction("outboxes").objectStore("outboxes").get(scope);r.onsuccess=()=>{const v=r.result===undefined?emptyExportBook(scope):readExportBook(r.result,scope);if(v)resolve(v);else reject(Error("Uszkodzony rejestr lokalny. Nie nadpisano historii."));};r.onerror=()=>reject(Error("Nie udało się odczytać kolejki."));});}finally{db.close();}
}
export async function saveExportBook(book:ExportBook,expected:number):Promise<void>{
 if(!readExportBook(book,book.scope)||book.revision!==expected+1)throw Error("Nieprawidłowa rewizja kolejki.");
 const db=await openDb();try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction("outboxes","readwrite"),s=tx.objectStore("outboxes"),get=s.get(book.scope),count=s.count();let reason="",checked=false;
  tx.oncomplete=()=>reason?reject(Error(reason)):resolve();tx.onabort=tx.onerror=()=>reject(Error(reason||"Nie udało się zapisać kolejki lokalnej."));
  const check=()=>{if(checked||get.readyState!=="done"||count.readyState!=="done")return;checked=true;
   const old=get.result===undefined?emptyExportBook(book.scope):readExportBook(get.result,book.scope);
   if(!old){reason="Uszkodzona kolejka. Nie nadpisano historii.";return;}
   if(old.revision!==expected){reason="Kolejka zmieniła się w innej karcie. Odśwież przed kolejną próbą.";return;}
   if(get.result===undefined&&count.result>=MAX_EXPORT_SCOPES){reason="Limit 8 lokalnych zakresów. Nie usuwamy innych historii.";return;}
   s.put(book);
  };get.onsuccess=check;count.onsuccess=check;
 });}finally{db.close();}
}
