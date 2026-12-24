/** Bounded official BZP HTML only. Retain structural headings for the value
 * parser, but never interpret comments or non-visible document blocks as facts.
 * A truncated or oversized body cannot establish a structured source field. */
export function visibleBzpHtml(value:unknown):string {
 if(typeof value!=="string"||value.length>512*1024)return "";
 return value.replace(/<!--[\s\S]*?(?:-->|$)|<(script|style|template|noscript)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi," ");
}
