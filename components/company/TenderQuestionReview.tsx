"use client";
import {QUESTION_CATEGORIES,reviewQuestions,type ReviewQuestion} from "../../lib/tenders/question-review";
import styles from "./TenderLoop.module.css";

type Source={id:string;title:string;version?:number|string|null;source_url?:string|null};
function sourceURL(s?:string|null){if(!s)return null;try{const u=new URL(s);return (u.protocol==="https:"||u.protocol==="http:")&&!u.username&&!u.password?u.href:null;}catch{return null;}}
export const questionAnchor=(q:ReviewQuestion)=>`tender-question-${encodeURIComponent(q.id)}-${q.version}`;
const questionLabel=(q:ReviewQuestion)=>q.title||"Pytanie bez tytułu";
function QuestionReference({question,documents}:{question:ReviewQuestion;documents:readonly Source[]}){
 const doc=documents.find(d=>d.id===question.document_id);
 const href=sourceURL(doc?.source_url);
 return <><a href={`#${questionAnchor(question)}`}>{questionLabel(question)} · wersja {question.version}</a>{doc&&<small> · {href?<a href={href} target="_blank" rel="noopener noreferrer">{doc.title}</a>:doc.title}{doc.version!=null?` · v${doc.version}`:""}</small>}</>;
}
export default function TenderQuestionReview({questions,documents}:{questions:readonly ReviewQuestion[];documents:readonly Source[]}){
 const review=reviewQuestions(questions);
 if(!review.reviewedCount)return null;
 return <section className={styles.stack} aria-label="Przegląd pytań i powtórzeń">
  <h3>Przegląd pytań i powtórzeń</h3>
  <p className={styles.muted}>Sugestie z tytułu i treści zapisanych pytań. Porównuję tylko szkice ({review.draftCount}); nie usuwam, nie łączę, nie zatwierdzam ani nie wysyłam pytań. Podobieństwo słów nie jest dowodem, że zakres jest identyczny. {review.capped?"Pokazany limit 150 rekordów; sprawdź też pytania poza listą.":""}</p>
  {review.pairCount>0?<details open className={styles.listItem}>
   <summary><strong>Możliwe powtórzenia: {review.pairCount} par</strong> (do sprawdzenia)</summary>
   <div className={styles.stack}>{review.pairs.map(({left,right,kind,similarity})=><div key={left.id+":"+right.id} className={styles.listItem}>
    <strong>{kind==="exact"?"Identyczna treść po normalizacji":"Podobieństwo słów "+Math.round(similarity*100)+"%"}</strong>
    <p className={styles.body}><QuestionReference question={left} documents={documents}/></p>
    <p className={styles.body}><QuestionReference question={right} documents={documents}/></p>
    </div>)}
    {review.pairCount>review.pairs.length&&<p className={styles.muted}>Pierwsze {review.pairs.length} z {review.pairCount} par.</p>}
   </div>
  </details>:<p className={styles.muted}>Nie znaleziono możliwych powtórzeń w porównanych szkicach. Nie oznacza to pełnej deduplikacji.</p>}
  <details className={styles.listItem}><summary>Grupy pytań ({review.reviewedCount})</summary><div className={styles.stack}>
   {review.groups.map(group=><div key={group.category}><strong>{QUESTION_CATEGORIES[group.category]} · {group.questions.length}</strong><ul>{group.questions.map(question=><li key={question.id}><QuestionReference question={question} documents={documents}/></li>)}</ul></div>)}
  </div></details>
 </section>;
}
