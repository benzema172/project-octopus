import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
import {parseWeights,parseTokenizer,rank} from "../public/tender-semantic-v1/engine.mjs";
const get=async name=>{const b=await readFile(new URL("../public/tender-semantic-v1/"+name,import.meta.url));return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength);};
const weights=parseWeights(await get("model.safetensors")),vocab=parseTokenizer(await get("tokenizer.json"));
const items=[
 {id:"sewer",text:"Rozbudowa sieci kanalizacji sanitarnej i wodociągowej z przepompownią ścieków"},
 {id:"road",text:"Przebudowa nawierzchni drogi gminnej i chodnika"},
 {id:"hotel",text:"Usługi noclegowe i wyżywienie uczestników konferencji"},
 {id:"heat",text:"Modernizacja kotłowni i instalacji centralnego ogrzewania"},
 {id:"elec",text:"Wymiana rozdzielni elektrycznej oraz oświetlenia"}
];
const fixtures=[
 ["prace wodno-kanalizacyjne i oczyszczanie ścieków","sewer"],
 ["montaż szaf energetycznych oraz opraw lamp","elec"],
 ["naprawa jezdni i ciągów pieszych","road"],
 ["Remont systemu grzewczego budynku","heat"],
 ["construction of water and wastewater infrastructure","sewer"]
];
for(const [query,expected] of fixtures){const results=rank(query,items,vocab,weights);assert.equal(results[0].id,expected);console.log(query,"→",expected,results[0].score.toFixed(3));}
console.log("PASS: real quantized multilingual model, 5 Polish/English rank fixtures.");
