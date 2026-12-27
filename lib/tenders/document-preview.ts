/** Preview only already stored text; no remote fetching, rewriting, or claim of
 * completeness. Preserve exact character prefix, including whitespace. */
export const DOCUMENT_PREVIEW_LIMIT=700;
export function storedDocumentPreview(value:string|null|undefined){
 if(typeof value!=="string"||!value.trim())return null;
 let end=Math.min(value.length,DOCUMENT_PREVIEW_LIMIT);
 // Do not split a surrogate pair at the display boundary.
 if(end<value.length&&/[\uD800-\uDBFF]/u.test(value[end-1]))end--;
 return {text:value.slice(0,end),truncated:end<value.length,length:value.length};
}
