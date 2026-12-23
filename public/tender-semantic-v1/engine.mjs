// Fixed BERT uncased WordPiece tokenizer and int8 learned static embedding mean-pooling.
// No network, eval, executable model files or persistent storage.
export const DIM=128, VOCAB_SIZE=105879, MAX_QUERY_CHARS=500, MAX_ITEM_CHARS=1500, MAX_ITEMS=100, MAX_TOKENS=512;
const UNKNOWN=100;
const chinese=/[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u{20000}-\u{2a6df}\u{2a700}-\u{2b73f}\u{2b740}-\u{2b81f}\u{2b820}-\u{2ceaf}\u{2f800}-\u{2fa1f}]/u;
const punctuation=/[\p{P}\x21-\x2f\x3a-\x40\x5b-\x60\x7b-\x7e]/u;
export function parseWeights(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==13_552_600)throw Error("Nieprawidłowy rozmiar modelu");
 const view=new DataView(bytes),offset=Number(view.getBigUint64(0,true));
 if(offset!==80)throw Error("Nieprawidłowy nagłówek Safetensors");
 const header=JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,8,offset)));
 const t=header.embeddings;
 if(Object.keys(header).length!==1||t?.dtype!=="I8"||JSON.stringify(t.shape)!=="[105879,128]"||JSON.stringify(t.data_offsets)!=="[0,13552512]")throw Error("Nieprawidłowa struktura modelu");
 return new Int8Array(bytes,8+offset,VOCAB_SIZE*DIM);
}
export function parseTokenizer(bytes){
 if(!(bytes instanceof ArrayBuffer)||bytes.byteLength!==1_715_270)throw Error("Nieprawidłowy rozmiar słownika");
 const tokenizer=JSON.parse(new TextDecoder().decode(bytes));
 const model=tokenizer.model,n=tokenizer.normalizer,p=tokenizer.pre_tokenizer;
 if(model?.type!=="WordPiece"||model.unk_token!=="[UNK]"||model.continuing_subword_prefix!=="##"||model.max_input_chars_per_word!==100||n?.type!=="BertNormalizer"||!n.lowercase||!n.clean_text||!n.handle_chinese_chars||n.strip_accents!==null||p?.type!=="BertPreTokenizer"||Object.keys(model.vocab??{}).length!==VOCAB_SIZE||model.vocab["[UNK]"]!==UNKNOWN)throw Error("Nieprawidłowy tokenizer");
 return new Map(Object.entries(model.vocab).filter(([,v])=>Number.isSafeInteger(v)&&v>=0&&v<VOCAB_SIZE));
}
function normalize(text){
 let output="";
 for(const char of text){
  if(char==="\0"||char==="\ufffd")continue;
  if(/\s/u.test(char)){output+=" ";continue;}
  if(/[\p{Cc}\p{Cf}]/u.test(char))continue;
  output+=chinese.test(char)||punctuation.test(char)?" "+char+" ":char;
 }
 return output.toLowerCase().normalize("NFD").replace(/\p{Mn}/gu,"").trim().split(/\s+/u);
}
export function tokenIds(text,vocab){
 const ids=[];
 for(const word of normalize(text)){
  if(!word)continue;
  const chars=Array.from(word);
  if(chars.length>100){ids.push(UNKNOWN);continue;}
  const pieces=[];let pos=0;
  while(pos<chars.length){
   let end=chars.length,id;
   for(;end>pos;end--){
    id=vocab.get((pos===0?"":"##")+chars.slice(pos,end).join(""));
    if(id!==undefined)break;
   }
   if(id===undefined){pieces.length=0;pieces.push(UNKNOWN);break;}
   pieces.push(id);pos=end;
  }
  for(const id of pieces){if(ids.length>=MAX_TOKENS)return ids;ids.push(id);}
 }
 return ids.slice(0,MAX_TOKENS);
}
export function encode(text,vocab,weights){
 const ids=tokenIds(text,vocab).filter(id=>id!==UNKNOWN&&id!==0);
 const result=new Float64Array(DIM);
 for(const id of ids){const off=id*DIM;for(let i=0;i<DIM;i++)result[i]+=weights[off+i];}
 const norm=Math.hypot(...result);
 if(norm===0)return null;
 for(let i=0;i<DIM;i++)result[i]/=norm; // Mean factor cancels when normalized; global int8 scale also cancels.
 return result;
}
export function similarity(a,b){if(!a||!b)return null;let score=0;for(let i=0;i<DIM;i++)score+=a[i]*b[i];return Math.max(-1,Math.min(1,score));}
export function rank(query,items,vocab,weights){
 if(typeof query!=="string"||query.trim().length<3||query.length>MAX_QUERY_CHARS||!Array.isArray(items)||items.length>MAX_ITEMS)throw Error("Nieprawidłowy zakres analizy");
 const reference=encode(query,vocab,weights);if(!reference)throw Error("Brak rozpoznanych słów zapytania.");
 const used=new Set();
 const result=[];
 for(const item of items){
  if(typeof item?.id!=="string"||item.id.length>200||used.has(item.id)||typeof item.text!=="string"||item.text.length>MAX_ITEM_CHARS)throw Error("Nieprawidłowe dane postępowania");
  used.add(item.id);const score=similarity(reference,encode(item.text,vocab,weights));if(score!==null)result.push({id:item.id,score});
 }
 return result.sort((a,b)=>b.score-a.score);
}
