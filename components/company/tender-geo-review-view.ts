export const GEO_REVIEW_LABELS={pending:"Do sprawdzenia",located:"Miejsce ustalone",ambiguous:"Niejednoznaczna miejscowość",multi_site:"Wiele miejsc robót",area:"Obszar / odcinek",missing:"Brak adresu w źródle",provider_error:"Błąd źródła / rejestru"} as const;
export type GeoReviewStatus=keyof typeof GEO_REVIEW_LABELS;
export type GeoReviewFields={location_review_status?:GeoReviewStatus|null;location_review_reason?:string|null;location_review_source?:string|null;location_review_checked_at?:string|null;location_review_next_at?:string|null;location_review_attempts?:number|null};
export const geoReviewLabel=(status:unknown):string=>typeof status==="string"&&Object.prototype.hasOwnProperty.call(GEO_REVIEW_LABELS,status)?GEO_REVIEW_LABELS[status as GeoReviewStatus]:GEO_REVIEW_LABELS.pending;
export function geoReviewCounts(records:GeoReviewFields[]){
  const counts=new Map<string,number>();
  for(const record of records){const label=geoReviewLabel(record.location_review_status);counts.set(label,(counts.get(label)??0)+1);}
  return [...counts].sort((a,b)=>b[1]-a[1]);
}
