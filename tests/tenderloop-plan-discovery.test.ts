import {expect,test,vi} from "vitest";
import {readFileSync} from "node:fs";
import {localPlanIndexSources} from "../lib/tenders/local-bip-plan-index";
import {discoverOfficialPlans,planSources,selectDiscoveredPlans} from "../lib/tenders/plan-discovery";
const source=planSources();
const fixture=(id:string)=>readFileSync(new URL("./fixtures/bip-plans-"+id+".html",import.meta.url),"utf8");
const html=(s:string)=>new Response(s,{headers:{"Content-Type":"text/html; charset=utf-8"}});
const mock=()=>vi.fn(async (url:string|URL|Request)=>{
 const key=source.find(s=>s.url===url)?.id;
 return key&&["gmina-wagrowiec","powiat-wagrowiecki","golancz"].includes(key)?html(fixture(key)):html("<html></html>");
});
test("official live-captured BIP attachment links yield newest observed references without guessing",async()=>{
 const fetcher=mock();const r=await discoverOfficialPlans(fetcher as typeof fetch);
 expect(r.candidates.find(x=>x.family==="2026/BZP 00025184")).toMatchObject({version:11,ref:"2026/BZP 00025184/11/P",publisher:"Gmina Wągrowiec",evidence:source[0].url});
 expect(r.candidates.find(x=>x.family==="2026/BZP 00040099")?.version).toBe(5);
 expect(r.candidates.find(x=>x.family==="2025/BZP 00631672")?.version).toBe(3);
 expect(fetcher).toHaveBeenCalledTimes(7+localPlanIndexSources().length);
 expect(fetcher.mock.calls.every(([u])=>String(u).startsWith("https://bip.")||String(u).startsWith("https://www.bip.")||String(u).startsWith("https://damaslawek.nowoczesnagmina.pl/")||localPlanIndexSources().some(s=>s.url===u))).toBe(true);
});
test("source index follows only matching article on same pinned host, never arbitrary PDF or redirects",async()=>{
 const next="https://bip.gminawagrowiec.pl/wiadomosci/10218/wiadomosc/123456/plan_postepowan_2027_roku";
 const fetcher=vi.fn(async (url:string|URL|Request)=>{
  if(url===source[0].url)return html(fixture(source[0].id));
  if(url===next)return html('<a href="https://bip-v1-files.idcom-jst.pl/sites/47096/wiadomosci/123456/files/2026_bzp_12345678_01_p.pdf">Plan</a>');
  return html('<a href="'+next+'">Plan</a><a href="https://evil.example/wiadomosci/10218/wiadomosc/1234/plan_postepowan_2027_roku">Bad</a><script><a href="'+next+'">fake</a></script>');
 });
 const r=await discoverOfficialPlans(fetcher as typeof fetch,"gmina-wagrowiec");
 expect(r.candidates.some(x=>x.ref==="2026/BZP 12345678/01/P"&&x.evidence===next)).toBe(true);
 expect(fetcher).toHaveBeenCalledTimes(3);
 expect(fetcher.mock.calls.every(([u])=>!String(u).includes("evil.example"))).toBe(true);
});
test("unavailable source not a negative claim; rejects arbitrary attachment host, other tenant, script, wrong MIME",async()=>{
 const bad='<a href="https://evil.example/sites/47096/wiadomosci/123456/files/2026_bzp_12345678_01_p.pdf">x</a><a href="https://bip-v1-files.idcom-jst.pl/sites/111/wiadomosci/123456/files/2026_bzp_12345678_01_p.pdf">x</a><!-- <a href="https://bip-v1-files.idcom-jst.pl/sites/47096/wiadomosci/123456/files/2026_bzp_12345678_01_p.pdf">fake</a> -->';
 const a=await discoverOfficialPlans(vi.fn().mockImplementation(()=>html(bad)),"gmina-wagrowiec");
 expect(a.candidates).toHaveLength(0);expect(a.results[0].status).toBe("none");
 const b=await discoverOfficialPlans(vi.fn().mockImplementation(()=>new Response("blocked",{status:403})),"powiat-wagrowiecki");
 expect(b.results[0].status).toBe("unavailable");expect(b.candidates).toHaveLength(0);
});

test("bounded discovery keeps smaller authorities and reports deferred families",()=>{const base={publisher:"Gmina",evidence:"https://bip.example.org/",attachment:"https://ezamowienia.gov.pl/"};const rows=Array.from({length:73},(_,i)=>{const family=`2026/BZP ${String(10000000+i)}`;return {...base,sourceId:i<3?"small":"large",family,ref:family+"/01/P",version:1};});const result=selectDiscoveredPlans(rows,new Date("2026-12-27T19:00Z"));expect(result.candidates).toHaveLength(60);expect(result.candidates.filter(c=>c.sourceId==="small")).toHaveLength(3);expect(result.deferredCandidates).toBe(13);});
