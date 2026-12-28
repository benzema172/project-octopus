import {parseWeights,parseTokenizer,rank} from "./engine.mjs";
let weights=null,vocab=null;
self.onmessage=({data})=>{
 try{if(data.kind==="prepare"){weights=parseWeights(data.weights);vocab=parseTokenizer(data.tokenizer);postMessage({kind:"ready"});}
 else if(data.kind==="rank"&&weights&&vocab){postMessage({kind:"result",rows:rank(data.query,data.items,vocab,weights)});}
 else throw Error("Model nie został przygotowany.");
 }catch{postMessage({kind:"error"});}
};
