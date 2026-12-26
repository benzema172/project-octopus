import {expect,test} from "vitest";
import {competitorProfile,competitorCaseIds,type CompetitorInput} from "../lib/tenders/competitor-profile";
import {organizationRegistry,organizationCandidates,organizationCandidateKey,appendOrganizationLink,type OrganizationBook} from "../lib/tenders/organization-register";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),now="2026-12-26T14:00:00Z",pub="2026-12-01T10:00:00Z",open="2026-12-10T10:00:00Z",award="2026-12-15T10:00:00Z",url="https://platformazakupowa.pl/transakcja/123456",org="https://wyszukiwarkaregon.stat.gov.pl/appBIR/index.aspx";
const n1="1234567877",n2="1234567883";
function fixture():CompetitorInput{
 return {case:{id:id(1),title:"Budowa sieci",buyer:"Gmina",source_url:url,published_at:pub,source:"bzp",external_id:"2026/BZP 00000001/01",offer_deadline:open,source_revision_published_at:null,work_location:"Wągrowiec",location_review_status:"located",location_review_source:"GUGiK PRNG",latitude:52.808,longitude:17.199,location_accuracy_km:0.1,original_cpv_codes:["45231300-8"]},opening:[{id:id(2),detail:{sourceUrl:url,publishedAt:open,offers:[{bidder:"A Spółka",gross:1100},{bidder:"B Spółka",gross:1000}]}}],awards:[{id:id(3),detail:{sourceUrl:url,publishedAt:award,outcome:"selected",bidder:"B Spółka",gross:1000}}],originals:[{id:id(4),detail:{source_url:url,notice_external_id:"2026/BZP 00000001/01",notice_published_at:pub,original_formal_evidence:{lots:"no"}}}]};
}
function register(f:CompetitorInput,partial=false,skipWinnerOpening=false){
 let b:OrganizationBook={schema:1,events:[]};let index=20;
 const candidates=organizationCandidates(f.case,f.opening,f.awards).candidates;
 for(const c of candidates.filter(c=>c.role!=="buyer"&&!(skipWinnerOpening&&c.role==="opening"&&c.name==="B Spółka"))){
  const n=c.name==="A Spółka"?n1:n2;
  const next=appendOrganizationLink(b,{candidateKey:organizationCandidateKey(c),confirmed:true,identity:{name:c.name,nip:n,regon:null,sourceUrl:org,sourceDay:"2026-12-26",quote:c.name+"; NIP: "+n}},candidates,id(index++),actor,now,"2026-12-26");
  if(!next)throw Error("fixture identity "+n);b=next;
 }
 return organizationRegistry([{id:f.case.id,title:f.case.title,book:b}],partial);
}
test("exact identity, latest award, real local prices, scope and distinct winner",()=>{
 const f=fixture(),reg=register(f),a=reg.groups.find(g=>g.nip===n1)!,b=reg.groups.find(g=>g.nip===n2)!;
 expect(competitorCaseIds(a)).toEqual([id(1)]);
 const p=competitorProfile(reg,a.key,[f],now)!;expect(p).toMatchObject({wins:0,losses:1,localCount:1,linkedCases:1,checked:1,partial:false});expect(p.rows[0]).toMatchObject({outcome:"loss",opening:{gross:1100,eventId:id(2)},award:{gross:1000,own:false,eventId:id(3)},geo:{range:"inside"},wholeCase:true});
 expect(competitorProfile(reg,b.key,[f],now)).toMatchObject({wins:1,losses:0,rows:[{outcome:"win",award:{own:true,gross:1000}}]});
});
test("no loss if original missing, changed, different amount, winner opening absent or partial registry",()=>{
 const f=fixture(),reg=register(f),key=reg.groups.find(g=>g.nip===n1)!.key;
 for(const x of [{...f,originals:[]},{...f,case:{...f.case,source_revision_published_at:award}},{...f,awards:[{...f.awards[0],detail:{...(f.awards[0].detail as object),gross:900}}]}]){
  expect(competitorProfile(reg,key,[x],now)?.losses).toBe(0);
 }
 const noOpening=register(f,false,true);expect(competitorProfile(noOpening,key,[f],now)?.rows[0].outcome).toBe("scope_unknown");
 expect(competitorProfile({...reg,partial:true},key,[f],now)).toMatchObject({losses:0,partial:true});
});
test("correction changes exact identity event, ambiguous same-time, cancellation and pending local status",()=>{
 const f=fixture(),reg=register(f),a=reg.groups.find(g=>g.nip===n1)!,b=reg.groups.find(g=>g.nip===n2)!;
 const newer={id:id(55),detail:{sourceUrl:url,publishedAt:"2026-12-20T10:00:00Z",outcome:"cancelled"}};
 expect(competitorProfile(reg,a.key,[{...f,awards:[...f.awards,newer]}],now)).toMatchObject({losses:0,cancelled:1,rows:[{cancellation:{eventId:newer.id}}]});
 expect(competitorProfile(reg,b.key,[{...f,awards:[...f.awards,{...f.awards[0],id:id(56)}]}],now)?.wins).toBe(0);
 expect(competitorProfile(reg,a.key,[{...f,opening:[{...f.opening[0],id:id(57)}]}],now)?.rows[0].outcome).toBe("historical");
 expect(competitorProfile(reg,a.key,[{...f,case:{...f.case,longitude:20}}],now)).toMatchObject({losses:0,localCount:0,rows:[{geo:{range:"outside"}}]});
 expect(competitorProfile(reg,a.key,[{...f,case:{...f.case,location_review_status:"pending"}}],now)).toMatchObject({losses:0,localCount:0});
 expect(competitorProfile(reg,a.key,[],now)?.partial).toBe(true);
});
