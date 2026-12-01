// Read-only, dependency-free legislative text comparison. No legal interpretations.
export const MAX_DOCUMENT_CHARS = 2_000_000;
const MAX_DP_CELLS = 2_000_000;
type Kind = 'equal' | 'remove' | 'add';
type Edit<T> = { kind: Kind; value: T };
export type TextRun = { kind: Kind; text: string };
export type ChangeKind = 'unchanged' | 'modified' | 'removed' | 'added';
export type Cue = 'Numbers' | 'Money' | 'Percentages' | 'Effective dates' | 'Definitions' | 'Eligibility' | 'Named references';
type Block = { key: string; label: string; text: string; structural: boolean; subdivisions: Map<string,string> };
export type ComparedBlock = {
  id: string; label: string; kind: ChangeKind; structural: boolean;
  runs: TextRun[]; before: string; after: string; cues: Cue[];
  subdivisionsModified: number; possibleMove: boolean; coarse: boolean;
};
export type Comparison = { blocks: ComparedBlock[]; formattingOnly: boolean; coarse: boolean; structured: boolean };

export function canonicalText(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

export function normalizeLayout(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\f/g, '\n').split('\n');
  // Revisor page.line numbers: strip ONLY from a dense, sequential line-numbered
  // extraction. Standalone statute citations and ordinary numbered lists survive.
  const populated = lines.filter(line => line.trim());
  const numbered = populated.map(line => line.match(/^\s*(\d{1,3})\.(\d{1,2})[ \t]+(\S.*)$/));
  const count = numbered.filter(Boolean).length;
  let sequential = 0;
  for (let i = 1; i < numbered.length; i++) {
    const a = numbered[i - 1], b = numbered[i];
    if (a && b && ((a[1] === b[1] && +b[2] === +a[2] + 1) || (+b[1] === +a[1] + 1 && +b[2] === 1))) sequential++;
  }
  if (count >= 8 && count / populated.length >= .85 && sequential >= count * .7) {
    return lines.map(line => line.replace(/^\s*\d{1,3}\.\d{1,2}[ \t]+(?=\S)/, '')).join('\n');
  }
  return lines.join('\n');
}

function blocks(text: string): Block[] {
  const result: Block[] = [];
  let article = '';
  let label = 'Opening text';
  let key = 'opening';
  let structural = false;
  let pending: string[] = [];
  const flush = () => {
    const body = canonicalText(pending.join('\n'));
    if (!body) return;
    // Prefer a cited statute over mutable section numbering, when explicit in
    // the section heading. Duplicate keys are treated as ambiguous by alignment.
    const header = body.slice(0, 380);
    const citation = header.match(/^(?:Section|Sec\.)\s+\d+[A-Za-z]?\.\s*(?:new text begin\s*)?\[(\d+[A-Za-z]*\.\d+[A-Za-z]*)\]/i)
      ?? header.match(/^(?:Section|Sec\.)\s+\d+[A-Za-z]?\.\s*Minnesota Statutes(?: \d{4})?(?: Supplement)?(?:,)?\s+section\s+(\d+[A-Za-z]*\.\d+[A-Za-z]*)/i);
    const sub = citation ? header.slice(citation.index! + citation[0].length).match(/^,\s+subdivision\s+(\d+[A-Za-z]?)/i)?.[1] : undefined;
    result.push({ key: citation ? article + ':statute:' + citation[1].toUpperCase() + ':' + (sub ?? '') : key, label, text: body, structural, subdivisions: subdivisions(pending.join('\n')) });
    pending = [];
  };
  for (const line of normalizeLayout(text).split('\n')) {
    const a = line.match(/^\s*ARTICLE\s+([IVXLCDM]+|\d+)(?:\s|$)/);
    const s = line.match(/^\s*(?:Section|Sec\.)\s+(\d+[A-Za-z]?)\.(?:\s|$)/i);
    if (a) {
      flush();
      article = 'Article ' + a[1];
      label = article; key = article + ':heading'; structural = false;
    } else if (s) {
      flush();
      label = (article ? article + ' · ' : '') + 'Section ' + s[1];
      key = article + ':section:' + s[1].toLowerCase(); structural = true;
    }
    pending.push(line);
  }
  flush();
  return result;
}

