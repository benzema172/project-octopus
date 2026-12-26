import {describe,it,expect} from "vitest";
import {organizationNip,organizationRegon,organizationCandidates,organizationCandidateKey,appendOrganizationLink,readOrganizationBook,revokeOrganizationLink,activeOrganizationLinks,organizationRegistry,type OrganizationBook} from "../lib/tenders/organization-register";
const id=(n:number)=>"10000000-0000-4000-8000-"+String(n).padStart(12,"0"),actor=id(99),at="2026-12-26T14:00:00Z",today="2026-12-26";
const nip=(prefix:string)=>prefix+String([6,5,7,2,3,4,5,6,7].reduce((a,w,i)=>a+w*Number(prefix[i]),0)%11);
const reg=(prefix:string)=>prefix+String(([8,13].includes(prefix.length)&&prefix.length===8?[8,9,2,3,4,5,6,7]:[2,4,8,5,0,9,7,3,6,1,2,4,8]).reduce((a,w,i)=>a+w*Number(prefix[i]),0)%11%10);
const N=nip("123456787"),N2=nip("123456788"),R=reg("12345678"),R2=reg("12345679"),L=reg(R+"0001");
const url="https://platformazakupowa.pl/transakcja/123456",regUrl="https://wyszukiwarkaregon.stat.gov.pl/appBIR/index.aspx";
const c={id:id(1),title:"Test",buyer:"Gmina Testowa",source_url:url,published_at:at};
const o={id:id(2),created_at:at,detail:{sourceUrl:url,publishedAt:at,offers:[{bidder:"Firma Testowa",gross:1000}]}},a={id:id(3),created_at:at,detail:{sourceUrl:url,publishedAt:at,outcome:"selected",bidder:"Firma Testowa",gross:1000}};
const candidates=organizationCandidates(c,[o],[a]).candidates;
const buyer=candidates[0],opening=candidates[1],award=candidates[2];
const empty:OrganizationBook={schema:1,events:[]};
function review(candidate=buyer,n:string|null=N,r:string|null=R,name=candidate.name){return {candidateKey:organizationCandidateKey(candidate),confirmed:true,identity:{name,nip:n,regon:r,sourceUrl:regUrl,sourceDay:today,quote:candidate.name+(name!==candidate.name?" / "+name:"")+(n?"; NIP: "+n:"")+(r?"; REGON: "+r:"")}};}
function bind(candidate=buyer,n:string|null=N,r:string|null=R,ix=10){const b=appendOrganizationLink(empty,review(candidate,n,r),candidates,id(ix),actor,at,today);if(!b)throw Error("fixture binding");return b;}
describe("organization registry",()=>{
 it("validates normalized identifiers and separate local unit, rejects bad checksum/invalid chars",()=>{
  expect(organizationNip(N)).toBe(N);expect(organizationNip(N.slice(0,3)+"-"+N.slice(3))).toBe(N);expect(organizationNip(N.slice(0,-1)+"0")).toBeNull();expect(organizationNip("PL"+N)).toBeNull();
  expect(organizationRegon(R)).toBe(R);expect(organizationRegon(L)).toBe(L);expect(organizationRegon("000000000")).toBeNull();expect(organizationRegon(R.slice(0,-1)+"9")).toBeNull();
 });
 it("keeps latest exact event identities, duplicate names and same-time conflicts unresolved",()=>{
  expect(candidates.map(x=>x.role)).toEqual(["buyer","opening","award"]);
  const dup={...o,detail:{...o.detail,offers:[{bidder:"Firma Testowa",gross:1000},{bidder:"firma testowa",gross:2000}]}};
  expect(organizationCandidates(c,[dup],[a,{...a,id:id(4)}]).candidates.map(x=>x.role)).toEqual(["buyer"]);
  expect(organizationCandidates(c,[o],Array(51).fill(a)).candidates.map(x=>x.role)).toEqual(["buyer","opening"]);
  expect(organizationCandidates({...c,buyer:null,source_url:null},[],[]).candidates).toEqual([]);
 });
 it("requires official same-record proof including exact observed name and every identifier, then append/revoke/rebind",()=>{
  const b=bind();expect(activeOrganizationLinks(b)).toHaveLength(1);
  const x=review();
  for(const bad of [{...x,confirmed:false},{...x,identity:{...x.identity,quote:"Inna gmina; NIP: "+N+"; REGON: "+R}},{...x,identity:{...x.identity,quote:x.identity.quote+"; NIP: "+N2}},{...x,identity:{...x.identity,sourceUrl:"https://random.example/test"}},{...x,identity:{...x.identity,sourceDay:"2027-01-01"}},{...x,identity:{...x.identity,quote:x.identity.quote+" PESEL: 123"}}])expect(appendOrganizationLink(empty,bad,candidates,id(11),actor,at,today)).toBeNull();
  expect(appendOrganizationLink(b,x,candidates,id(11),actor,at,today)).toBeNull();
  const rev=revokeOrganizationLink(b,id(10),"Błąd odczytu",id(11),actor,at)!;expect(activeOrganizationLinks(rev)).toEqual([]);
  expect(appendOrganizationLink(rev,x,candidates,id(12),actor,at,today)?.events).toHaveLength(3);
  expect(readOrganizationBook({organization_book:{schema:1,events:[...b.events,...b.events]}})).toBeNull();
 });
 it("groups exact proven linked IDs, never same name, keeps local units separate and conflicts explicit",()=>{
  const books=[bind(buyer,N,R,10),bind(opening,N,null,11),bind(award,null,R,12),bind(buyer,N2,R2,13),bind(buyer,N,L,14)];
  const rows=books.map((book,i)=>({id:id(i+20),title:"Sprawa "+i,book}));
  const r=organizationRegistry(rows,false);expect(r.groups).toHaveLength(3);
  expect(r.groups.find(g=>g.nip===N&&g.regon===R)?.members).toHaveLength(3);
  expect(r.groups.find(g=>g.regon===L)?.members).toHaveLength(1);
  const conflict=organizationRegistry([...rows,{id:id(30),title:"Konflikt",book:bind(buyer,N,R2,15)}],false);
  expect(conflict.groups.filter(g=>g.conflict).reduce((s,g)=>s+g.members.length,0)).toBe(5);
  expect(conflict.groups.find(g=>g.regon===L)?.conflict).toBe(false);
  expect(organizationRegistry(rows,true).partial).toBe(true);
 });
});
