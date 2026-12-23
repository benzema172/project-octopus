import {expect,test,vi} from "vitest";
import {createHash} from "node:crypto";
import {PDFDocument,StandardFonts} from "pdf-lib";
import {crc32ForBytes} from "../lib/documents/secure-zip";
import {packageInventory,previewPackageMember} from "../lib/tenders/document-package";
vi.mock("server-only",()=>({}));
function storedZip(entries: Array<{ path: string; content: string | Buffer }>) {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, "utf8");
    const data = typeof entry.content==="string"?Buffer.from(entry.content,"utf8"):entry.content;
    const crc = crc32ForBytes(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    localParts.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(localOffset, 42);
    name.copy(central, 46);
    centralParts.push(central);
    localOffset += local.length + data.length;
  }
  const centralOffset = localOffset;
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(centralOffset, 16);
  return Buffer.concat([...localParts, ...centralParts, eocd]);
}
test("real ZIP inventory has paths, hashes and candidate/skipped status, not bytes or excerpts",()=>{
 const bytes=storedZip([{path:"SWZ/dokument.txt",content:"Opis robót"},{path:"projekt.pdf",content:"fałszywy PDF"},{path:"podpaczka.zip",content:"nie rozpakowuj"},{path:"pusty.txt",content:""}]);const r=packageInventory(bytes);
 expect(r.archiveSha256).toBe(createHash("sha256").update(bytes).digest("hex"));
 expect(r.items.map(i=>[i.path,i.status])).toEqual([["SWZ/dokument.txt","candidate"],["projekt.pdf","skipped"],["podpaczka.zip","skipped"],["pusty.txt","skipped"]]);expect(r.items[0].sha256).toBe(createHash("sha256").update("Opis robót").digest("hex"));expect(r.items[0]).not.toHaveProperty("bytes");expect(r.items[0]).not.toHaveProperty("text");
});
test("extracts selected real PDF and DOCX only; exact version identity and page marker",async()=>{
 const pdf=await PDFDocument.create();const font=await pdf.embedFont(StandardFonts.Helvetica);pdf.addPage().drawText("SWZ section 1",{font});
 const docx=storedZip([{path:"[Content_Types].xml",content:'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'},{path:"word/document.xml",content:'<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Warunki wykonania</w:t></w:r></w:p></w:body></w:document>'}]);
 const bytes=storedZip([{path:"SWZ/plik.pdf",content:Buffer.from(await pdf.save())},{path:"Projekt/opis.docx",content:docx}]);const inv=packageInventory(bytes);
 const a=await previewPackageMember(bytes,inv.archiveSha256,inv.items[0].path,inv.items[0].sha256);expect(a).toMatchObject({path:"SWZ/plik.pdf",text:expect.stringContaining("[Strona 1]\nSWZ section 1"),readPages:1});expect(a.text).not.toContain("Warunki wykonania");
 const b=await previewPackageMember(bytes,inv.archiveSha256,inv.items[1].path,inv.items[1].sha256);expect(b.text).toContain("Warunki wykonania");
 await expect(previewPackageMember(bytes,"a".repeat(64),inv.items[0].path,inv.items[0].sha256)).rejects.toThrow(/zmieniła/);
 await expect(previewPackageMember(bytes,inv.archiveSha256,inv.items[0].path,inv.items[1].sha256)).rejects.toThrow(/zgodny/);
});
test("rejects traversal, duplicate paths, excess count, deceptive declared size and CRC tampering",()=>{
 expect(()=>packageInventory(storedZip([{path:"../ukryty.txt",content:"x"}]))).toThrow();
 expect(()=>packageInventory(storedZip([{path:"a.txt",content:"x"},{path:"A.txt",content:"y"}]))).toThrow();
 expect(()=>packageInventory(storedZip(Array.from({length:25},(_,i)=>({path:`${i}.txt`,content:"x"}))))).toThrow(/24/);
 const bomb=storedZip([{path:"a.txt",content:"x"}]);bomb.writeUInt32LE(13*1024*1024,bomb.readUInt32LE(bomb.length-6)+24);expect(()=>packageInventory(bomb)).toThrow(/12 MB/);
 const crc=storedZip([{path:"a.txt",content:"x"}]);crc[35]^=1;expect(()=>packageInventory(crc)).toThrow();
});
test("macro-bearing disguised Office member never yields preview",async()=>{
 const office=storedZip([{path:"[Content_Types].xml",content:"<Types/>"},{path:"word/document.xml",content:"<document/>"},{path:"word/vbaProject.bin",content:"macro"}]);
 const bytes=storedZip([{path:"bad.docx",content:office}]),inv=packageInventory(bytes);
 await expect(previewPackageMember(bytes,inv.archiveSha256,inv.items[0].path,inv.items[0].sha256)).rejects.toThrow(/makra/);
});
const mock=vi.hoisted(()=>({user:vi.fn(),membership:vi.fn(),access:vi.fn(),from:vi.fn()}));
vi.mock("@/lib/tenders/document-intake",()=>import("../lib/tenders/document-intake"));vi.mock("@/lib/tenders/document-package",()=>import("../lib/tenders/document-package"));
vi.mock("@/lib/auth",()=>({getRequestUser:mock.user}));vi.mock("@/lib/data/workspace",()=>({getWorkspaceRoleForUser:mock.membership}));vi.mock("@/lib/authorization",()=>({hasDomainAccess:mock.access}));vi.mock("@/lib/supabase/service",()=>({createServiceSupabaseClient:()=>({from:mock.from})}));
import {POST} from "../app/api/company/tenders/document-package/route";
test("route requires same-origin workspace write access and case membership, reads only",async()=>{
 const workspaceId="00000000-0000-4000-8000-000000000001",tenderId="00000000-0000-4000-8000-000000000002",bytes=storedZip([{path:"a.txt",content:"dane"}]);
 const req=(origin="https://test")=>new Request(`https://test?workspaceId=${workspaceId}&tenderId=${tenderId}&mode=inventory`,{method:"POST",body:new Uint8Array(bytes),headers:{"content-type":"application/octet-stream",origin}});
 expect((await POST(req("https://evil"))).status).toBe(403);mock.user.mockResolvedValue(null);expect((await POST(req())).status).toBe(401);expect(mock.from).not.toHaveBeenCalled();mock.user.mockResolvedValue({id:"actor"});mock.membership.mockResolvedValue("member");mock.access.mockResolvedValue(false);expect((await POST(req())).status).toBe(403);expect(mock.from).not.toHaveBeenCalled();mock.access.mockResolvedValue(true);const q={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};q.select.mockReturnValue(q);q.eq.mockReturnValue(q);mock.from.mockReturnValue(q);expect((await POST(req())).status).toBe(404);expect(q.eq.mock.calls).toEqual([["workspace_id",workspaceId],["id",tenderId]]);q.maybeSingle.mockResolvedValue({data:{id:tenderId},error:null});const response=await POST(req());expect(response.status).toBe(200);expect(await response.json()).toMatchObject({items:[{path:"a.txt",status:"candidate"}]});
});
