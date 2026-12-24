import {describe,it,expect,vi} from "vitest";
import {REGIONAL_WINDOWS,regionalWindowRange,regionalRunKey,isRegionalWindow,type RegionalWindow} from "../lib/tenders/bzp-regions";
import {fetchTenderFeeds} from "../lib/tenders/scanner";
import {regionalDeadlineEvidence,regionalRevisionMatches,type RegionalDeadlineNotice} from "../lib/tenders/regional-deadlines";
const now=new Date("2026-12-22T21:15:00Z"),day=86400000;
const all=Object.keys(REGIONAL_WINDOWS) as RegionalWindow[];
const original:RegionalDeadlineNotice={source:"bzp",external_id:"2026/BZP 00000001/01",reference:"ocds-X",published_at:"2026-11-20T08:00:00Z",offer_deadline:"2026-12-20T08:00:00Z"};
const amendment:RegionalDeadlineNotice={source:"bzp",external_id:"2026/BZP 00000002/01",reference:"ocds-X",is_update:true,prior_external_id:original.external_id,published_at:"2026-12-05T08:00:00Z",previous_offer_deadline:original.offer_deadline,offer_deadline:"2027-01-03T08:00:00Z",revision_key:"2026/BZP 00000002/01"};
describe("TenderLoop bounded regional backfill",()=>{
  it("keeps recent and covers 60 rolling days with adjacent, non-overextended slices",()=>{
    const ranges=all.map(key=>regionalWindowRange(key,now));
    expect(ranges[0].to.getTime()).toBe(now.getTime());expect(ranges[0].from.getTime()).toBe(now.getTime()-14*day);expect(ranges.at(-1)?.from.toISOString()).toBe("2026-10-22T23:00:00.000Z");
    expect(ranges.every(range=>range.to.getTime()-range.from.getTime()<=14*day)).toBe(true);
    expect(ranges[1].to.getTime()).toBeGreaterThanOrEqual(ranges[0].from.getTime());
    for(let i=2;i<ranges.length;i++)expect(ranges[i].to.getTime()).toBe(ranges[i-1].from.getTime());
    for(const window of all.slice(1))expect(regionalWindowRange(window,new Date(now.getTime()-60*60000))).toEqual(regionalWindowRange(window,now));
    // 25-hour autumn day: historical end still overlaps the recent window late in the day.
    const fall=new Date("2026-10-25T22:55:00Z");expect(regionalWindowRange("d15-22",fall).to.getTime()).toBeGreaterThanOrEqual(regionalWindowRange("recent",fall).from.getTime());
    expect(isRegionalWindow("__proto__")).toBe(false);expect(isRegionalWindow("31-60")).toBe(false);
    expect(regionalRunKey("PL30","recent","2026-12-22")).toBe("regional:PL30:2026-12-22");
    expect(new Set(all.map(window=>regionalRunKey("PL30",window,"2026-12-22"))).size).toBe(all.length);
  });
  it.each(all)("requests only selected %s bounds and province, never national/TED",async(window)=>{
    const range=regionalWindowRange(window,now);
    const fetchImpl=vi.fn(async (url:URL)=>{
      expect(url.origin).toBe("https://ezamowienia.gov.pl");expect(url.searchParams.get("OrganizationProvince")).toBe("PL30");
      expect(url.searchParams.get("PublicationDateFrom")).toBe(range.from.toISOString());expect(url.searchParams.get("PublicationDateTo")).toBe(range.to.toISOString());
      expect(url.searchParams.get("PageSize")).toBe("100");return Response.json([]);
    });
    await fetchTenderFeeds({now,regionalProvince:"PL30",regionalWindow:window,sources:["ted"],fetchImpl:fetchImpl as unknown as typeof fetch});
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });
  it("caps full pages to 14 ordinary requests plus two retries in any older slice",async()=>{
    let calls=0;const range=regionalWindowRange("d31-40",now);
    const fetchImpl=vi.fn(async(url:URL)=>{
      calls++;expect(url.searchParams.get("PublicationDateFrom")).toBe(range.from.toISOString());expect(url.searchParams.get("PublicationDateTo")).toBe(range.to.toISOString());
      if(calls===1||calls===3)return new Response("try again",{status:500});
      return Response.json(Array.from({length:100},(_,i)=>({objectId:`cursor-${calls}-${i}`})));
    });
    const result=await fetchTenderFeeds({now,regionalProvince:"PL30",regionalWindow:"d31-40",fetchImpl:fetchImpl as unknown as typeof fetch});
    expect(calls).toBe(16);expect(result.sources[0].status).toBe("partial");expect(result.sources[0].message).toContain("limit stron");
  });
  it("rejects invalid window or a window on a national scan before provider calls",async()=>{
    const fetchImpl=vi.fn();
    await expect(fetchTenderFeeds({now,regionalProvince:"PL30",regionalWindow:"arbitrary" as RegionalWindow,fetchImpl})).rejects.toThrow();
    await expect(fetchTenderFeeds({now,regionalWindow:"d15-22",fetchImpl})).rejects.toThrow();expect(fetchImpl).not.toHaveBeenCalled();
  });
});
describe("TenderLoop regional deadline provenance",()=>{
  it("uses latest explicitly linked deadline and not an older foreign amendment",()=>{
    const later={...amendment,external_id:"2026/BZP 00000003/01",revision_key:"2026/BZP 00000003/01",published_at:"2026-12-07T08:00:00Z",previous_offer_deadline:amendment.offer_deadline,offer_deadline:"2027-01-05T08:00:00Z"};
    const unrelated={...later,external_id:"2026/BZP 00000004/01",prior_external_id:"2026/BZP 00000888/01",published_at:"2026-12-09T08:00:00Z",offer_deadline:"2028-01-01T08:00:00Z"};
    expect(regionalDeadlineEvidence([original,amendment,later,unrelated]).get(`bzp:${original.external_id}`)).toMatchObject({due:"2027-01-05T08:00:00.000Z",revision:later.revision_key});
    expect(regionalRevisionMatches(original,unrelated)).toBe(false);
  });
  it("does not assign a reference-only amendment to ambiguous original notices",()=>{
    const another={...original,external_id:"2026/BZP 00000005/01"};
    const refOnly={...amendment,prior_external_id:undefined};
    expect(regionalDeadlineEvidence([original,another,refOnly]).size).toBe(0);
    expect(regionalDeadlineEvidence([original,another,amendment]).size).toBe(1);
  });
  it("does not assume ordering of conflicting equal-time amendments or pre-publication changes",()=>{
    const conflict={...amendment,external_id:"2026/BZP 00000005/01",offer_deadline:"2027-01-09T08:00:00Z"};
    expect(regionalDeadlineEvidence([original,amendment,conflict]).get(`bzp:${original.external_id}`)?.ambiguous).toBe(true);
    expect(regionalDeadlineEvidence([original,{...amendment,published_at:"2026-10-01T08:00:00Z"}]).size).toBe(0);
  });
});
it("rejects an exact prior notice with a contradictory procedure reference",()=>{
 const wrong={...amendment,reference:"another-procedure"};
 expect(regionalRevisionMatches(original,wrong)).toBe(false);
 expect(regionalDeadlineEvidence([original,wrong]).size).toBe(0);
 const fallback={...wrong,reference:"2026/BZP 00000001"};
 expect(regionalRevisionMatches(original,fallback)).toBe(true);
 expect(regionalRevisionMatches({...original,revision_key:amendment.external_id},{...amendment,prior_external_id:amendment.external_id})).toBe(true);
});

