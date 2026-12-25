import {expect,test} from "vitest";
import {messageIdFromHeaders,normalizeMessageId,platformMessageDigest,publicCaseLink,receivedWarsaw,reviewPlatformMessage,samePlatformMessage,PLATFORM_MESSAGE_HEADER_LIMIT} from "../lib/tenders/platform-messages";
const ws="10000000-0000-4000-8000-000000000001",t={id:"10000000-0000-4000-8000-000000000002",title:"Gołańcz",reference:"ZP.271.14.2026",procedure_url:"https://platformazakupowa.pl/transakcja/1421769",source_url:"https://ezamowienia.gov.pl/notice/123"};
const now=new Date("2026-12-25T13:00:00Z");
const base={reference:t.reference,sourceUrl:t.procedure_url,type:"opening",receivedAt:"2026-12-23T10:08:00.000Z",digest:"a".repeat(64),confirmed:true};
test("local header intake rejects body, duplicates, malformed and unbounded identifiers",()=>{
 const id=messageIdFromHeaders("From: private@person.test\r\nMessage-ID: <Public.1@EXAMPLE.test>\r\nSubject: Private subject\r\n\r\nPrivate body");
 expect(id).toBe("Public.1@example.test");
 expect(messageIdFromHeaders("Subject: no header\n\nMessage-ID: <body@fake.test>")).toBeNull();
 expect(messageIdFromHeaders("Message-ID: <a@b.test>\nMessage-ID: <a@b.test>\n\n")).toBeNull();
 expect(messageIdFromHeaders("Message-ID: <a@b.test>")).toBeNull();
 expect(messageIdFromHeaders("X: "+"x".repeat(PLATFORM_MESSAGE_HEADER_LIMIT)+"\nMessage-ID: <a@b.test>\n\n")).toBeNull();
 expect(normalizeMessageId("<abc..x@a.test>")).toBeNull();
 expect(normalizeMessageId("<a@a.test>\nBcc: other@a.test")).toBeNull();
});
test("digest is stable for bracket/host case but distinct for workspace and id-left case",async()=>{
 const a=await platformMessageDigest(ws,"<Notice@PLATFORM.test>");
 expect(a).toMatch(/^[a-f0-9]{64}$/);
 expect(await platformMessageDigest(ws,"Notice@platform.test")).toBe(a);
 expect(await platformMessageDigest(ws,"notice@platform.test")).not.toBe(a);
 expect(await platformMessageDigest("10000000-0000-4000-8000-000000000003","Notice@platform.test")).not.toBe(a);
});
test("strict Warsaw receipt time rejects nonexistent and ambiguous clocks and malformed civil dates",()=>{
 expect(receivedWarsaw("2026-12-23T11:08")).toBe(base.receivedAt);
 expect(receivedWarsaw("2026-03-29T02:30")).toBeNull();
 expect(receivedWarsaw("2026-10-25T02:30")).toBeNull();
 expect(receivedWarsaw("2026-02-30T12:00")).toBeNull();
});
test("same exact public reference and procedure link required; no arbitrary links, data or outcome",()=>{
 const result=reviewPlatformMessage(base,t,now);
 expect(result).toEqual({reference:t.reference,sourceUrl:t.procedure_url,type:"opening",receivedAt:base.receivedAt,digest:base.digest,verification:"manual_unverified"});
 expect(samePlatformMessage(result,result!)).toBe(true);
 expect(samePlatformMessage({...result,type:"award"},result!)).toBe(false);
 for(const x of [{reference:"ZP.271.14.2027"},{sourceUrl:t.source_url},{sourceUrl:t.procedure_url+"0"},{sourceUrl:t.procedure_url+"?token=private"},{sourceUrl:"https://platformazakupowa.pl.evil.test/transakcja/1421769"},{confirmed:false},{receivedAt:"2026-12-26T00:00:00.000Z"},{type:"unknown"},{subject:"private"},{digest:"BAD"}])expect(reviewPlatformMessage({...base,...x},t,now)).toBeNull();
 expect(publicCaseLink("https://user:pw@platformazakupowa.pl/transakcja/1421769")).toBeNull();
 expect(publicCaseLink(t.procedure_url+"/")).toBe(t.procedure_url);
 expect(reviewPlatformMessage(base,{...t,reference:null},now)).toBeNull();
});