// Bounded LCS in small windows; unique anchors + longest increasing subsequence
// in larger windows. A coarse fallback preserves every token in order, never
// truncates or asserts an uncertain match. The shared budget bounds total DP.
function sequence<T>(a: T[], b: T[], key: (v: T) => string, budget: { cells: number; coarse: boolean }): Edit<T>[] {
  const out: Edit<T>[] = [];
  const ak = a.map(key), bk = b.map(key);
  const emit = (kind: Kind, values: T[], start: number, end: number) => {
    for (let i = start; i < end; i++) out.push({ kind, value: values[i] });
  };
  function walk(a0: number, a1: number, b0: number, b1: number, depth: number) {
    while (a0 < a1 && b0 < b1 && ak[a0] === bk[b0]) {
      out.push({ kind: 'equal', value: a[a0++] }); b0++;
    }
    let tail = 0;
    while (a0 < a1 - tail && b0 < b1 - tail && ak[a1 - tail - 1] === bk[b1 - tail - 1]) tail++;
    a1 -= tail; b1 -= tail;
    const n = a1 - a0, m = b1 - b0;
    if (!n || !m) {
      emit('remove', a, a0, a1); emit('add', b, b0, b1);
    } else if ((n + 1) * (m + 1) <= budget.cells && (n + 1) * (m + 1) <= 250_000) {
      const width = m + 1;
      budget.cells -= (n + 1) * width;
      const dp = new Uint32Array((n + 1) * width);
      for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
        const p = i * width + j;
        dp[p] = ak[a0+i] === bk[b0+j] ? dp[p+width+1]+1 : Math.max(dp[p+1], dp[p+width]);
      }
      let i = 0, j = 0;
      while (i < n && j < m) {
        if (ak[a0+i] === bk[b0+j]) {
          out.push({ kind: 'equal', value: a[a0+i++] }); j++;
        } else if (dp[(i+1)*width+j] >= dp[i*width+j+1]) out.push({ kind: 'remove', value: a[a0+i++] });
        else out.push({ kind: 'add', value: b[b0+j++] });
      }
      emit('remove', a, a0+i, a1); emit('add', b, b0+j, b1);
    } else {
      const unique = (keys: string[], start: number, end: number) => {
        const map = new Map<string, number>();
        for (let i = start; i < end; i++) map.set(keys[i], map.has(keys[i]) ? -1 : i);
        return map;
      };
      const left = unique(ak, a0, a1), right = unique(bk, b0, b1);
      const pairs: [number, number][] = [];
      for (const [k, i] of left) {
        const j = right.get(k);
        if (i >= 0 && j !== undefined && j >= 0) pairs.push([i,j]);
      }
      const tails: number[] = [], prev: number[] = [];
      for (let i = 0; i < pairs.length; i++) {
        let lo = 0, hi = tails.length;
        while (lo < hi) {
          const mid = (lo+hi) >>> 1;
          if (pairs[tails[mid]][1] < pairs[i][1]) lo = mid+1; else hi = mid;
        }
        prev[i] = lo ? tails[lo-1] : -1;
        tails[lo] = i;
      }
      const anchors: [number, number][] = [];
      for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i]) anchors.push(pairs[i]);
      anchors.reverse();
      if (anchors.length && depth < 12) {
        let i = a0, j = b0;
        for (const [x,y] of anchors) {
          walk(i,x,j,y,depth+1);
          out.push({ kind:'equal', value:a[x] }); i=x+1; j=y+1;
        }
        walk(i,a1,j,b1,depth+1);
      } else {
        budget.coarse = true;
        emit('remove', a, a0,a1); emit('add', b,b0,b1);
      }
    }
    emit('equal', a,a1,a1+tail);
  }
  walk(0,a.length,0,b.length,0);
  return out;
}

function tokens(text: string): string[] {
  return text.match(/\s+|[\p{L}\p{N}\p{M}]+|[^\s]/gu) ?? [];
}
function textRuns(before: string, after: string, budget: {cells:number;coarse:boolean}): TextRun[] {
  if (!before) return [{ kind: 'add', text: after }];
  if (!after) return [{ kind: 'remove', text: before }];
  if (before === after) return [{ kind: 'equal', text: before }];
  if (before.length + after.length > 500_000) {
    budget.coarse = true;
    return [{kind:'remove',text:before},{kind:'add',text:after}];
  }
  const edits = sequence(tokens(before),tokens(after),x=>x,budget);
  const runs: TextRun[] = [];
  let parts: string[] = [], kind: Kind | undefined;
  for (const edit of edits) {
    if (kind !== edit.kind) {
      if (kind) runs.push({kind,text:parts.join('')});
      parts=[]; kind=edit.kind;
    }
    parts.push(edit.value);
  }
  if (kind) runs.push({kind,text:parts.join('')});
  return runs;
}

function subdivisions(text: string) {
  const map = new Map<string,string>();
  const matches = [...text.matchAll(/^\s*(?:new text begin\s*)?(?:Subdivision|Subd\.)\s+(\d+[A-Za-z]?)\.(?=\s|$)/gm)];
  const duplicates = new Set<string>();
  matches.forEach((m,i)=>{
    const key=m[1].toLowerCase();
    if (map.has(key)) duplicates.add(key);
    map.set(key,canonicalText(text.slice(m.index!,matches[i+1]?.index ?? text.length)));
  });
  for(const key of duplicates) map.delete(key);
  return map;
}

