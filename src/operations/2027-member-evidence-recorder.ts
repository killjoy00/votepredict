import { createHash } from 'node:crypto';
import { isIP, Socket } from 'node:net';
import type { Pool } from 'pg';
import { canonicalJson } from '@/evidence/canonical-json';
import { persistDurableEvidenceInTransaction } from '@/evidence/durable-ingestion';
import { storeBlob } from './2027-daily-collection';
import { previewReviewed2027MemberEvidence, type MemberEvidenceReview } from './2027-member-evidence-review';

const REVIEW_TYPE='application/vnd.votepredict.2027-member-evidence-reviewed-record+json';
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const shape=/^[a-f0-9]{64}$/;
const schemaShape=/^mn_evidence_review_[a-z0-9_]{1,35}$/;

/** Freeze the literal proposed review, regardless of order of decision entry. */
function orderedReview(review:MemberEvidenceReview):MemberEvidenceReview {
  return {...review,decisions:[...review.decisions].sort((a,b)=>a.index-b.index)};
}
export function reviewed2027MemberEvidenceDigest(review:MemberEvidenceReview):string {
  return digest(canonicalJson(orderedReview(review)));
}
const FIXTURE_TABLES=['evidence_content_blobs','source_documents','evidence_items','evidence_relationships',
  'memberships','legislators','legislative_sessions','jurisdictions','chambers','bills'] as const;

const loopback = (address: string|undefined) =>
  address==='127.0.0.1'||address==='::1'||address==='::ffff:127.0.0.1';

function isPrivateServiceAddress(address:string|undefined):boolean {
  const ipv4=address?.replace(/^::ffff:/,'');
  if(!ipv4||isIP(ipv4)!==4)return false;
  const [first,second]=ipv4.split('.').map(Number);
  return first===10||(first===172&&second>=16&&second<=31)||(first===192&&second===168);
}

/** GitHub-hosted tests connect to a port published to runner localhost. The
 * database may report the destination address inside its Docker bridge, not
 * the OS-level peer that the calling client actually connected to. */
export function verifyRecorderFixtureEndpoint(input:{
  configuredHost:string; configuredPort:number; configuredDatabase?:string; configuredUser?:string;
  remoteAddress?:string; remotePort?:number; databaseServerAddress?:string;
  integrationUrl?:string; gitHubIntegration:boolean;
}):boolean {
  let expected:URL;
  try { expected=new URL(input.integrationUrl??''); } catch { return false; }
  const expectedHost=expected.hostname.replace(/^\[|\]$/g,'');
  const expectedPort=Number(expected.port||5432);
  if (!['postgres:','postgresql:'].includes(expected.protocol)
      || (expectedHost!=='localhost'&&!loopback(expectedHost))
      || input.configuredHost!==expectedHost || input.configuredPort!==expectedPort
      || input.configuredDatabase!==decodeURIComponent(expected.pathname.slice(1))
      || input.configuredUser!==decodeURIComponent(expected.username)
      || !loopback(input.remoteAddress) || input.remotePort!==expectedPort) return false;
  return loopback(input.databaseServerAddress)||
    (input.gitHubIntegration&&isPrivateServiceAddress(input.databaseServerAddress));
}

type RecorderScope={mode:'disposable_fixture'; schema:string; exactReviewSha256:string;
  /** Explicit synthetic instant for the not-yet-open session's source fixtures.
   * It is NOT used for database acceptance or copied to source/evidence clocks. */
  fixtureSourceClock:string};

/** Actual receipt-to-canonical transition, intentionally callable only on a
 * loopback disposable schema. There is no production route, CLI, or secret
 * path. Readback and original review receipt share the single write transaction. */
