import {foldPlace} from "./prng-registry";
export const numberedPlotMentions=(scope:string)=>[...scope.matchAll(/\b(?:dział(?:ka|kę|ki|kach|ce)|dz\.)\s*(?:(?:o\s+numerze|nr\.?|numer(?:y)?)\s*)?(?:ewid(?:encyjn\p{L}*|\.)?\s*)?\d{1,6}(?:\/\d{1,6})?/giu)].length;
export type ParcelHint={commune:string;region:string;parcel:string};
export function parcelHint(title:string,text:string):ParcelHint|null{
 // Only a single actual procurement scope description, never buyer data.
 const scopes=[...text.matchAll(/(?:4\.2\.2\.\)?\s*)?Krótki opis przedmiotu zamówienia:?\s*([\s\S]{1,14000}?)(?=4\.2\.[3-9]\.|4\.3\.|SEKCJA V|$)/gi)];
 const communes=[...title.matchAll(/\bgmin(?:a|ie|y)\s+([\p{Lu}][\p{L}-]*(?: [\p{Lu}][\p{L}-]*){0,2})(?=\s*[–—,.;)]|$)/gu)];
 if(scopes.length!==1||communes.length>1)return null;
 const scope=scopes[0][1];
 // Reject additional explicitly numbered plots, lists, and linear works.
 // The exact single parcel reference must be the only numbered plot in scope.
 if(/\b(?:działki|działkach|odcinek|przebieg trasy)\s*(?:nr\.?|numer(?:y)?|ewidencyjn\p{L}*)?\s*\d+/iu.test(scope))return null;
 const references=numberedPlotMentions(scope);
 if(references!==1)return null;
 const old=[...scope.matchAll(/\bInwestycja zlokalizowana jest w [\p{L} -]{2,80}? na działce o numerze ewidencyjnym (\d{1,6}(?:\/\d{1,6})?)\s*\(obręb ewidencyjny:\s*([\p{L} -]{2,80})\)/giu)];
 // Exact alternative used in official BZP scope: 'na terenie dz. nr
 // ewid. 77/10 w m. Jabłkowo, gmina Skoki'. The locality has to be
 // independently confirmed as the EGiB district by ULDK (below).
 const explicit=[...scope.matchAll(/\bna terenie dz\.\s*nr\.?\s*ewid\.\s*(\d{1,6}(?:\/\d{1,6})?)\s+w m\.\s*([\p{Lu}][\p{L}–-]*(?: [\p{Lu}][\p{L}–-]*){0,3})\s*,\s*gmina\s+([\p{Lu}][\p{L}–-]*(?: [\p{Lu}][\p{L}–-]*){0,3})(?=\s*[,.;)]|\s*$)/gu)];
 if(old.length+explicit.length!==1)return null;
 // A second number without its own plot label, e.g. '77/10 i 77/11',
 // is not a single site. Require the exact phrase to delimit the number.
 if(/\b(?:dział(?:ka|kę|ki|kach|ce)|dz\.)[^.;]{0,80}?\d+(?:\/\d+)?\s*(?:,|i|oraz|lub|–|-)\s*\d+(?:\/\d+)?/iu.test(scope))return null;
 if(old.length===1){if(communes.length!==1)return null;return {commune:communes[0][1].trim(),parcel:old[0][1],region:old[0][2].trim()};}
 const [,parcel,region,commune]=explicit[0];
 if(communes.length===1&&normalizedParcelName(communes[0][1])!==normalizedParcelName(commune))return null;
 return {commune:commune.trim(),parcel,region:region.trim()};
}
export const normalizedParcelName=(s:string)=>foldPlace(s).replace(/^(?:gmina|powiat)\s+/u,"").replace(/\s*\((?:miasto|gmina miejska|gmina wiejska)\)\s*$/u,"");
