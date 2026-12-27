"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import type {Discussion,DiscussionCursor,Visibility} from "../../lib/tenders/discussions";
import {validAssignee} from "../../lib/tenders/preparation-tasks";
import styles from "./TenderDiscussions.module.css";
import {groupMentions} from "./tender-notification-groups";
type Item=Discussion&{tenderTitle?:string};
type Member={id:string;role:string;self:boolean};
type Result={items:Item[];next:DiscussionCursor|null};
const endpoint="/api/company/tenders/discussions";
function useDiscussionPage(workspaceId:string,tenderId:string|null,view:Visibility|"mentions"){
 const [page,setPage]=useState<Result|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const ctrl=useRef<AbortController|null>(null);
 const read=useCallback(async (cursor?:DiscussionCursor)=>{
  ctrl.current?.abort();const abort=new AbortController();ctrl.current=abort;setBusy(true);setError("");if(!cursor)setPage(null);
  try{const p=new URLSearchParams({workspaceId,view});if(tenderId)p.set("tenderId",tenderId);if(cursor){p.set("at",cursor.at);p.set("id",cursor.id);}
   const r=await fetch(endpoint+"?"+p,{cache:"no-store",signal:abort.signal}),data=await r.json();if(!r.ok||!Array.isArray(data.items))throw Error();
   if(!abort.signal.aborted)setPage(old=>cursor&&old?{items:[...old.items,...data.items.filter((x:Item)=>!old.items.some(y=>y.id===x.id))],next:data.next}:data);
  }catch{if(!abort.signal.aborted){setPage(null);setError("Nie udało się potwierdzić uzgodnień. Odśwież.");}}finally{if(!abort.signal.aborted)setBusy(false);}
 },[workspaceId,tenderId,view]);
 useEffect(()=>{const timer=setTimeout(()=>void read(),0);return()=>{clearTimeout(timer);ctrl.current?.abort();};},[read]);
 return {page,error,busy,read,setPage};
}
const format=(at:string)=>Number.isFinite(Date.parse(at))?new Intl.DateTimeFormat("pl-PL",{timeZone:"Europe/Warsaw",dateStyle:"medium",timeStyle:"short"}).format(new Date(at)):"nieustalona";
async function post(body:unknown){const r=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const data=await r.json();if(!r.ok)throw Error(typeof data.error==="string"?data.error:"Nie potwierdzono zapisu.");return data;}
function Entry({item,children}:{item:Item;children?:React.ReactNode}){
 return <article className={styles.entry}><div className={styles.bar}><span className={styles.badge} data-kind={item.kind}>{item.kind==="decision"?"Uzgodniona decyzja":"Komentarz"}</span><small>{format(item.at)} · {item.mine?"Ty":item.authorId}</small>{item.mentioned&&!item.acknowledged&&<span className={styles.unread}>Wzmianka do Ciebie</span>}</div><p className={styles.body}>{item.body}</p>{item.mentions.length>0&&<p className={styles.mentions}>@ {item.mentions.join(" · ")}</p>}{children}</article>;
}
function DiscussionRoom({workspaceId,tenderId,visibility,canWrite}:{workspaceId:string;tenderId:string;visibility:Visibility;canWrite:boolean}){
 const {page,error,busy,read}=useDiscussionPage(workspaceId,tenderId,visibility);
 const [body,setBody]=useState(""),[kind,setKind]=useState<"comment"|"decision">("comment"),[parent,setParent]=useState<Item|null>(null),[team,setTeam]=useState<Member[]|null>(null),[mentions,setMentions]=useState<string[]>([]),[saving,setSaving]=useState(false),[message,setMessage]=useState("");
 const attempt=useRef<{key:string;id:string}|null>(null),membersRequest=useRef<AbortController|null>(null);
 useEffect(()=>()=>membersRequest.current?.abort(),[]);
 async function loadTeam(){
  membersRequest.current?.abort();const c=new AbortController();membersRequest.current=c;setTeam(null);setMessage("");
  try{const r=await fetch("/api/company/tenders?"+new URLSearchParams({workspaceId,tenderId,format:"preparation-team"}),{cache:"no-store",signal:c.signal});const d=await r.json();
   if(!r.ok||!Array.isArray(d.members))throw Error();if(!c.signal.aborted)setTeam(d.members.filter((m:Member)=>!m.self&&validAssignee(m.id)&&["owner","admin","member"].includes(m.role)));
  }catch{if(!c.signal.aborted)setMessage("Nie udało się potwierdzić zespołu.");}
 }
 async function publish(){
  if(!body.trim()||saving)return;
  const entry={visibility,kind,parentId:parent?.id??null,body:body.trim(),mentions:visibility==="team"?[...mentions].sort():[]};
  const key=JSON.stringify(entry);if(attempt.current===null||attempt.current.key!==key)attempt.current={key,id:crypto.randomUUID()};
  setSaving(true);setMessage("");
  try{await post({workspaceId,tenderId,action:"add",entry:{...entry,id:attempt.current.id}});attempt.current=null;setBody("");setParent(null);setMentions([]);setMessage("Zapisano.");await read();}
  catch(e){setMessage((e instanceof Error?e.message:"Nie potwierdzono zapisu.")+" Odśwież. Ponowienie tej samej treści nie tworzy duplikatu.");}
  finally{setSaving(false);}
 }
 const items=page?.items??[],roots=items.filter(x=>x.parentId===null),orphans=items.filter(x=>x.parentId&&!roots.some(r=>r.id===x.parentId));
 return <div className={styles.room}>
 <div className={styles.bar}><strong>{visibility==="team"?"Wątki widoczne dla uprawnionego zespołu":"Notatki prywatne (tylko Twoje konto)"}</strong><button type="button" disabled={busy||saving} onClick={()=>void read()}>{busy?"Wczytuję…":"Wczytaj / odśwież wątki"}</button></div>
 {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
 {canWrite&&<form className={styles.form} onSubmit={e=>{e.preventDefault();void publish();}}>
 <strong>{parent?"Odpowiedź w wątku: "+parent.body.slice(0,100):"Nowy wątek"}</strong>{parent&&<button type="button" onClick={()=>setParent(null)} disabled={saving}>Anuluj odpowiedź</button>}
 <label>Rodzaj<select value={kind} disabled={saving} onChange={e=>setKind(e.target.value as "comment"|"decision")}><option value="comment">Komentarz</option><option value="decision">Decyzja (zapis ustalenia)</option></select></label>
 <label>Treść<textarea value={body} maxLength={2000} required disabled={saving} onChange={e=>setBody(e.target.value)} rows={4}/></label>
 {visibility==="team"&&<><button type="button" disabled={saving} onClick={()=>void loadTeam()}>@ Wybierz osoby z zespołu</button>{team&&<fieldset><legend>Powiadom wewnętrznie (maks. 10 osób)</legend>{team.length===0&&<small>Brak innych potwierdzonych członków z prawem edycji.</small>}{team.map(m=><label key={m.id} className={styles.check}><input type="checkbox" checked={mentions.includes(m.id)} disabled={saving||mentions.length>=10&&!mentions.includes(m.id)} onChange={e=>setMentions(old=>e.target.checked?[...old,m.id]:old.filter(x=>x!==m.id))}/>{m.id} ({m.role})</label>)}</fieldset>}</>}
 <small>{visibility==="team"?"Zapis widoczny dla osób z dostępem do Przetargów; wzmianka pojawi się w ich skrzynce wewnętrznej.":"Nie będzie widoczna dla innych członków, również administratora w aplikacji."} Wpisy zachowują historię; dodaj kolejny, aby sprostować. Bez wysyłki maila, bez zmiany etapu przetargu.</small>
 <button type="submit" disabled={saving||!body.trim()}>{saving?"Zapisuję…":visibility==="team"?"Opublikuj wewnętrznie":"Zapisz prywatnie"}</button>
 </form>}
 {page&&items.length===0&&<p>Brak wpisów w tym zakresie.</p>}
 {roots.map(item=><div key={item.id} className={styles.thread}><Entry item={item}>{canWrite&&<button type="button" disabled={saving} onClick={()=>{setParent(item);setMessage("");}}>Odpowiedz</button>}</Entry><div className={styles.replies}>{items.filter(x=>x.parentId===item.id).sort((a,b)=>a.at.localeCompare(b.at)).map(x=><Entry key={x.id} item={x}/>)}</div></div>)}
 {orphans.map(item=><div key={item.id} className={styles.replies}><small>Odpowiedź · początek wątku poza wczytanym zakresem</small><Entry item={item}/></div>)}
 {page?.next&&<button type="button" disabled={busy} onClick={()=>void read(page.next!)}>Wczytaj starsze wpisy</button>}
 </div>;
}
export default function TenderDiscussions({workspaceId,tenderId,canWrite}:{workspaceId:string;tenderId:string;canWrite:boolean}){
 const [visibility,setVisibility]=useState<Visibility>("team");
 return <section className={styles.panel}><h3>Uzgodnienia i dyskusje</h3><div className={styles.bar}><button type="button" aria-pressed={visibility==="team"} onClick={()=>setVisibility("team")}>Zespół</button><button type="button" aria-pressed={visibility==="private"} onClick={()=>setVisibility("private")}>Prywatne</button></div><DiscussionRoom key={workspaceId+":"+tenderId+":"+visibility} workspaceId={workspaceId} tenderId={tenderId} visibility={visibility} canWrite={canWrite}/></section>;
}
export function TenderMentionInbox({workspaceId,onSelect}:{workspaceId:string;onSelect:(id:string)=>void}){
 const {page,error,busy,read,setPage}=useDiscussionPage(workspaceId,null,"mentions"),[message,setMessage]=useState(""),[saving,setSaving]=useState<string|null>(null);
 async function ack(id:string){setSaving(id);setMessage("");try{await post({workspaceId,action:"ack",id});setPage(old=>old?{...old,items:old.items.map(x=>x.id===id?{...x,acknowledged:true}:x)}:null);}catch{setMessage("Nie udało się potwierdzić odczytu. Odśwież.");}finally{setSaving(null);}}
 const groups=groupMentions(page?.items??[]);
 const entry=(item:Item)=><Entry item={item} key={item.id}><div className={styles.bar}><button type="button" onClick={()=>onSelect(item.tenderId)}>{item.tenderTitle??"Otwórz sprawę"}</button>{!item.acknowledged?<button type="button" disabled={!!saving} onClick={()=>void ack(item.id)}>Potwierdź odczyt</button>:<small>Odczyt potwierdzony</small>}</div></Entry>;
 return <section className={styles.panel}><h3>Wzmianki do Ciebie</h3><p>Wewnętrzne powiadomienia z uzgodnień, w całej firmie. Bez e-maili i automatycznych wiadomości do zamawiających.</p><button type="button" disabled={busy||!!saving} onClick={()=>void read()}>{busy?"Wczytuję…":"Sprawdź / odśwież wzmianki"}</button>
 {error&&<p role="alert">{error}</p>}{message&&<p role="alert">{message}</p>}
 {page&&<p>{page.items.filter(x=>!x.acknowledged).length} niepotwierdzonych wśród {page.items.length} wczytanych{page.next?" · są starsze wpisy":""}.</p>}
 {groups.map(g=>g.items.length===1?entry(g.items[0]):<details className={styles.mentionGroup} key={g.id}><summary><b>{g.title}</b><small>{g.day??"Data nieustalona"} · {g.items.length} wzmianek · {g.unread} niepotwierdzonych</small></summary>{g.items.map(entry)}</details>)}
 {page?.next&&<button type="button" disabled={busy||!!saving} onClick={()=>void read(page.next!)}>Wczytaj starsze wzmianki</button>}
 </section>;
}
