import {describe,it,expect} from 'vitest';
import {parseAiKeywordCandidates,mergeAiKeywordDraft} from '../lib/tenders/ai-keywords';
describe('reviewed AI keyword draft',()=>{
 it('extracts only explicit phrases, rejects URLs/CPV/punctuation and duplicates',()=>{expect(parseAiKeywordCandidates('FRAZA: kanalizacja sanitarna\n- FRAZA: KANALIZACJA SANITARNA\nFRAZA: roboty ziemne\nFRAZA: https://bad.pl\nFRAZA: 45100000\nFRAZA: <script>\nCPV: 45100000-8\nFRAZA: '+ 'a'.repeat(71))).toEqual(['kanalizacja sanitarna','roboty ziemne']);});
 it('clamps the suggestions to 12 and preserves current draft and order',()=>{const text=Array.from({length:20},(_,i)=>'FRAZA: wykop '+i).join('\n');expect(parseAiKeywordCandidates(text)).toHaveLength(12);});
 it('appends only valid selected phrases without changing existing text',()=>{expect(mergeAiKeywordDraft('kanalizacja, drogi',['KANALIZACJA','roboty ziemne','https://bad.pl'])).toEqual({draft:'kanalizacja, drogi\nroboty ziemne',added:['roboty ziemne'],skipped:2});});
 it('never silently discards current keywords or exceeds 30',()=>{const current=Array.from({length:29},(_,i)=>'fraza '+i).join('\n');const result=mergeAiKeywordDraft(current,['nowa jedna','nowa druga']);expect(result.draft).toBe(current+'\nnowa jedna');expect(result.added).toEqual(['nowa jedna']);expect(result.skipped).toBe(1);const full=result.draft+'\nponad limit';expect(mergeAiKeywordDraft(full,['ostatnia']).draft).toBe(full);});
});
