/** Suggestions are independent searches, never OR/AND expansions of the full query. */
export const TRADE_CONCEPTS = {
 water:"wodociag",sewer:"kanalizacja sanitarna",hvac:"wentylacja",electric:"instalacje elektryczne",
 earth:"roboty ziemne",heat:"instalacje grzewcze",fiber:"swiatlowod",road:"roboty drogowe",
} as const;
export type TradeId=keyof typeof TRADE_CONCEPTS;
export const TRADE_IDS=Object.keys(TRADE_CONCEPTS) as TradeId[];
const tests:Record<TradeId,RegExp>={
 water:/\b(?:wodociag\w*|siec\w* wodn\w*|przylacz\w* wod\w*)\b/,
 sewer:/\b(?:kanalizacj\w* sanitarn\w*|siec\w* kanalizac\w*|kolektor\w* sanitarn\w*|sciek\w*)\b/,
 hvac:/\b(?:wentylacj\w*|hvac|klimatyzacj\w*|rekuperacj\w*)\b/,
 electric:/\b(?:elektryk\w*|elektryczn\w*|elektroenerget\w*|rozdzielni\w*)\b/,
 earth:/\b(?:robot\w* ziemn\w*|wykop\w*|iglofiltr\w*)\b/,
 heat:/\b(?:ogrzew\w*|cieplown\w*|grzewcz\w*|wezel\w* ciepl\w*|pomp\w* ciepl\w*)\b/,
 fiber:/\b(?:swiatlowod\w*|telekomunik\w*|kanalizacj\w* kablow\w*)\b/,
 road:/\b(?:robot\w* drogow\w*|bruk\w*|jezdn\w*|kostk\w* brukow\w*)\b/,
};
const norm=(s:string)=>s.toLowerCase().normalize("NFD").replace(/\p{M}/gu,"").replace(/ł/g,"l");
const neg=/\b(?:bez|nie|wyklucz\w*|oprocz|z wyjatkiem|pomijaj\w*)\b/;
export function localIntent(query:string){
 const q=norm(query).trim(),uncertain=neg.test(q);
 const concepts=uncertain?[]:TRADE_IDS.filter(id=>tests[id].test(q));
 return {concepts,uncertain};
}
export function parseProviderConcepts(raw:unknown):TradeId[]|null{
 if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==1||!("concepts" in raw)||!Array.isArray(raw.concepts)||raw.concepts.length>TRADE_IDS.length||raw.concepts.some(id=>typeof id!=="string"||!TRADE_IDS.includes(id as TradeId)))return null;
 return [...new Set(raw.concepts)] as TradeId[];
}
