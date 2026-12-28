import {expect,it} from "vitest";
import {readPublicTariff,parseTariffBatch,tariffCatalog,tariffKey,tariffCivilDate,type PublicTariff} from "../lib/tenders/public-tariff-catalog";
const now=new Date("2026-12-28T10:00:00Z");
const base:PublicTariff={provider:"MSOK",facility:"Toniszewo",code:"17 05 04",description:"Gleba i ziemia, w tym kamienie, inne niż wymienione w 17 05 03",unit:"t",netPln:48,effectiveDate:"2025-02-01",checkedDate:"2026-12-28",sourceUrl:"https://www.msok.pl/photos/4_1737367777_cennik%202025.pdf",sourceSha256:"3261336fe5e0390d77a9347bead21285e57a711d46d9b2a33b006d3686e503cf",page:1,condition:"Publiczna taryfa netto, nie potwierdzenie przyjęcia ilości odpadów."};
const mid={...base,netPln:50,effectiveDate:"2026-06-01",sourceUrl:"https://www.msok.pl/photos/4_1780291417_doc09672720260601053555.pdf",sourceSha256:"b77887024a30de2004295686a7fcafe76186ec19b7531ef5bffbdb905b98fcf0"};
const future={...mid,effectiveDate:"2027-01-01",sourceUrl:"https://www.msok.pl/photos/4_1797944620_Cennik%202027.pdf",sourceSha256:"bca88b3b5ea39ea98ae7e1d9bfea5a04b2d5b3bb4302b67fbbb654e27530e657"};
it("keeps all three verified effective tariffs, even same price in a new year",()=>{
 const a=parseTariffBatch([base,mid,future],now)!;expect(a).toHaveLength(3);expect(new Set(a.map(tariffKey)).size).toBe(3);
 expect(tariffCatalog(a,"2026-12-28")[0]).toMatchObject({current:{netPln:50,effectiveDate:"2026-06-01"},future:[{effectiveDate:"2027-01-01",netPln:50}],conflict:false});
 expect(tariffCatalog(a,"2027-01-01")[0].current?.effectiveDate).toBe("2027-01-01");
});
it("withholds conflict, validates exact date, HTTPS, source hash, no duplicate",()=>{
 const conflict={...mid,netPln:55,sourceSha256:"a".repeat(64)};
 expect(tariffCatalog([mid,conflict],"2026-12-28")[0]).toMatchObject({current:null,conflict:true});
 for(const r of [{...base,netPln:-1},{...base,effectiveDate:"2026-02-31"},{...base,sourceUrl:"https://127.0.0.1/x"},{...base,sourceSha256:"?"},{...base,checkedDate:"2027-01-01"}])expect(readPublicTariff(r,now)).toBeNull();
 expect(parseTariffBatch([base,base],now)).toBeNull();
});

it("activates a public tariff at Warsaw midnight, not UTC midnight",()=>{
 const instant=new Date("2026-12-31T23:00:00Z");expect(tariffCivilDate(instant)).toBe("2027-01-01");
 expect(readPublicTariff({...future,checkedDate:"2027-01-01"},instant)).not.toBeNull();
 expect(tariffCatalog([mid,future],tariffCivilDate(instant))[0].current?.effectiveDate).toBe("2027-01-01");
});
