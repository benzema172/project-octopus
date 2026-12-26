import {expect,test} from "vitest";
import {organizationRegistry,organizationCandidates,organizationCandidateKey,appendOrganizationLink,type OrganizationBook} from "../lib/tenders/organization-register";
import {readWatchHistory,nextWatchAction,buildCompetitorAlerts,watchCandidateCases,watchKey,WATCH_EVENT_LIMIT} from "../lib/tenders/competitor-watch";
import type {CompetitorInput} from "../lib/tenders/competitor-profile";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),now="2026-12-26T14:00:00Z",start="2026-12-12T10:00:00Z",pub="2026-12-01T10:00:00Z",open="2026-12-10T10:00:00Z",award="2026-12-15T10:00:00Z",url="https://platformazakupowa.pl/transakcja/123456",org="https://wyszukiwarkaregon.stat.gov.pl/appBIR/index.aspx",nip="1234567877";
function fixture():CompetitorInput{
 return {case:{id:id(1),title:"Budowa sieci",buyer:"Gmina",source_url:url,published_at:pub,source:"bzp",external_id:"2026/BZP 00000001/01",offer_deadline:open,source_revision_published_at:null,work_location:"Wągrowiec",location_review_status:"located",location_review_source:"GUGiK PRNG",latitude:52.808,longitude:17.199,location_accuracy_km:0.1,original_cpv_codes:["45231300-8"]},opening:[{id:id(2),detail:{sourceUrl:url,publishedAt:open,offers:[{bidder:"A Spółka",gross:1100}]}}],awards:[{id:id(3),detail:{sourceUrl:url,publishedAt:award,outcome:"selected",bidder:"A Spółka",gross:1100}}],originals:[]};
}
function register(f:CompetitorInput,partial=false){
 let b:OrganizationBook={schema:1,events:[]};let index=20;
 const candidates=organizationCandidates(f.case,f.opening,f.awards).candidates;
 for(const c of candidates.filter(c=>c.role!=="buyer")){
  const next=appendOrganizationLink(b,{candidateKey:organizationCandidateKey(c),confirmed:true,identity:{name:c.name,nip,regon:null,sourceUrl:org,sourceDay:"2026-12-26",quote:c.name+"; NIP: "+nip}},candidates,id(index++),actor,now,"2026-12-26");
  if(!next)throw Error("fixture binding");b=next;
 }
 return organizationRegistry([{id:f.case.id,title:f.case.title,book:b}],partial);
}
const f=fixture(),reg=register(f),key=reg.groups[0].key,early=register({...f,awards:[]});
const first=nextWatchAction(readWatchHistory([])!,early,{action:"follow",key},[],start)!;
const state=readWatchHistory([{detail:first}])!;
test("follow exact identity before selection; actual fresh source, local worksite, immutable ack",()=>{
 expect(watchKey(key)).toBe(true);expect(watchKey('["legal","123",null]')).toBe(false);expect(watchKey('["conflict","1234567877",null]')).toBe(false);
 expect(first).toMatchObject({revision:1,action:"follow",at:start});
 expect(watchCandidateCases(reg,state)).toMatchObject({ids:[id(1)],total:1});
 const r=buildCompetitorAlerts(reg,state,[f],now);expect(r).toMatchObject({checked:1,total:1,partial:false,reviewCount:0,alerts:[{key,caseId:id(1),eventId:id(3),publishedAt:award,sourceUrl:url,gross:1100,company:"A Spółka",places:[{label:"Wągrowiec",distance:0}]}]});
 const a=r.alerts[0],change={action:"ack",key,caseId:a.caseId,eventId:a.eventId,publishedAt:a.publishedAt};
 expect(nextWatchAction(state,reg,{...change,eventId:id(100)},r.alerts,now)).toBeNull();
 const ack=nextWatchAction(state,reg,change,r.alerts,now)!;const saved=readWatchHistory([{detail:ack},{detail:first}])!;
 expect(saved.acknowledged).toHaveLength(1);expect(buildCompetitorAlerts(reg,saved,[f],now).alerts).toEqual([]);expect(nextWatchAction(saved,reg,change,r.alerts,now)).toBeNull();
 const stop=nextWatchAction(saved,reg,{action:"unfollow",key},[],now)!;
 expect(readWatchHistory([{detail:stop},{detail:ack},{detail:first}])?.watches).toEqual([]);
 expect(readWatchHistory([{detail:first},{detail:first}])).toBeNull();
});
test("no historical flood, opening-only, cancelled/revised award, location or ambiguous sources",()=>{
 const old=nextWatchAction(readWatchHistory([])!,reg,{action:"follow",key},[],now)!;expect(buildCompetitorAlerts(reg,readWatchHistory([{detail:old}])!,[f],now).alerts).toEqual([]);
 expect(buildCompetitorAlerts(early,state,[{...f,awards:[]}],now).alerts).toEqual([]);
 const cancel={id:id(4),detail:{sourceUrl:url,publishedAt:"2026-12-20T10:00:00Z",outcome:"cancelled",note:"unieważniono"}};
 for(const record of [
  {...f,awards:[...f.awards,cancel]},
  {...f,awards:[{...f.awards[0],id:id(5)}]},
  {...f,awards:[...f.awards,{...f.awards[0],id:id(6)}]},
  {...f,case:{...f.case,source_revision_published_at:"2026-12-20T10:00:00Z"}},
  {...f,case:{...f.case,location_review_status:"pending"}},
  {...f,case:{...f.case,longitude:20}},
  {...f,case:{...f.case,latitude:53.3,location_accuracy_km:10}},
 ])expect(buildCompetitorAlerts(reg,state,[record],now).alerts).toEqual([]);
 expect(buildCompetitorAlerts({...reg,partial:true},state,[f],now)).toMatchObject({alerts:[],partial:true});
 expect(buildCompetitorAlerts(reg,state,[],now)).toMatchObject({alerts:[],partial:true,reviewCount:1});
 expect(buildCompetitorAlerts({...reg,groups:[]},state,[f],now).inactive).toEqual([key]);
 expect(nextWatchAction({...state,revision:WATCH_EVENT_LIMIT-1},reg,{action:"follow",key:'["legal","1234567883",null]'},[],now)).toBeNull();
 expect(nextWatchAction({...state,revision:WATCH_EVENT_LIMIT-1},reg,{action:"unfollow",key},[],now)).toMatchObject({revision:WATCH_EVENT_LIMIT});
});