export async function recordReviewed2027MemberEvidenceFixture(
  database:Pick<Pool,'connect'>, review:MemberEvidenceReview, scope:RecorderScope,
){
  if (scope.mode!=='disposable_fixture'||!schemaShape.test(scope.schema)||
      !shape.test(scope.exactReviewSha256)||reviewed2027MemberEvidenceDigest(review)!==scope.exactReviewSha256||
      !Number.isFinite(Date.parse(scope.fixtureSourceClock))||!Number.isFinite(Date.parse(review.reviewedAt))||
      Date.parse(review.reviewedAt)>Date.parse(scope.fixtureSourceClock)||
      process.env.VERCEL || process.env.NODE_ENV==='production')
    throw Error('Explicit exact-review and disposable member-evidence scope required');
  const acceptedReview=orderedReview(review);
  const client=await database.connect();
  try{
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const {rows:[scopeProof]}=await client.query<{schema:string;host:string;startedAt:Date;fixtureBindings:number}>(`
      SELECT current_schema() AS schema,host(inet_server_addr()) AS host,transaction_timestamp() AS "startedAt",
        (SELECT count(*)::int FROM unnest($1::text[]) t(name)
          JOIN pg_catalog.pg_class c ON c.oid=pg_catalog.to_regclass(t.name) AND c.relkind IN ('r','p')
          JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace AND n.nspname=current_schema()) AS "fixtureBindings"
    `,[FIXTURE_TABLES]);
    const transport=client.connection.stream;
    const peer=transport instanceof Socket?transport:undefined;
    const endpoint=verifyRecorderFixtureEndpoint({
      configuredHost:client.host,configuredPort:client.port,configuredDatabase:client.database,
      configuredUser:client.user,remoteAddress:peer?.remoteAddress,remotePort:peer?.remotePort,
      databaseServerAddress:scopeProof?.host,integrationUrl:process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL,
      gitHubIntegration:process.env.GITHUB_ACTIONS==='true'&&process.env.GITHUB_REPOSITORY==='killjoy00/votepredict',
    });
    if(scopeProof?.schema!==scope.schema||!endpoint||
        !Number.isFinite(scopeProof.startedAt.getTime())||scopeProof.fixtureBindings!==FIXTURE_TABLES.length) throw Error('Refusing non-loopback or non-disposable canonical evidence scope');
    // Resolve and replay inside this same snapshot, never trust detached preview descriptors.
    const preview=await previewReviewed2027MemberEvidence(client,acceptedReview);
    if(!preview.drafts.length)throw Error('Nothing approved; retain the holds without a canonical write');
    const key='mn-2027-member-review:'+review.candidateSha256;
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[key]);
    const lookup=async()=>client.query<{sourceDocumentId:string;anchor:string|null}>(`
      SELECT id::text AS "sourceDocumentId",metadata->>$3 AS anchor FROM source_documents
      WHERE source_url=$1 AND content_sha256=$2
    `,[preview.durableSource.sourceUrl,preview.durableSource.contentSha256,key]);
    const prior=(await lookup()).rows;
    if(prior.length>1)throw Error('Source identity is not canonical');
    const previous=prior[0]?.anchor;
    type Receipt={schemaVersion:string;candidateSha256:string;reviewSha256:string;evidenceItemIds:string[];
      sourceUrl:string;sourceSha256:string;mode:'disposable_fixture';review:MemberEvidenceReview};
    let receipt:Receipt|undefined;
    if(previous){
      if(!shape.test(previous))throw Error('Invalid prior review receipt link');
      const {rows}=await client.query<{body:Buffer;mediaType:string}>(`
        SELECT body,media_type AS "mediaType" FROM evidence_content_blobs WHERE sha256=$1
      `,[previous]);
      const row=rows[0];
      if(rows.length!==1||!row||row.mediaType!==REVIEW_TYPE||digest(row.body.toString('utf8'))!==previous)
        throw Error('Prior immutable review receipt did not verify');
      receipt=JSON.parse(row.body.toString('utf8')) as Receipt;
      if(receipt.schemaVersion!=='2027-member-evidence-reviewed-fixture-v1'||receipt.mode!=='disposable_fixture'||
        receipt.reviewSha256!==scope.exactReviewSha256||reviewed2027MemberEvidenceDigest(receipt.review)!==scope.exactReviewSha256||
        receipt.candidateSha256!==review.candidateSha256||
        receipt.sourceUrl!==preview.durableSource.sourceUrl||receipt.sourceSha256!==preview.durableSource.contentSha256||
        !Array.isArray(receipt.evidenceItemIds)||receipt.evidenceItemIds.length!==preview.drafts.length)
        throw Error('A different review is already recorded for this candidate; correction needs an explicit path');
    }
    const existing=await client.query<{id:string}>(`
      SELECT ei.id::text FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
      WHERE sd.source_url=$1 AND sd.content_sha256=$2 AND ei.membership_id=$3::uuid LIMIT 1001
    `,[preview.durableSource.sourceUrl,preview.durableSource.contentSha256,preview.drafts[0].target?.membershipId]);
    if(existing.rows.length>1000)throw Error('Oversize existing source/membership readback');
    const known=new Set(existing.rows.map(row=>row.id));
    const saved=receipt
      ? {sourceDocumentId:prior[0].sourceDocumentId,evidenceItemIds:receipt.evidenceItemIds,
        inserted:0,reused:receipt.evidenceItemIds.length,unresolvedTargets:[]}
      : await persistDurableEvidenceInTransaction(client,preview.durableSource,preview.drafts);
    if(saved.unresolvedTargets.length||saved.evidenceItemIds.length!==preview.drafts.length||
        new Set(saved.evidenceItemIds).size!==saved.evidenceItemIds.length||
        saved.evidenceItemIds.filter(id=>!known.has(id)).length!==saved.inserted||
        (receipt&&canonicalJson(receipt.evidenceItemIds)!==canonicalJson(saved.evidenceItemIds)))
      throw Error('Canonical member-evidence write or exact retry changed scope');
    const {rows}=await client.query<{id:string;billId:string|null;membershipId:string;kind:string;stance:string|null;
      createdAt:Date; fetchedAt:Date; publishedAt:Date|null;metadata:Record<string,unknown>}>(`
      SELECT ei.id::text,ei.bill_id::text AS "billId",ei.membership_id::text AS "membershipId",ei.evidence_kind AS kind,
        ei.stance,ei.created_at AS "createdAt",sd.fetched_at AS "fetchedAt",ei.published_at AS "publishedAt",ei.metadata
      FROM evidence_items ei JOIN source_documents sd ON sd.id=ei.source_document_id
      WHERE ei.source_document_id=$1::uuid AND ei.id=ANY($2::uuid[])
    `,[saved.sourceDocumentId,saved.evidenceItemIds]);
    const matched=new Map(rows.map(row=>[row.id,row]));
    if(matched.size!==saved.evidenceItemIds.length||preview.drafts.some((draft,i)=>{
      const row=matched.get(saved.evidenceItemIds[i]);
      return !row||row.billId!==(draft.target?.billId??null)||row.membershipId!==draft.target?.membershipId||
        row.kind!==draft.kind||row.stance!==(draft.stance??null)||
        row.metadata.quickEvidenceCandidate!==draft.metadata?.quickEvidenceCandidate||
        row.metadata.mechanicallyActionable!==false||!Number.isFinite(row.createdAt.getTime())||
        row.createdAt.getTime()>scopeProof.startedAt.getTime()||
        row.publishedAt?.getTime()!==Date.parse(draft.publishedAt??'')||
        row.fetchedAt.getTime()>Date.parse(preview.durableSource.fetchedAt??'')||
        (!known.has(row.id) && (row.createdAt.getTime()!==scopeProof.startedAt.getTime() ||
          row.metadata.candidateSha256!==review.candidateSha256));
    }))throw Error('Canonical member-evidence readback did not preserve scope and independent clocks');

    const reviewReceiptSha256=previous??await storeBlob(client,Buffer.from(canonicalJson({
      schemaVersion:'2027-member-evidence-reviewed-fixture-v1',mode:'disposable_fixture',
      candidateSha256:review.candidateSha256,reviewSha256:scope.exactReviewSha256,review:acceptedReview,
      sourceUrl:preview.durableSource.sourceUrl,sourceSha256:preview.durableSource.contentSha256,
      evidenceItemIds:saved.evidenceItemIds,
    })),REVIEW_TYPE,true);
    if(!previous){
      const bound=await client.query(`
        UPDATE source_documents SET metadata=metadata||jsonb_build_object($2::text,$3::text)
        WHERE id=$1::uuid AND NOT metadata ? $2
      `,[saved.sourceDocumentId,key,reviewReceiptSha256]);
      if(bound.rowCount!==1)throw Error('Review receipt binding changed concurrently');
    }
    if((await lookup()).rows[0]?.anchor!==reviewReceiptSha256)throw Error('Review receipt readback mismatch');
    const clockReadback=await client.query<{at:Date}>('SELECT accepted_at AS at FROM evidence_content_blobs WHERE sha256=$1',[reviewReceiptSha256]);
    const acceptedAt=clockReadback.rows[0]?.at;
    if(clockReadback.rows.length!==1||!acceptedAt||!Number.isFinite(acceptedAt.getTime())||
        (previous ? acceptedAt.getTime()>scopeProof.startedAt.getTime() : acceptedAt.getTime()!==scopeProof.startedAt.getTime()))
      throw Error('Review receipt acceptance must use the actual recording transaction clock');
    await client.query('COMMIT');
    return {mode:'disposable_fixture_only' as const, productionWriteAllowed:false as const,
      reviewReceiptSha256, acceptedAt:acceptedAt.toISOString(), inserted:saved.inserted,reused:saved.reused,
      evidenceItemIds:saved.evidenceItemIds, held:preview.held};
  }catch(error){await client.query('ROLLBACK');throw error;}
  finally{client.release();}
}