function cuesFor(runs: TextRun[], before: string, after: string): Cue[] {
  const changed = runs.filter(r=>r.kind!=='equal').map(r=>r.text).join(' ');
  if (!changed.trim()) return [];
  const contexts = runs.flatMap((r,i)=>r.kind==='equal'?[]:[(runs[i-1]?.text.slice(-65) ?? '') + r.text + (runs[i+1]?.text.slice(0,65) ?? '')]).join(' ');
  const result: Cue[] = [];
  if (/\d|\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)\b|\.{3,}/i.test(changed)) {
    result.push('Numbers');
    if (/\$\s*\d|\b(?:dollars?|fees?|appropriat\w*)\b/i.test(contexts)) result.push('Money');
    if (/\d\s*%|\bpercent(?:age)?\b/i.test(contexts)) result.push('Percentages');
  }
  if (/\beffective date\b|\beffective (?:the day|on|July|January|upon)/i.test(contexts)) result.push('Effective dates');
  if (/\bdefinitions?\b/i.test(before.slice(0,250)+' '+after.slice(0,250)) || /\bmeans\b/i.test(contexts)) result.push('Definitions');
  if (/\beligib\w*|\bqualif\w*|\blicensee\b|\bmay not\b|\bmust\b/i.test(contexts)) result.push('Eligibility');
  if (/\b(?:Minnesota|United States|Indian Tribe|commissioner|department|board|commission)\b/i.test(contexts)) result.push('Named references');
  return result;
}

export function compareBillText(beforeRaw: string, afterRaw: string): Comparison {
  if (typeof beforeRaw !== 'string' || typeof afterRaw !== 'string' || !beforeRaw.trim() || !afterRaw.trim()) throw new Error('Both versions must contain stored text.');
  if (beforeRaw.length > MAX_DOCUMENT_CHARS || afterRaw.length > MAX_DOCUMENT_CHARS) throw new Error('Document exceeds the comparison size limit. Inspect the original instead.');
  const before = blocks(beforeRaw), after = blocks(afterRaw);
  const structured = before.some(x=>x.structural) && after.some(x=>x.structural);
  // If only one side has reliable section markers, align the full texts instead
  // of claiming every numbered section was inserted/deleted.
  const whole = (text:string): Block => ({key:'whole',label:'Document text',text:canonicalText(normalizeLayout(text)),structural:false,subdivisions:new Map()});
  const a = structured ? before : [whole(beforeRaw)], b = structured ? after : [whole(afterRaw)];
  const budget = {cells:MAX_DP_CELLS,coarse:false};
  // A unique literal body is a stronger alignment anchor than a reused section
  // number. This also identifies unchanged text moved to another position.
  const bodyCounts=(xs:Block[])=>{
    const counts=new Map<string,number>();
    for(const x of xs) counts.set(x.text,(counts.get(x.text)??0)+1);
    return counts;
  };
  const ac=bodyCounts(a),bc=bodyCounts(b);
  const renumbered=(x:Block)=>x.structural?x.text.replace(/^(?:Section|Sec\.)\s+\d+[A-Za-z]?\./i,'Section #.'):x.text;
  const counts=(xs:Block[],fn:(x:Block)=>string)=>{
    const m=new Map<string,number>();for(const x of xs){const k=fn(x);m.set(k,(m.get(k)??0)+1);}return m;
  };
  const ar=counts(a,renumbered),br=counts(b,renumbered),ak=counts(a,x=>x.key),bk=counts(b,x=>x.key);
  const anchors=new Map<Block,string>();
  for(const [side,rows] of [['a',a],['b',b]] as const)rows.forEach((x,i)=>{
    const body=renumbered(x);
    anchors.set(x,ac.get(x.text)===1&&bc.get(x.text)===1?'body:'+x.text
      :ar.get(body)===1&&br.get(body)===1?'renumbered:'+body
      :ak.get(x.key)===1&&bk.get(x.key)===1?'key:'+x.key
      :'unpaired:'+side+':'+i);
  });
  const anchor=(x:Block)=>anchors.get(x)!;
  const edits=sequence(a,b,anchor,budget);
  let ai=0,bi=0;
  const result:ComparedBlock[]=[];
  for(const edit of edits){
    const l=edit.kind==='add'?undefined:a[ai++];
    const r=edit.kind==='remove'?undefined:b[bi++];
    const before=l?.text??'',after=r?.text??'';
    const kind:ChangeKind=!l?'added':!r?'removed':before===after?'unchanged':'modified';
    const local={cells:budget.cells,coarse:false};
    const runs=textRuns(before,after,local);
    budget.cells=local.cells;
    const leftSubs=l?.subdivisions??new Map<string,string>(),rightSubs=r?.subdivisions??new Map<string,string>();
    const subdivisionsModified=[...leftSubs].filter(([k,v])=>rightSubs.has(k)&&rightSubs.get(k)!==v).length;
    result.push({id:'change-'+(result.length+1),label:l&&r&&l.label!==r.label?l.label+' → '+r.label:(r??l)!.label,kind,structural:!!(l?.structural||r?.structural),runs,before,after,cues:cuesFor(runs,before,after),subdivisionsModified,possibleMove:kind==='removed'?bc.has(before):kind==='added'?ac.has(after):false,coarse:local.coarse});
    budget.coarse ||= local.coarse;
  }
  return {blocks:result,structured,coarse:budget.coarse,formattingOnly:beforeRaw!==afterRaw&&result.every(x=>x.kind==='unchanged')};
}
