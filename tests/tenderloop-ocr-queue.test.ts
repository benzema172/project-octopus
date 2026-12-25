import {describe,it,expect} from "vitest";
import {createOcrQueue,validateOcrQueue,queueBegin,queueFinish,queueResume,nextOcrPages,queueBeginSave,queueFinishSave,queueDocument,deriveQueueKey,sealQueue,unsealQueue,queueId,validQueueRecord,OCR_QUEUE_TEXT_LIMIT} from "../lib/tenders/ocr-queue";
const scope="00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000003",hash="a".repeat(64),size=2000;
const job=()=>createOcrQueue(hash,size,"test.pdf",5);
describe("page-specific local OCR queue",()=>{
 it("binds exact file identity and page order; caps batches; rejects invalid manifests",()=>{
  const q=job();expect(q.rows.map(r=>r.page)).toEqual([1,2,3,4,5]);expect(nextOcrPages(q,"pending")).toEqual([1,2,3]);expect(nextOcrPages(q,"failed")).toEqual([]);
  expect(validateOcrQueue(q,hash,size)).toBe(true);expect(validateOcrQueue(q,"b".repeat(64),size)).toBe(false);expect(validateOcrQueue(q,hash,size+1)).toBe(false);
  expect(validateOcrQueue({...q,rows:[...q.rows].reverse()},hash,size)).toBe(false);expect(()=>createOcrQueue(hash,size,"test.pdf",201)).toThrow();expect(()=>createOcrQueue(hash,size,"../test.pdf",2)).toThrow();
 });
 it("keeps ready pages, retries failed pages selectively, detects interruption and wrong page count",()=>{
  let q=queueBegin(job(),1);q=queueFinish(q,1,{text:"Kanalizacja",pageCount:5,truncated:false});
  q=queueBegin(q,2);q=queueFinish(q,2,{text:"",pageCount:5,truncated:false});q=queueBegin(q,3);q=queueResume(q);
  expect(q.rows.map(r=>r.state)).toEqual(["ready","failed","failed","pending","pending"]);expect(nextOcrPages(q,"failed")).toEqual([2,3]);expect(nextOcrPages(q,"pending")).toEqual([4,5]);
  expect(()=>queueBegin(q,1)).toThrow();q=queueBegin(q,2);q=queueFinish(q,2,{text:"inny dokument",pageCount:4,truncated:false});
  expect(q.rows[1]).toMatchObject({state:"failed",attempts:2,text:"",error:"Niezgodna liczba stron PDF."});expect(q.rows[0].text).toBe("Kanalizacja");expect(validateOcrQueue(q,hash,size)).toBe(true);
 });
 it("truncation is explicit; only a per-page confirmed save becomes accepted; identical retry after uncertain result",()=>{
  let q=queueBegin(job(),4);q=queueFinish(q,4,{text:"a".repeat(OCR_QUEUE_TEXT_LIMIT+5),pageCount:5,truncated:false});
  expect(q.rows[3]).toMatchObject({state:"ready",truncated:true});expect(q.rows[3].text.length).toBe(OCR_QUEUE_TEXT_LIMIT);
  const doc=queueDocument(q,4);expect(doc.title).toContain(hash);expect(doc.content_excerpt).toContain("strona 4/5");expect(doc.content_excerpt).toContain("wynik skrócony");expect(doc.content_excerpt).toContain("nie pełna dokumentacja");expect(doc.content_excerpt.length).toBeLessThan(18000);
  expect(()=>queueDocument(q,1)).toThrow();q=queueBeginSave(q,4);q=queueResume(q);expect(q.rows[3].state).toBe("save_unknown");
  expect(queueDocument(q,4)).toEqual(doc);q=queueFinishSave(queueBeginSave(q,4),4,false);expect(q.rows[3].state).toBe("save_unknown");q=queueFinishSave(queueBeginSave(q,4),4,true);expect(q.rows[3].state).toBe("accepted");expect(q.rows[0].state).toBe("pending");expect(()=>queueBeginSave(q,4)).toThrow();expect(validateOcrQueue(q,hash,size)).toBe(true);
 });
 it("encrypts progress without plaintext in record, binds identity, revision and correct key",async()=>{
  let q=queueBegin(job(),1);q=queueFinish(q,1,{text:"prywatny wyciąg",pageCount:5,truncated:false});
  const salt=crypto.getRandomValues(new Uint8Array(16)).buffer,key=await deriveQueueKey("test-passphrase-long",salt),record=await sealQueue(scope,q,1,salt,key);
  expect(record.id).toBe(queueId(scope,hash));expect(validQueueRecord(record,scope,hash)).toBe(true);expect(JSON.stringify(record)).not.toContain("prywatny");expect(JSON.stringify(record)).not.toContain("test.pdf");expect(await unsealQueue(record,scope,hash,size,key)).toEqual(q);
  await expect(unsealQueue({...record,rev:2},scope,hash,size,key)).rejects.toThrow();await expect(unsealQueue(record,scope,hash,size+1,key)).rejects.toThrow();await expect(unsealQueue(record,scope.replace("000001","000004"),hash,size,key)).rejects.toThrow();
  const wrong=await deriveQueueKey("wrong-test-passphrase",salt);await expect(unsealQueue(record,scope,hash,size,wrong)).rejects.toThrow();await expect(deriveQueueKey("short",salt)).rejects.toThrow();
 });
});
