import {describe,it,expect} from 'vitest';
import {questionPackets,formatApprovedQuestion,MAX_QUESTION_PACKET} from '../lib/tenders/question-packet';
const q=(id:string,body:string,status='approved')=>({id,title:'',body,status,version:2,evidence:'private source note'});
describe('approved question packet partitioning',()=>{
 it('keeps exact ordered content and splits without truncating, excludes drafts and sent',()=>{
  const rows=[q('a','A'.repeat(6000)),q('draft','draft','draft'),q('b','B'.repeat(3990)),q('c','C'.repeat(4000)),q('sent','sent','sent')];
  const result=questionPackets(rows,false);
  expect(result.count).toBe(3);expect(result.packets).toHaveLength(2);
  expect(result.packets[0].text).toBe('1. '+rows[0].body+'\n\n2. '+rows[2].body);
  expect(result.packets[1].text).toBe('3. '+rows[3].body);expect(result.packets.every(p=>p.text.length<=MAX_QUESTION_PACKET)).toBe(true);
  expect(result.packets.flatMap(p=>p.ids)).toEqual(['a','b','c']);
 });
 it('never copies partial history, refuses oversized single question without dropping it silently',()=>{
  const rows=[q('a','A'.repeat(9997)),q('b','B'.repeat(10000)),q('c','C')];
  expect(questionPackets(rows,true).packets).toHaveLength(0);
  const result=questionPackets(rows,false);expect(result.packets[0].text.length).toBe(10000);expect(result.oversize.map(x=>x.id)).toEqual(['b']);expect(result.packets[1].start).toBe(3);
 });
 it('does not append evidence, alter approved text or infer approval',()=>{
  const row={...q('a','Czy zakres obejmuje demontaż?'),title:'Demontaż'};
  expect(formatApprovedQuestion(row)).toBe('Demontaż\n\nCzy zakres obejmuje demontaż?');
  expect(questionPackets([row],false).packets[0].text).not.toContain('private');
 });
});
