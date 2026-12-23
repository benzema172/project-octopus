import {expect,test} from "vitest";
import {extractParcelEvidence,parseUldkParcel,singleParcelCandidate,uldkParcelUrl,type ParcelCandidate} from "../lib/tenders/worksite-parcel";
const actual="1\n301705_2.0009.307|wielkopolskie|powiat ostrowski|Przygodzice|Przygodzice|307|SRID=4326;POLYGON((17.8156091433846 51.589755861997,17.8169703766392 51.5894815016323,17.8175507253707 51.5893663326657,17.817650150049 51.5893368619971,17.8178150668479 51.5893289584174,17.8175810261656 51.5899394538322,17.817226747041 51.5907793926049,17.8167792170349 51.5917630102445,17.8164487920806 51.5925309695766,17.8156091433846 51.589755861997))|powiat ostrowski (wfs)\r\n\n";
const qualified:ParcelCandidate={kind:"qualified",region:"Przygodzice",parcel:"307",admin:{commune:"Przygodzice",county:"ostrowski",province:"wielkopolskie"},source:"opis przedmiotu zamówienia"};
const full:ParcelCandidate={kind:"id",id:"301705_2.0009.307",parcel:"307",source:"opis przedmiotu zamówienia"};
test("explicit actual scope only; no guessed district completion or buyer contact",()=>{
 const id=extractParcelEvidence({scope:"Budowa PSZOK na działce o identyfikatorze 301705_2.0009.307."});
 expect(id).toEqual({candidates:[full],complete:true});
 expect(extractParcelEvidence({scope:"Budowa PSZOK na działce nr 307, obręb Przygodzice, gmina Przygodzice, powiat ostrowski, województwo wielkopolskie."})).toEqual({candidates:[qualified],complete:true});
 expect(extractParcelEvidence({scope:"Budowa PSZOK na działce nr 307, obręb Przygodzice."}).candidates).toHaveLength(0);
 expect(extractParcelEvidence({scope:"Siedziba zamawiającego znajduje się na działce o identyfikatorze 301705_2.0009.307."}).candidates).toHaveLength(0);
 expect(extractParcelEvidence({scope:"Budowa PSZOK w obrębie 301705_2.0009."}).candidates).toHaveLength(0);
 expect(extractParcelEvidence({scope:"Budowa PSZOK na działkach nr 307 i 308, obręb Przygodzice, gmina Przygodzice, powiat ostrowski."}).complete).toBe(false);
 const many=extractParcelEvidence({scope:"Budowa na działkach ewidencyjnych 301705_2.0009.307 i 301705_2.0009.308."});expect(many.candidates).toHaveLength(2);expect(singleParcelCandidate(many)).toBeNull();
 expect(singleParcelCandidate(extractParcelEvidence({scope:"Budowa na działce o identyfikatorze 301705_2.0009.307 oraz 308."}))).toBeNull();
 expect(uldkParcelUrl(full)?.searchParams.get("id")).toBe(full.id);
 expect(uldkParcelUrl(qualified)?.searchParams.get("id")).toBe("Przygodzice 307");
});
test("real Przygodzice national register parcel: interior point and conservative whole envelope",()=>{
 for(const q of [full,qualified]){
  const r=parseUldkParcel(200,actual,q);
  expect(r.status).toBe("located");
  if(r.status!=="located")throw new Error(r.reason);
  expect(r.id).toBe(full.id);expect(r.latitude).toBeGreaterThan(51.5893);expect(r.latitude).toBeLessThan(51.5926);
  expect(r.longitude).toBeGreaterThan(17.8156);expect(r.longitude).toBeLessThan(17.8179);
  expect(r.location_accuracy_km).toBeGreaterThan(0.25);expect(r.location_accuracy_km).toBeLessThan(1);
 }
});
test("complete unique ID, administrative match, no duplicate sheets or fake points on failures",()=>{
 const row=actual.trim().split("\n")[1];
 expect(parseUldkParcel(503,actual,qualified).status).toBe("provider_error");
 expect(parseUldkParcel(200,"23\n"+row,qualified).status).toBe("provider_error");
 expect(parseUldkParcel(200,"2\n"+row+"\n"+row,qualified).status).toBe("ambiguous");
 expect(parseUldkParcel(200,"0\n",qualified).status).toBe("missing");
 expect(parseUldkParcel(200,actual,{...full,id:"301705_2.0009.308",parcel:"308"}).status).toBe("missing");
 expect(parseUldkParcel(200,actual,{...qualified,admin:{commune:"Przygodzice",county:"pilski"}}).status).toBe("missing");
 expect(parseUldkParcel(200,actual.replace("powiat ostrowski","powiat pilski"),qualified).status).toBe("ambiguous");
 expect(parseUldkParcel(200,actual.replace("SRID=4326","SRID=2180"),qualified).status).toBe("area");
 expect(parseUldkParcel(200,actual.replace(/POLYGON\(\([^|]+\)\)/,"POLYGON((17 51,18 52,17 52,18 51,17 51))"),qualified).status).toBe("area");
});

test("actual Golęcin multiple map sheets do not select a point",()=>{const actualSheets="2\n306401_1.0020.AR_11.2/2|wielkopolskie|powiat Poznań|Poznań (miasto)|Golęcin|2/2|SRID=4326;POLYGON((16.8907402636967 52.4410019552678,16.8906710053426 52.4408374578249,16.8895275413 52.4408827199567,16.8897768106093 52.4414101282905,16.8895691167026 52.4420251913909,16.8895719189373 52.4420775267534,16.8894454860304 52.4423911824582,16.8894040441259 52.4426354414299,16.8895186032195 52.4426126995266,16.889843193738 52.4418234717071,16.8901713475462 52.4414070008617,16.8901951985586 52.4413767560211,16.8907402636967 52.4410019552678))|powiat Poznań (wfs)\n306401_1.0020.AR_38.2/2|wielkopolskie|powiat Poznań|Poznań (miasto)|Golęcin|2/2|SRID=4326;POLYGON((16.9044459985322 52.4263272470896,16.9043691424728 52.4262545425182,16.9016727407923 52.4273528248785,16.9017462174282 52.4274312520165,16.9032145771746 52.4268221150886,16.9044459985322 52.4263272470896))|powiat Poznań (wfs)";const q:ParcelCandidate={kind:'qualified',region:'Golęcin',parcel:'2/2',admin:{commune:'Poznań',county:'Poznań',province:'wielkopolskie'},source:'opis przedmiotu zamówienia'};expect(parseUldkParcel(200,actualSheets,q).status).toBe('ambiguous');});