it("retains the actual BZP provider snapshot when a historical slice omits the latest amendment",()=>{
 const base={...original,offer_deadline:"2026-12-29T09:00:00Z",historical_offer_deadline:"2026-12-11T09:00:00Z"};
 const first={...amendment,published_at:"2026-12-08T13:08:01Z",previous_offer_deadline:base.historical_offer_deadline,offer_deadline:"2026-12-18T09:00:00Z"};
 const last={...first,external_id:"2026/BZP 00000003/01",revision_key:"2026/BZP 00000003/01",published_at:"2026-12-17T10:16:15Z",previous_offer_deadline:first.offer_deadline,offer_deadline:base.offer_deadline};
 const k="bzp:"+base.external_id;
 expect(regionalDeadlineEvidence([base,first]).get(k)).toMatchObject({due:base.offer_deadline,ambiguous:true});
 expect(regionalDeadlineEvidence([base,first,last]).get(k)).toMatchObject({due:"2026-12-29T09:00:00.000Z",revision:last.revision_key});
 expect(regionalDeadlineEvidence([base,last]).get(k)).toMatchObject({due:"2026-12-29T09:00:00.000Z",revision:last.revision_key});
 expect(regionalDeadlineEvidence([{...base,deadline_basis_published_at:last.published_at},first]).size).toBe(0);
 expect(regionalDeadlineEvidence([base,first,{...last,offer_deadline:undefined,deadline_evidence_invalid:true}]).get(k)?.ambiguous).toBe(true);
});

it("accepts a verified before-value even when a genuine newer amendment shortens the deadline",()=>{
 const shorter={...amendment,previous_offer_deadline:original.offer_deadline,offer_deadline:"2026-12-19T08:00:00Z"};
 expect(regionalDeadlineEvidence([original,shorter]).get("bzp:"+original.external_id)).toMatchObject({due:"2026-12-19T08:00:00.000Z"});
});
