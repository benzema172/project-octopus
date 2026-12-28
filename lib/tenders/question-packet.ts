export const MAX_QUESTION_PACKET=10000;
type PacketQuestion={id:string;title?:string|null;body:string;status:string;version:number};
export function formatApprovedQuestion(question:Pick<PacketQuestion,'title'|'body'>){return [question.title,question.body].filter(Boolean).join('\n\n');}
/** Preserve every approved text exactly, including manual edits. No truncation, no send, no draft or recorded item. */
export function questionPackets(questions:readonly PacketQuestion[],partial:boolean){
 if(partial)return {packets:[],oversize:[],count:0,partial:true};
 const approved=questions.filter(q=>q.status==='approved');
 const packets:{text:string;ids:string[];start:number;end:number}[]=[];
 const oversize:PacketQuestion[]=[];
 for(const [i,q] of approved.entries()){
  const text=(i+1)+'. '+formatApprovedQuestion(q),last=packets.at(-1);
  if(text.length>MAX_QUESTION_PACKET){oversize.push(q);continue;}
  if(last&&last.end===i&&last.text.length+2+text.length<=MAX_QUESTION_PACKET){last.text+='\n\n'+text;last.ids.push(q.id);last.end=i+1;}
  else packets.push({text,ids:[q.id],start:i+1,end:i+1});
 }
 return {packets,oversize,count:approved.length,partial:false};
}
