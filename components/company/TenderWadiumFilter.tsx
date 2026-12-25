"use client";
import {WADIUM_FILTERS,type WadiumFilter} from "@/lib/tenders/saved-filters";
import styles from "./TenderLoop.module.css";

export type NoWadiumEvidence={source:string;notice:string;quote:string;published:string};
export function TenderWadiumProof({evidence}:{evidence?:NoWadiumEvidence|null}){
 if(!evidence)return null;
 const {source,notice,quote,published}=evidence;
 const canonical="https://ezamowienia.gov.pl/mo-client-board/bzp/notice-details/";
 if(!/^\d{4}\/BZP \d{8}\/01$/.test(notice)||!(source===canonical+encodeURIComponent(notice)||/^https:\/\/ezamowienia\.gov\.pl\/mo-client-board\/bzp\/notice-details\/id\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(source))||!/^Zamawiający wymaga (?:wniesienia )?wadium\s*[:.]?\s*Nie[.]?$/iu.test(quote)||quote.length>100||!Number.isFinite(Date.parse(published)))return null;
 return <div className={styles.noticeFormalExcerpts}><div><small>Brak wadium · BZP 6.4 · {notice}</small><p>{quote}</p><small>Ogłoszenie: {new Date(published).toLocaleString("pl-PL",{dateStyle:"medium",timeStyle:"short",timeZone:"Europe/Warsaw"})} · <a className={styles.button} href={source} target="_blank" rel="noopener noreferrer">Dowód w BZP ↗</a> · bez znanej zmiany; sprawdź SWZ.</small></div></div>;
}
export default function TenderWadiumFilter({value,onChange}:{value:WadiumFilter;onChange:(v:WadiumFilter)=>void}){
 return <label className={styles.field}>Wadium
 <select value={value} onChange={e=>onChange(e.target.value as WadiumFilter)} aria-label="Filtr wadium">{Object.entries(WADIUM_FILTERS).map(([v,label])=><option key={v} value={v}>{label}</option>)}</select>
 <small>„Brak wadium — dowód BZP” obejmuje wyłącznie zapisane jednoznaczne pole 6.4 pierwotnego ogłoszenia bez znanej zmiany. Starsze rekordy bez cytatu, wyjaśnienia i sprzeczne kwoty nie kwalifikują się. Zapisane 0 zł nie jest dowodem; sprawdź aktualną SWZ.</small>
 </label>;
}
