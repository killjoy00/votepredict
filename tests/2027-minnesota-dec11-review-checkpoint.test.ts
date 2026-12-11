import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const dir = "docs/evaluation/source-proof/";
type Flags = {servingEligible:boolean;canonicalWriteAllowed:boolean;modelWeight:number;activationAllowed?:boolean;newStrongPromotion?:boolean;independentReviewRequired?:boolean};
type Proof = {path:string;blob:string};
type Pin = {url:string;sha256:string;bytes:number};
type Row = Flags & {key:string;baseline:boolean;disposition:string;member:string;rollId:string;detail:Pin;journal:Pin;rosterSha256:string;journalContextSha256:string;proof:Proof;selected?:{rollId:string;canonicalRosterSha256:string;choices:Record<string,string|null>;yeas:number;nays:number};panel:{canonicalRosterSha256:string};choice:string;yeas:number;nays:number};
type Source = Pin & Flags & {kind:string;choiceKeys:string[];disposition:string;exactReferences:unknown[];conflictingReferences:unknown[];localConflicts:unknown[]};
const read = <T>(name:string):T => JSON.parse(readFileSync(dir+name,"utf8")) as T;
const blocked = (x:Flags) => {assert.equal(x.servingEligible,false);assert.equal(x.canonicalWriteAllowed,false);assert.equal(x.modelWeight,0);if("activationAllowed" in x)assert.equal(x.activationAllowed,false);if("newStrongPromotion" in x)assert.equal(x.newStrongPromotion,false);};
const verifyBlob = (p:Proof) => {const b=readFileSync(p.path);assert.equal(createHash("sha1").update("blob "+b.length+"\0").update(b).digest("hex"),p.blob,p.path);};
const large=read<Flags & {inputs:Proof[];summary:Record<string,number>;rows:Row[]}>("2027-minnesota-approved-large-journal-review-20261211.json");
const alternate=read<Flags & {inputs:Proof[];summary:Record<string,number>;rows:Row[]}>("2027-minnesota-alternate-semantic-disambiguation-20261211.json");
const census=read<Flags & {inputs:Proof[];counts:Record<string,number>;rows:{key:string;disposition:string}[]}>("2027-minnesota-residual-candidate-census-after-alternate-disambiguation-20261211.json");
const index=read<Flags & {inputs:Proof[];summary:Record<string,number>;rows:Row[];sources:Source[]}>("2027-minnesota-independent-review-unified-index-v3-20261211.json");
const receipts=read<Flags & {totals:Record<string,number>;rows:{keys:string[]}[];strongDetailReuseOverlay:unknown[]}>("2027-historical-four-member-receipt-coverage-house7-cleared-20261211.json");
test("bounded journal result accounts for every targeted baseline key without promoting any",()=>{
  blocked(large);
  assert.equal(large.rows.length,91);
  assert.equal(new Set(large.rows.map(x=>x.key)).size,91);
  assert.equal(large.summary.strictReviewCandidates,82);
  assert.equal(large.summary.eventSpecificReviewCandidates,7);
  assert.equal(large.summary.remainingNoFullRoster,2);
  assert.equal(large.summary.totalBytes,14053302);
  assert.ok(large.summary.totalBytes<=14*1048576);
  assert.equal(large.rows.filter(x=>x.disposition==="LARGE_PDF_BASELINE_REVIEW_CANDIDATE").length,89);
  for(const x of large.rows){blocked(x);assert.equal(x.baseline,true);assert.equal(x.independentReviewRequired,true);}
  for(const p of large.inputs)verifyBlob(p);
});
test("alternate disambiguation remains a one-to-one independent review proposal",()=>{
  blocked(alternate);
  assert.equal(alternate.rows.length,35);
  assert.equal(alternate.summary.newReviewCandidates,14);
  assert.equal(alternate.summary.remainingSemanticHolds,21);
  const selected=alternate.rows.filter(x=>x.selected);
  assert.equal(selected.length,14);
  assert.equal(new Set(selected.map(x=>[x.member,x.journal.url,x.selected!.rollId].join("|"))).size,14);
  for(const x of alternate.rows){blocked(x);assert.equal(x.baseline,false);assert.equal(x.independentReviewRequired,true);if(x.selected){assert.equal(x.selected.canonicalRosterSha256,x.panel.canonicalRosterSha256);assert.equal(x.selected.choices[x.member],x.choice);assert.equal(x.selected.yeas,x.yeas);assert.equal(x.selected.nays,x.nays);}}
  for(const p of alternate.inputs)verifyBlob(p);
});
test("consolidated census, review index and receipt matrix reconcile without admission or conflicting pins",()=>{
  blocked(census);blocked(index);blocked(receipts);
  assert.equal(census.rows.length,3042);
  assert.equal(new Set(census.rows.map(x=>x.key)).size,3042);
  const actual:Record<string,number>={};for(const x of census.rows)actual[x.disposition]=(actual[x.disposition]||0)+1;
  assert.deepEqual(actual,census.counts);
  assert.equal(actual.PRIOR_STRONG,2044);
  assert.equal(index.rows.length,277);
  assert.equal(index.rows.filter(x=>x.baseline).length,115);
  const pending=new Set(census.rows.filter(x=>x.disposition.includes("REVIEW_CANDIDATE")).map(x=>x.key));
  assert.equal(pending.size,277);
  assert.deepEqual(new Set(index.rows.map(x=>x.key)),pending);
  assert.equal(index.sources.length,155);
  const pins=new Map(index.sources.map(x=>[x.kind+"|"+x.url,x]));
  assert.equal(pins.size,155);
  for(const x of index.rows){blocked(x);assert.equal(x.independentReviewRequired,true);verifyBlob(x.proof);for(const [kind,pin] of [["detail",x.detail],["journal",x.journal]] as const){const p=pins.get(kind+"|"+pin.url);assert.ok(p);assert.equal(p.sha256,pin.sha256);assert.equal(p.bytes,pin.bytes);assert.ok(p.choiceKeys.includes(x.key));}}
  for(const p of index.sources){blocked(p);assert.equal(p.conflictingReferences.length,0);assert.equal(p.localConflicts.length,0);assert.equal(p.independentReviewRequired,true);}
  assert.equal(index.sources.filter(x=>x.disposition==="HOLD_RESEARCH_ONLY_ABOVE_ARCHIVE_CAP").length,3);
  assert.equal(index.sources.filter(x=>x.disposition==="NEW_REVIEW_ONLY_PIN").length,10);
  assert.equal(receipts.totals.baselineKeys,533);
  assert.equal(receipts.totals.detailOriginals,179);
  assert.equal(receipts.totals.clearedOriginals,175);
  assert.equal(receipts.totals.clearedChoices,523);
  assert.equal(receipts.totals.clearedRetainedStrong,undefined);
  assert.equal(receipts.totals.clearedStrongChoices,360);
  assert.equal(receipts.strongDetailReuseOverlay.length,154);
  assert.equal(receipts.rows.flatMap(x=>x.keys).length,533);
  for(const p of index.inputs)verifyBlob(p);
});
