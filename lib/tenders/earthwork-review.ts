import type { EstimateRow } from "./estimates";

export type EarthworkReview = { key: string; label: string; guidance: string; covered: boolean };
const excavation = /wykop|roboty ziemne|korytowan|odspajani|niwelacj|wybieran.{0,12}gruntu/u;
const transport = /wywoz|transport|wywiez|zalad|przewoz/u;
const disposal = /utylizac|skladow|zagospodarowan|odbior urobk|oplata bramow/u;
const drainage = /odwodni|iglofiltr|pompowan|pomp[ay]|odprowadzen.{0,12}wod/u;
const retain = /szalun|umocnien.{0,12}wykop|zabezpieczen.{0,12}wykop|obudow.{0,12}wykop/u;
const reuse = /bilans.{0,12}mas|wykorzysta.{0,12}urobk|ponown.{0,12}uzy|decyzj.{0,12}urobk/u;
const bedding = /podsypk|obsypk|zasypk|zageszcz/u;
const surface = /odtworzen.{0,24}(nawierz|jezdn|chodnik|teren)|uporzadkowan.{0,12}terenu/u;

const polish = (value:string)=>value.toLocaleLowerCase("pl-PL").normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");

/** A matching entry is a review clue, not proof the price or scope is adequate. */
export function reviewEarthworks(rows: readonly EstimateRow[]): EarthworkReview[] {
  const full=rows.filter(row=>!row.historical_deduction&&row.applies_to.includes("full")).map(row=>({row, text:polish([row.label,row.note].filter(Boolean).join(" "))}));
  if(!full.some(({text})=>excavation.test(text)))return [];
  const earth=full.filter(({text})=>excavation.test(text));
  const explicit=(pattern:RegExp)=>full.some(({text})=>pattern.test(text));
  return [
    {key:"transport",label:"Załadunek i transport urobku",covered:explicit(transport)||earth.some(({row})=>row.transport>0),
      guidance:"Sprawdź, co już obejmuje cena wykopu, a jeśli transport jest osobny: ilość, odległość i liczbę kursów."},
    {key:"disposal",label:"Urobek: wykorzystanie lub odbiór",covered:explicit(disposal)||explicit(reuse)||earth.some(({row})=>row.disposal>0),
      guidance:"Ustal bilans mas. Nie doliczaj utylizacji całego wykopu, jeśli część urobku może zostać legalnie wykorzystana."},
    {key:"drainage",label:"Odwodnienie tymczasowe",covered:explicit(drainage),
      guidance:"Sprawdź wodę gruntową, wymogi projektu i odbiornik. Koszt może obejmować montaż, pompowanie, energię i demontaż; nie wprowadzaj stawek w ciemno."},
    {key:"shoring",label:"Zabezpieczenie ścian wykopu",covered:explicit(retain),
      guidance:"Zweryfikuj wymagania projektu. Jeśli zabezpieczenia są potrzebne, sprawdź czy ujęto ich montaż, najem i demontaż."},
    {key:"backfill",label:"Podsypka, obsypka, zasypka i zagęszczenie",covered:explicit(bedding),
      guidance:"Rozdziel materiały dowożone i grunt z odzysku. Porównaj ilości z przekrojami i sprawdź, czy potrzebne są badania zagęszczenia."},
    {key:"restoration",label:"Odtworzenie nawierzchni lub terenu",covered:explicit(surface),
      guidance:"Sprawdź granice odtworzeń i warstwy. Jeśli pozycja jest w innej branży, nie licz jej drugi raz."},
  ];
}
