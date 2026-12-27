import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { Pool } from 'pg';

const integrationUrl = process.env.VOTEPREDICT_INTEGRATION_DATABASE_URL;
const openingDay = new Date('2027-01-12T12:00:00Z');


function databaseUrl(base: string, database: string): string {
  const parsed = new URL(base);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

function runCleanMigrations(connectionString: string): void {
  const result = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/migrate.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: connectionString,
      DATABASE_URL_UNPOOLED: connectionString,
    },
    encoding: 'utf8',
  });
  assert.equal(
    result.status,
    0,
    `clean rehearsal migrations failed\nstdout:\n${result.stdout}\nstderr:\n${result.stderr}`,
  );
}

function lrlSearchHtml(): string {
  return [
    '<html><body>',
    ...Array.from({ length: 201 }, (_, index) => {
      const id = 900001 + index;
      return `<a href="/legdb/fulldetail?id=${id}">Synthetic Legislator ${index + 1}</a>`;
    }),
    '</body></html>',
  ].join('\n');
}

function lrlDetailHtml(id: number): string {
  const index = id - 900001;
  if (index < 0 || index >= 201) throw new Error(`Unexpected synthetic LRL id ${id}`);
  const house = index < 134;
  const seat = house ? `${Math.floor(index / 2) + 1}${index % 2 === 0 ? 'A' : 'B'}` : String(index - 133);
  return `<!doctype html><html><body>
    <h1>Synthetic Legislator ${index + 1} - Legislator Record</h1>
    <h2>95th Legislative Session (2027-2028)</h2>
    <p>Body</p><p>${house ? 'House' : 'Senate'}</p>
    <p>District</p><p>${seat}</p>
    <p>Party</p><p>${index % 2 === 0 ? 'Independent' : 'Republican'}</p>
    <p>Term of Office</p><p>01/04/2027 - 12/31/2028</p>
    <p>Oath Date</p><p>01/12/2027</p>
  </body></html>`;
}

function billSearchXml(body: 'House' | 'Senate', range: string): string {
  if (range !== '1-500') return '<?xml version="1.0"?><SEARCH_RESULTS></SEARCH_RESULTS>';
  const bills = body === 'House'
    ? [
        { type: 'HF', number: 1, description: 'Synthetic eligible bill.' },
        { type: 'HF', number: 2, description: 'Synthetic passage-blocked bill.' },
      ]
    : [
        { type: 'SF', number: 1, description: 'Synthetic Senate bill.' },
      ];
  return `<?xml version="1.0"?><SEARCH_RESULTS>${bills.map((bill) => `
    <BILL_RESULT>
      <FILE_TYPE>${bill.type}</FILE_TYPE>
      <FILE_NUMBER>${bill.number}</FILE_NUMBER>
      <STATUS_XML_URI>api.revisor.mn.gov/bills/v1/95/2027/0/${bill.type}/${bill.number}/</STATUS_XML_URI>
      <LATEST_TEXT_HTML_URI>www.revisor.mn.gov/bills/95/2027/0/${bill.type}/${bill.number}/latest/</LATEST_TEXT_HTML_URI>
      <DESCRIPTION>${bill.description}</DESCRIPTION>
    </BILL_RESULT>`).join('')}
  </SEARCH_RESULTS>`;
}

function statusXml(type: 'HF' | 'SF', number: number, hf1Engrossment = 0): string {
  const chamber = type === 'HF' ? 'HOUSE' : 'SENATE';
  const engrossed = type === 'HF' && (number !== 1 || hf1Engrossment >= 1);
  const passageObserved = type === 'HF' && number === 2;
  const padded = String(number).padStart(4, '0');
  return `<?xml version="1.0"?>
  <BILL>
    <FILE_TYPE>${type}</FILE_TYPE>
    <FILE_NUMBER>${number}</FILE_NUMBER>
    <TEXT_VERSION_LIST>
      <DOCUMENT>
        <HTML_URI>www.revisor.mn.gov/bills/95/${type}/${number}/versions/0/</HTML_URI>
        <DATE_INSERT>2027-01-11 08:00:00</DATE_INSERT>
        <DOCUMENT_NAME>2027.0-${type}${padded}-0</DOCUMENT_NAME>
        <DOCUMENT_TYPE>official</DOCUMENT_TYPE>
        <DOCUMENT_ENGROSSMENT>0</DOCUMENT_ENGROSSMENT>
      </DOCUMENT>
      ${engrossed ? `<DOCUMENT>
        <HTML_URI>www.revisor.mn.gov/bills/95/${type}/${number}/versions/1/</HTML_URI>
        <DATE_INSERT>2027-01-20 10:00:00</DATE_INSERT>
        <DOCUMENT_NAME>2027.0-${type}${padded}-1</DOCUMENT_NAME>
        <DOCUMENT_TYPE>official</DOCUMENT_TYPE>
        <DOCUMENT_ENGROSSMENT>1</DOCUMENT_ENGROSSMENT>
      </DOCUMENT>` : ''}
      ${type === 'HF' && number === 1 && hf1Engrossment >= 2 ? `<DOCUMENT>
        <HTML_URI>www.revisor.mn.gov/bills/95/HF/1/versions/2/</HTML_URI>
        <DATE_INSERT>2027-02-02 10:00:00</DATE_INSERT>
        <DOCUMENT_NAME>2027.0-HF0001-2</DOCUMENT_NAME>
        <DOCUMENT_TYPE>official</DOCUMENT_TYPE>
        <DOCUMENT_ENGROSSMENT>2</DOCUMENT_ENGROSSMENT>
      </DOCUMENT>` : ''}
    </TEXT_VERSION_LIST>
    <ACTIONS>
      <${chamber}>
        <ACTION>
          <ACTION_NUMBER>1</ACTION_NUMBER>
          <ACTION_TEXT>Introduction and first reading, referred to committee</ACTION_TEXT>
          <ACTION_DATE>2027-01-12 00:00:00</ACTION_DATE>
        </ACTION>
        ${passageObserved ? `<ACTION>
          <ACTION_NUMBER>9</ACTION_NUMBER>
          <ACTION_TEXT>Bill was passed as amended</ACTION_TEXT>
          <ACTION_DATE>2027-01-21 00:00:00</ACTION_DATE>
        </ACTION>` : ''}
      </${chamber}>
    </ACTIONS>
  </BILL>`;
}

function billTextHtml(identifier: string): string {
  const text = `${identifier} synthetic legislative text for a disposable Opening Day rehearsal. `.repeat(4);
  return `<html><body><main><div id="document"><p>${text}</p></div></main></body></html>`;
}

function installSyntheticMinnesotaSources(options: { missingSenateDetails: number; duplicateHouseDistrict?: boolean; wrongBillStatus?: boolean; hf1Engrossment?: number } = { missingSenateDetails: 0 }): () => void {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL | Request) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const url = new URL(href);

    if (url.hostname === 'www.lrl.mn.gov' && url.pathname === '/legdb/results') {
      return new Response(lrlSearchHtml(), { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (url.hostname === 'www.lrl.mn.gov' && /\/legdb\/fulldetail(?:\.aspx)?$/i.test(url.pathname)) {
      const id = Number(url.searchParams.get('ID') ?? url.searchParams.get('id'));
      const original = lrlDetailHtml(id);
      const html = options.duplicateHouseDistrict && id === 900002 ? original.replace('<p>1B</p>', '<p>1A</p>') : original;
      const detail = id >= 900001 + 201 - options.missingSenateDetails
        ? html.replace('95th Legislative Session (2027-2028)', '94th Legislative Session (2025-2026)')
        : html;
      return new Response(detail, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (url.hostname === 'www.revisor.mn.gov' && url.pathname === '/bills/status_result.php') {
      const body = url.searchParams.get('body');
      if (body !== 'House' && body !== 'Senate') throw new Error(`Unexpected Revisor body ${body}`);
      return new Response(billSearchXml(body, url.searchParams.get('bill') ?? ''), {
        status: 200,
        headers: { 'content-type': 'application/xml' },
      });
    }
    if (url.hostname === 'api.revisor.mn.gov') {
      const match = url.pathname.match(/\/HF\/(\d+)\/$/i) ?? url.pathname.match(/\/SF\/(\d+)\/$/i);
      const type = url.pathname.includes('/HF/') ? 'HF' : url.pathname.includes('/SF/') ? 'SF' : null;
      if (match && type) {
        const xml = options.wrongBillStatus && type === 'HF' && Number(match[1]) === 1
          ? statusXml('HF', 2) : statusXml(type, Number(match[1]), options.hf1Engrossment);
        return new Response(xml, {
          status: 200,
          headers: { 'content-type': 'application/xml' },
        });
      }
    }
    if (url.hostname === 'www.revisor.mn.gov') {
      const match = url.pathname.match(/\/bills\/95\/(HF|SF)\/(\d+)\/versions\/0\/$/i);
      if (match) {
        return new Response(billTextHtml(`${match[1].toUpperCase()}${Number(match[2])}`), {
          status: 200,
          headers: { 'content-type': 'text/html' },
        });
      }
    }
    throw new Error(`Unexpected network request during Opening Day rehearsal: ${href}`);
  }) as typeof fetch;
  return () => { globalThis.fetch = originalFetch; };
}

test('clean database rehearses 2027 session rollover, official-source bootstrap, and prospective cohort', { skip: !integrationUrl }, async () => {
  if (!['localhost', '127.0.0.1'].includes(new URL(integrationUrl!).hostname)) {
    throw new Error('Opening Day preseason rehearsal requires local disposable PostgreSQL');
  }

  const databaseName = `votepredict_preseason_${process.pid}_${Date.now()}`;
  const admin = new Pool({ connectionString: databaseUrl(integrationUrl!, 'postgres'), max: 1 });
  const rehearsalUrl = databaseUrl(integrationUrl!, databaseName);
  let appPool: Pool | undefined;
  const fixtureGlobal=globalThis as typeof globalThis & {votePredictPool?:Pool};
  const previousPool=fixtureGlobal.votePredictPool;
  const priorDatabaseUrl=process.env.DATABASE_URL;
  const priorUnpooledUrl=process.env.DATABASE_URL_UNPOOLED;
  let restoreFetch: (() => void) | undefined;

  try {
    await admin.query(`CREATE DATABASE "${databaseName}"`);
    runCleanMigrations(rehearsalUrl);

    process.env.DATABASE_URL = rehearsalUrl;
    process.env.DATABASE_URL_UNPOOLED = rehearsalUrl;
    const sourceFixture = { missingSenateDetails: 0, duplicateHouseDistrict: false, wrongBillStatus: false, hf1Engrossment: 0 };
    restoreFetch = installSyntheticMinnesotaSources(sourceFixture);

    // One explicitly owned pool is shared by relative and alias imports. Never
    // terminate another pool's idle backend during cleanup (that can raise an
    // uncaught pg error and conceal the actual assertion failure).
    appPool = new Pool({connectionString:rehearsalUrl});
    fixtureGlobal.votePredictPool=appPool;
    const dbModule = await import('../src/lib/db/index.js');
    assert.equal(dbModule.pool,appPool);
    const { ensureOpeningDaySessionMetadata, probeOpeningDaySources, runOpeningDayReadiness } = await import('../src/operations/opening-day-readiness.js');
    const { ingestLrlMembershipSession } = await import('../src/operations/lrl-membership-ingest.js');
    const { syncLiveRevisorUniverse } = await import('../src/operations/live-revisor-universe.js');
    const { syncLiveRevisorStatusBatch } = await import('../src/operations/live-revisor-status.js');
    const { backfillRevisorInitialTextBatch } = await import('../src/operations/revisor-initial-text-backfill.js');
    const { ensureProspectiveEvidenceForecasts } = await import('../src/operations/prospective-evidence.js');
    const { getMinnesotaHouseSession } = await import('../src/sources/minnesota/sessions.js');

    const prestart = await ensureOpeningDaySessionMetadata();
    assert.equal(prestart.slug, '2027-2028');
    assert.equal(prestart.isCurrent, false);

    await dbModule.pool.query(`
      INSERT INTO legislative_sessions (jurisdiction_id, slug, name, starts_on, ends_on, is_current)
      SELECT id, '2025-2026', '94th Legislature (2025-2026)', '2025-01-01', '2026-12-31', true
        FROM jurisdictions
       WHERE slug = 'us-mn'
      ON CONFLICT (jurisdiction_id, slug) DO UPDATE SET is_current = true
    `);

    const sourceReadiness = await probeOpeningDaySources(openingDay);
    assert.equal(sourceReadiness.readyForLiveBootstrap, true);
    assert.equal(sourceReadiness.failClosed, false);
    assert.equal(sourceReadiness.lrl.legislatorRefs, 201);
    assert.equal(sourceReadiness.revisor.houseBillsInFirst500, 2);
    assert.equal(sourceReadiness.revisor.senateBillsInFirst500, 1);

    const session = getMinnesotaHouseSession('2027-2028');
    const {OPENING_ROSTER_LEDGER_TYPE}=await import('../src/operations/2027-opening-roster-activation.js');
    // Synthetic official-source review, not a production approval or source.
    const syntheticProof=(url:string,on:string)=>({sourceUrl:url,sha256:createHash('sha256').update(url).digest('hex'),locator:'Synthetic fixture page',recordOn:on,observedOn:on});
    const ledger={schemaVersion:'2027-opening-roster-activation-v1',session:'2027-2028',observedOn:'2027-01-12',seats:Array.from({length:201},(_,index)=>({
      seat:index<134?'house:'+String(Math.floor(index/2)+1)+(index%2===0?'A':'B'):'senate:'+String(index-133),
      lrlId:String(900001+index),party:index%2===0?'I':'R',startsOn:'2027-01-04',endsOn:'2028-12-31',qualifiedOn:'2027-01-12',
      certification:syntheticProof('https://www.sos.mn.gov/synthetic-election','2026-12-08'),
      qualification:syntheticProof(index<134?'https://www.house.mn.gov/synthetic-oath':'https://www.senate.mn/synthetic-oath','2027-01-12'),
    }))};
    const approve=(value:unknown)=>{const body=Buffer.from(JSON.stringify(value));return {body,expectedSha256:createHash('sha256').update(body).digest('hex'),reviewReference:'https://github.com/killjoy00/votepredict/issues/1698#issuecomment-1'};};
    const approval=approve(ledger);
    const assertNoPartialRollover = async () => {
      const state = await dbModule.pool.query<{ slug: string; is_current: boolean; memberships: string }>(`
        SELECT s.slug, s.is_current, count(m.id)::text AS memberships
          FROM legislative_sessions s
          JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
          LEFT JOIN memberships m ON m.session_id = s.id
         WHERE s.slug IN ('2025-2026', '2027-2028')
         GROUP BY s.id ORDER BY s.slug
      `);
      assert.deepEqual(state.rows, [
        { slug: '2025-2026', is_current: true, memberships: '0' },
        { slug: '2027-2028', is_current: false, memberships: '0' },
      ]);
    };

    // Even after convening, the readiness probe only stages metadata.
    const readiness = await runOpeningDayReadiness(openingDay);
    assert.equal(readiness.sessionMetadata.isCurrent, false);
    assert.equal(readiness.sourceReadiness.readyForLiveBootstrap, true);
    await assertNoPartialRollover();

    // A plausible search result can hide missing current-session detail pages.
    sourceFixture.missingSenateDetails = 5;
    await assert.rejects(ingestLrlMembershipSession(session, openingDay), /implausible membership coverage: House=134, Senate=62/);
    await assertNoPartialRollover();
    sourceFixture.missingSenateDetails = 0;
    // A 201-person roster can still omit a seat or claim it twice.
    sourceFixture.duplicateHouseDistrict = true;
    await assert.rejects(ingestLrlMembershipSession(session, openingDay), /2027 opening roster integrity failed/);
    await assertNoPartialRollover();
    sourceFixture.duplicateHouseDistrict = false;

    await assert.rejects(ingestLrlMembershipSession(session,openingDay),/independently reviewed opening roster/i);
    await assertNoPartialRollover();
    await assert.rejects(ingestLrlMembershipSession(session,openingDay,{...approval,expectedSha256:'f'.repeat(64)}),/digest\/review binding/);
    await assertNoPartialRollover();
    const wrongIdentity=structuredClone(ledger);wrongIdentity.seats[0].lrlId='999999';
    await assert.rejects(ingestLrlMembershipSession(session,openingDay,approve(wrongIdentity)),/differs from independently reviewed/);
    await assertNoPartialRollover();
    const wrongParty=structuredClone(ledger);wrongParty.seats[0].party='R';
    await assert.rejects(ingestLrlMembershipSession(session,openingDay,approve(wrongParty)),/differs from independently reviewed/);
    await assertNoPartialRollover();
    const futureOath=structuredClone(ledger);futureOath.seats[0].qualifiedOn='2027-01-13';
    await assert.rejects(ingestLrlMembershipSession(session,openingDay,approve(futureOath)),/unqualified/);
    await assertNoPartialRollover();
    const unqualified=structuredClone(ledger);unqualified.seats[0].qualification.sourceUrl='https://example.org/claimed-oath';
    await assert.rejects(ingestLrlMembershipSession(session,openingDay,approve(unqualified)),/unqualified/);
    await assertNoPartialRollover();

    // Force a database error after at least one membership write. The rollover
    // and all membership writes must roll back together in the disposable DB.
    await dbModule.pool.query(`
      CREATE FUNCTION preseason_reject_membership() RETURNS trigger LANGUAGE plpgsql AS $preseason$
      BEGIN
        IF NEW.district = '2A' THEN RAISE EXCEPTION 'synthetic membership write failure'; END IF;
        RETURN NEW;
      END; $preseason$;
      CREATE TRIGGER preseason_reject_membership BEFORE INSERT ON memberships
      FOR EACH ROW EXECUTE FUNCTION preseason_reject_membership();
    `);
    try {
      await assert.rejects(ingestLrlMembershipSession(session, openingDay,approval), /synthetic membership write failure/);
      await assertNoPartialRollover();
    } finally {
      await dbModule.pool.query('DROP TRIGGER preseason_reject_membership ON memberships; DROP FUNCTION preseason_reject_membership()');
    }

    const roster = await ingestLrlMembershipSession(session, openingDay,approval);
    assert.deepEqual(roster, { session: '2027-2028', records: 201, house: 134, senate: 67 });
    const rolled = await ensureOpeningDaySessionMetadata();
    assert.equal(rolled.isCurrent, true);
    const currentSessions = await dbModule.pool.query<{ slug: string }>(`
      SELECT s.slug
        FROM legislative_sessions s
        JOIN jurisdictions j ON j.id = s.jurisdiction_id AND j.slug = 'us-mn'
       WHERE s.is_current = true
       ORDER BY s.slug
    `);
    assert.deepEqual(currentSessions.rows.map((row) => row.slug), ['2027-2028']);

    const storedLedger=(await appPool.query<{body:Buffer;media_type:string}>('SELECT body,media_type FROM evidence_content_blobs WHERE sha256=$1',[approval.expectedSha256])).rows;
    assert.equal(storedLedger.length,1);assert.equal(storedLedger[0].media_type,OPENING_ROSTER_LEDGER_TYPE);assert.deepEqual(storedLedger[0].body,approval.body);
    const rosterAgain = await ingestLrlMembershipSession(session, openingDay,approval);
    assert.deepEqual(rosterAgain, roster);
    // An out-of-order replay before term start must not deactivate the committed session.
    await assert.rejects(ingestLrlMembershipSession(session, new Date('2027-01-03T12:00:00Z'),approval),/outside legal term/);
    assert.equal((await ensureOpeningDaySessionMetadata()).isCurrent, true);

    const membershipCounts = await dbModule.pool.query<{ chamber: string; members: string }>(`
      SELECT c.slug AS chamber, count(*)::text AS members
        FROM memberships m
        JOIN legislative_sessions s ON s.id = m.session_id AND s.slug = '2027-2028'
        JOIN chambers c ON c.id = m.chamber_id
       GROUP BY c.slug
       ORDER BY c.slug
    `);
    assert.deepEqual(membershipCounts.rows, [
      { chamber: 'house', members: '134' },
      { chamber: 'senate', members: '67' },
    ]);

    const universe = await syncLiveRevisorUniverse();
    assert.equal(universe.discoveredBills, 3);
    assert.equal(universe.insertedBills, 3);
    assert.equal(universe.finalUniverse, false);
    const universeAgain = await syncLiveRevisorUniverse();
    assert.equal(universeAgain.insertedBills, 0);
    assert.equal(universeAgain.updatedBills, 3);

    // A wrong bill response is rejected, recorded as a failed attempt, and
    // does not keep an unattempted bill out of the next bounded batch.
    sourceFixture.wrongBillStatus = true;
    const rejected = await syncLiveRevisorStatusBatch(1);
    assert.equal(rejected.selected, 1);
    assert.equal(rejected.fetched, 0);
    assert.equal(rejected.failed, 1);
    assert.equal(rejected.failures[0].identifier, 'HF1');
    assert.match(rejected.failures[0].message, /does not identify the requested bill/);
    const rejectedState = await dbModule.pool.query<{ fetched: string|null; attempted: string|null; state: string|null }>(
      `SELECT metadata #>> '{revisorLiveStatus,fetchedAt}' AS fetched,
              metadata #>> '{revisorLiveStatusAttempt,attemptedAt}' AS attempted,
              metadata #>> '{revisorLiveStatusAttempt,state}' AS state FROM bills WHERE identifier='HF1'`);
    assert.equal(rejectedState.rows[0].fetched, null);
    assert.ok(rejectedState.rows[0].attempted);
    assert.equal(rejectedState.rows[0].state, 'failed');
    const healthy = await syncLiveRevisorStatusBatch(1);
    assert.equal(healthy.fetched, 1);
    assert.equal(healthy.failed, 0);
    sourceFixture.wrongBillStatus = false;
    const status = await syncLiveRevisorStatusBatch();
    assert.equal(status.selected, 3);
    assert.equal(status.fetched, 3);
    assert.equal(status.failed, 0);
    assert.equal(status.engrossedBills, 1);
    assert.equal(status.passageActionsObserved, 1);

    const firstBackfill = await backfillRevisorInitialTextBatch();
    assert.equal(firstBackfill.processed, 3);
    const secondBackfill = await backfillRevisorInitialTextBatch();
    assert.deepEqual(secondBackfill, { processed: 0, done: true });

    const billState = await dbModule.pool.query<{
      identifier: string;
      version_kind: string | null;
      passage_observed: string | null;
      outcome: string | null;
      initial_text_hash: string | null;
    }>(`
      SELECT b.identifier,
             b.metadata #>> '{revisorLiveStatus,currentVersionKind}' AS version_kind,
             b.metadata #>> '{revisorLiveStatus,passageActionObserved}' AS passage_observed,
             b.metadata #>> '{sourceChamberPassage,outcome}' AS outcome,
             bv.text_hash AS initial_text_hash
        FROM bills b
        JOIN legislative_sessions s ON s.id = b.session_id AND s.slug = '2027-2028'
        LEFT JOIN bill_versions bv
          ON bv.bill_id = b.id
         AND bv.version_key = b.metadata #>> '{revisorIntroduction,initialDocument,documentName}'
       ORDER BY b.identifier
    `);
    assert.deepEqual(billState.rows.map((row) => ({
      identifier: row.identifier,
      versionKind: row.version_kind,
      passageObserved: row.passage_observed,
      hasOutcome: row.outcome !== null,
      hasInitialTextHash: Boolean(row.initial_text_hash),
    })), [
      { identifier: 'HF1', versionKind: 'introduction', passageObserved: 'false', hasOutcome: false, hasInitialTextHash: true },
      { identifier: 'HF2', versionKind: 'engrossment', passageObserved: 'true', hasOutcome: false, hasInitialTextHash: true },
      { identifier: 'SF1', versionKind: 'introduction', passageObserved: 'false', hasOutcome: false, hasInitialTextHash: true },
    ]);

    const target = (await dbModule.pool.query<{id: string; session_id: string; originating_chamber_id: string; title: string}>(
      "SELECT id,session_id,originating_chamber_id,title FROM bills WHERE identifier='HF1' AND session_id=(SELECT id FROM legislative_sessions WHERE slug='2027-2028')"
    )).rows[0];
    const { forecastSourceChamberPassageAtIntroduction } = await import('../src/forecasting/introduction-runtime.js');
    const prevStage3Auth = process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
    delete process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
    await assert.rejects(
      forecastSourceChamberPassageAtIntroduction(target.id),
      /No frozen introduction model is available for Minnesota session 2027-2028/,
    );
    let introductionForecast: Awaited<ReturnType<typeof forecastSourceChamberPassageAtIntroduction>>;
    try {
      process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = 'true';
      introductionForecast = await forecastSourceChamberPassageAtIntroduction(target.id);
    } finally {
      if (prevStage3Auth === undefined) delete process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
      else process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = prevStage3Auth;
    }
    assert.equal(introductionForecast.targetKind,'source_chamber_passage');
    assert.equal(introductionForecast.asOfIntroduction,'2027-01-12');
    assert.equal(introductionForecast.model.targetSession,'2027-2028');
    assert.equal(introductionForecast.model.trainingBills,31010);
    assert.equal(introductionForecast.model.artifactSha256,'522e4f838b982145215e7cd759962bb57d26165857435c2c4690ced7b52dbe2d');
    assert.ok(introductionForecast.probability>=0.0025 && introductionForecast.probability<=0.35);
    assert.equal((await ensureProspectiveEvidenceForecasts()).seededForecasts, 0,
      'the separate introduction forecast does not enroll a pre-engrossment bill in the Quick cohort');

    sourceFixture.hf1Engrossment = 1;
    const firstEngrossment = await syncLiveRevisorStatusBatch();
    assert.equal(firstEngrossment.failed, 0);
    assert.equal(firstEngrossment.engrossedBills, 2);

    // A failed fresh observation must not seed a new forecast from an old
    // successful snapshot. After recovery the original valid bill is eligible.
    sourceFixture.wrongBillStatus = true;
    const failedRefresh = await syncLiveRevisorStatusBatch();
    assert.equal(failedRefresh.failed, 1);
    assert.equal((await ensureProspectiveEvidenceForecasts()).seededForecasts, 0);
    sourceFixture.wrongBillStatus = false;
    assert.equal((await syncLiveRevisorStatusBatch()).failed, 0);
    const seeded = await ensureProspectiveEvidenceForecasts();
    assert.equal(seeded.session, '2027-2028');
    assert.equal(seeded.seededForecasts, 1);
    assert.deepEqual(seeded.forecasts.map((row) => row.identifier), ['HF1']);
    const reseeded = await ensureProspectiveEvidenceForecasts();
    assert.equal(reseeded.seededForecasts, 0);

    const scheduled = await dbModule.pool.query<{
      identifier: string;
      enabled: boolean;
      cadence_hours: number;
      research_mode: string;
    }>(`
      SELECT b.identifier, fs.enabled, fs.cadence_hours, fs.research_mode
        FROM forecasts f
        JOIN forecast_schedules fs ON fs.forecast_id = f.id
        JOIN bills b ON b.id = f.bill_id
       WHERE f.owner_user_id = 'system:prospective-evidence-v1'
       ORDER BY b.identifier
    `);
    assert.deepEqual(scheduled.rows, [
      { identifier: 'HF1', enabled: true, cadence_hours: 24, research_mode: 'quick' },
    ]);

    // Continue in the SAME clean, migrated database. The historical analogy,
    // evidence and outcomes below are synthetic test records, not real votes.
    const db = dbModule.pool;
    const { executeQuickRuntimeForecast } = await import('../src/forecasting/quick-runtime.js');
    const { retainedTargetTextAsOf } = await import('../src/forecasting/runtime-bill-text.js');
    const { getQuickEvidenceProspectiveScorecard } = await import('../src/operations/quick-evidence-prospective-scorecard.js');
    const { resolveSafeForecastOutcome, listSafeOutcomeCandidates, ownerOperationsForecastOwner } = await import('../src/operations/safe-resolution.js');
    const { listResolutionQueue } = await import('../src/operations/resolution.js');
    const { getProspectiveServingResults } = await import('../src/operations/prospective-serving-results.js');
    const { capturePartyOnlyComparator, scorePartyOnlyComparator } = await import('../src/evaluation/party-only-prospective.js');
    const priorSession = (await db.query<{id: string}>("SELECT id FROM legislative_sessions WHERE slug='2025-2026'")).rows[0].id;
    const chamber = target.originating_chamber_id;
    const firstText = ('Section 1. School districts shall establish a teacher education grant program. ' +
      'The commissioner of education shall report on student instruction, school grants, and teacher training. ').repeat(4);
    const secondText = firstText + 'Section 2. Each school district shall publish an additional annual grant report.';
    const historical = (await db.query<{id: string}>(`
      INSERT INTO bills(session_id,originating_chamber_id,identifier,title,status)
      VALUES($1,$2,'HF9000',$3,'Passed') RETURNING id`, [priorSession,chamber,target.title])).rows[0].id;
    const priorVersion = (await db.query<{id: string}>(`
      INSERT INTO bill_versions(bill_id,version_key,published_at,text_url,raw_text)
      VALUES($1,'synthetic-prior','2026-03-01T10:00:00Z','https://fixture.invalid/prior',$2) RETURNING id`,
      [historical,firstText])).rows[0].id;
    const storeFixtureObservation = async (billId: string, versionId: string, versionKey: string,
      text: string, published: string, observed: string) => {
      const digest = createHash('sha256').update(text).digest('hex');
      const sourceUrl = 'https://fixture.invalid/text/' + versionKey;
      await db.query(`INSERT INTO evidence_content_blobs(sha256,body,media_type)
        VALUES($1,$2,'text/plain; charset=utf-8') ON CONFLICT(sha256) DO NOTHING`, [digest,Buffer.from(text)]);
      // Both clocks are explicitly synthetic in this disposable database.
      // Keep the migrated acceptance-clock constraint intact.
      await db.query(`INSERT INTO forecast_bill_text_observations(bill_id,bill_version_id,version_key,source_url,
        text_sha256,claimed_published_at,observed_at,accepted_at,title)
        VALUES($1,$2,$3,$4,$5,$6,$7,$7,$8)`, [billId,versionId,versionKey,sourceUrl,digest,published,observed,target.title]);
      return digest;
    };
    await storeFixtureObservation(historical,priorVersion,'synthetic-prior',firstText,
      '2026-03-01T10:00:00Z','2026-03-02T10:00:00Z');
    await db.query(`INSERT INTO memberships(session_id,chamber_id,legislator_id,district,party,title,starts_on,ends_on)
      SELECT $1,chamber_id,legislator_id,district,party,title,'2025-01-01','2026-12-31'
        FROM memberships WHERE session_id=$2 AND chamber_id=$3`, [priorSession,target.session_id,chamber]);
    const makeVote = async (sessionId: string, billId: string, key: string, occurredOn: string, yes: number) => {
      const sourceId = (await db.query<{id:string}>(`
        INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256)
        SELECT jurisdiction_id,$1,$2,'house_vote_detail',$3,$4::date + interval '18 hours',$5
          FROM legislative_sessions WHERE id=$1 RETURNING id`, [sessionId,chamber,'https://fixture.invalid/vote/'+key,
            occurredOn,createHash('sha256').update(key).digest('hex')])).rows[0].id;
      const eventId = (await db.query<{id:string}>(`
        INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,
          occurred_on,yea_count,nay_count,passed,is_passage)
        VALUES($1,$2,$3,$4,$5,'passage','Synthetic floor passage',$6,$7,$8,true,true) RETURNING id`,
        [sessionId,chamber,billId,sourceId,key,occurredOn,yes,134-yes])).rows[0].id;
      await db.query(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice)
        SELECT $1,m.id,l.name,l.normalized_name,CASE WHEN row_number() OVER(ORDER BY m.district,l.id) <= $4 THEN 'yea' ELSE 'nay' END
          FROM memberships m JOIN legislators l ON l.id=m.legislator_id
         WHERE m.session_id=$2 AND m.chamber_id=$3`, [eventId,sessionId,chamber,yes]);
      return eventId;
    };
    const historicalVote = await makeVote(priorSession,historical,'synthetic-2026-passage','2026-03-05',80);
    const currentVersion = async (ordinal: number) => {
      const key = '2027.0-HF0001-'+ordinal;
      const result = await db.query<{id:string;version_key:string}>(
        'SELECT id,version_key FROM bill_versions WHERE bill_id=$1 AND version_key=$2',[target.id,key]);
      assert.equal(result.rows.length,1);
      return result.rows[0];
    };
    const initialVersion = await currentVersion(0);
    const version1 = await currentVersion(1);
    const initialHash = billState.rows.find(row=>row.identifier==='HF1')!.initial_text_hash;
    const hash1 = await storeFixtureObservation(target.id,version1.id,version1.version_key,firstText,
      '2027-01-20T10:00:00Z','2027-01-20T12:00:00Z');
    const request = {
      forecastId: seeded.forecasts[0].forecastId, chamberId: chamber, chamberSlug:'house', chamberName:'House',
      subject:{kind:'bill' as const,billId:target.id,identifier:'HF1',title:target.title,sessionId:target.session_id,sessionSlug:'2027-2028'},
      researchMode:'quick' as const, asOf:'2027-02-01T12:00:00Z',
    };
    // The real Quick runtime uses retained text and dated historical support,
    // not stubbed probabilities or an external model/API.
    // All clocks below are explicitly synthetic. Avoid depending on the date CI runs.
    await db.query("UPDATE forecasts SET created_at='2027-01-20T12:00:00Z' WHERE id=$1",[request.forecastId]);
    const evidenceMember=(await db.query<{id:string}>('SELECT id FROM memberships WHERE session_id=$1 AND chamber_id=$2 ORDER BY district LIMIT 1',[target.session_id,chamber])).rows[0].id;
    const addEvidence=async (key:string,fetched:string,published:string,created:string)=>{
      const source=(await db.query<{id:string}>(`
        INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256)
        SELECT jurisdiction_id,$1,$2,'member_primary_article',$3,$4,$5 FROM legislative_sessions WHERE id=$1 RETURNING id`,
        [target.session_id,chamber,'https://fixture.invalid/evidence/'+key,fetched,createHash('sha256').update(key).digest('hex')])).rows[0].id;
      await db.query(`INSERT INTO evidence_items(source_document_id,bill_id,membership_id,evidence_kind,stance,claim,published_at,
        source_quality,relevance,freshness,extraction_method,confidence,metadata,created_at)
        VALUES($1,$2,$3,'direct_statement','supports',$4,$5,'member_primary','direct','current','synthetic',1,
          '{"quickEvidenceCandidate":true,"sourceVerified":true}'::jsonb,$6)`,[source,target.id,evidenceMember,key,published,created]);
    };
    await addEvidence('valid','2027-01-25T12:00:00Z','2027-01-24T12:00:00Z','2027-01-25T12:00:00Z');
    await addEvidence('late-publication','2027-01-25T12:00:00Z','2027-02-02T12:00:00Z','2027-01-25T12:00:00Z');
    await addEvidence('late-fetch','2027-02-02T12:00:00Z','2027-01-24T12:00:00Z','2027-01-25T12:00:00Z');
    await addEvidence('late-admission','2027-01-25T12:00:00Z','2027-01-24T12:00:00Z','2027-02-02T12:00:00Z');
    const addAmendment=async(key:string,fetched:string)=>{
      const source=(await db.query<{id:string}>(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256)
        SELECT jurisdiction_id,$1,$2,'house_vote_detail',$3,$4,$5 FROM legislative_sessions WHERE id=$1 RETURNING id`,
        [target.session_id,chamber,'https://fixture.invalid/amendment/'+key,fetched,createHash('sha256').update(key).digest('hex')])).rows[0].id;
      const event=(await db.query<{id:string}>(`INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,passed,is_passage)
        VALUES($1,$2,$3,$4,$5,'amendment','Synthetic amendment','2027-01-28',1,0,true,false) RETURNING id`,[target.session_id,chamber,target.id,source,key])).rows[0].id;
      await db.query(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice)
        SELECT $1,m.id,l.name,l.normalized_name,'yea' FROM memberships m JOIN legislators l ON l.id=m.legislator_id WHERE m.id=$2`,[event,evidenceMember]);
      return event;
    };
    const amendment=await addAmendment('timely-amendment','2027-01-29T12:00:00Z');
    await addAmendment('late-amendment','2027-02-02T12:00:00Z');
    await assert.rejects(
      () => executeQuickRuntimeForecast(request),
      /VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027/,
    );
    let first: Awaited<ReturnType<typeof executeQuickRuntimeForecast>>;
    try {
      process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = 'true';
      first = await executeQuickRuntimeForecast(request);
    } finally {
      if (prevStage3Auth === undefined) delete process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
      else process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = prevStage3Auth;
    }
    assert.equal(first.revisionNumber,1);
    assert.equal(first.modelVersion,'member-eb-v1.2-decay180');
    assert.equal(first.members.length,134);
    assert.ok(first.members.every(m=>typeof m.yesProbability==='number'));
    assert.ok(first.analogues.some(item=>item.voteEventId===historicalVote));
    const sealedRevision = async (revisionId:string) => {
      const revision = (await db.query(`
        SELECT r.*,m.manifest_json,m.manifest_sha256 FROM forecast_revisions r
        JOIN forecast_input_manifests m ON m.revision_id=r.id WHERE r.id=$1`,[revisionId])).rows[0];
      const members = (await db.query('SELECT * FROM forecast_member_predictions WHERE revision_id=$1 ORDER BY membership_id',[revisionId])).rows;
      assert.equal(members.length,134);
      assert.equal(createHash('sha256').update(revision.manifest_json).digest('hex'),revision.manifest_sha256);
      const capture = (await db.query<{status:string}>(`SELECT status FROM forecast_capture_attempts
        WHERE revision_id=$1 AND capture_kind='quick_evidence' ORDER BY sequence DESC LIMIT 1`,[revisionId])).rows[0];
      assert.equal(capture?.status,'completed');
      assert.ok(members.every(row=>row.context.some((item:Record<string,unknown>)=>item.kind==='quick_evidence_shadow')));
      return {revision,members};
    };
    const sealedFirst = await sealedRevision(first.revisionId);
    assert.equal(sealedFirst.revision.bill_version_id,version1.id);
    assert.equal(JSON.parse(sealedFirst.revision.manifest_json).target.textSha256,hash1);
    const evidenceShadow=(sealed:Awaited<ReturnType<typeof sealedRevision>>)=>sealed.members.find(row=>row.membership_id===evidenceMember).context.find((item:Record<string,unknown>)=>item.kind==='quick_evidence_shadow');
    assert.equal(evidenceShadow(sealedFirst).features.directSupport,1);
    assert.equal(evidenceShadow(sealedFirst).features.memberPrimaryItems,1);
    assert.equal(evidenceShadow(sealedFirst).features.priorSameBillAmendmentYes,1);
    const {verifyQuickEvidenceReceipt,createQuickEvidenceReceipt}=await import('../src/forecasting/quick-evidence-provenance.js');
    const receipt1=await verifyQuickEvidenceReceipt(db,first.revisionId,sealedFirst.members.map(row=>row.membership_id));
    const memberReceipt1=receipt1.payload.members.find(row=>row.membershipId===evidenceMember)!;
    assert.equal(memberReceipt1.byFeature.directSupport.length,1);
    assert.equal(memberReceipt1.byFeature.directSupport[0].sourceSha256,createHash('sha256').update('valid').digest('hex'));
    assert.equal(memberReceipt1.byFeature.priorSameBillAmendmentYes[0].voteEventId,amendment);
    assert.equal(memberReceipt1.byFeature.priorSameBillAmendmentYes[0].sourceSha256,createHash('sha256').update('timely-amendment').digest('hex'));
    assert.equal(Object.keys(memberReceipt1.byFeature).length,Object.keys(memberReceipt1.shadow.features).length);
    const altered=structuredClone(receipt1.payload);
    altered.members.find(row=>row.membershipId===evidenceMember)!.byFeature.directSupport[0].fetchedAt='2027-02-02T00:00:00Z';
    assert.throws(()=>createQuickEvidenceReceipt(altered),/late fetch cutoff/);
    await assert.rejects(db.query('UPDATE evidence_content_blobs SET media_type=media_type WHERE sha256=$1',[receipt1.sha256]),/append-only/);
    await assert.rejects(verifyQuickEvidenceReceipt(db,first.revisionId,[evidenceMember]),/denominator mismatch/);
    const comparatorFor=(revisionId:string,sealed:Awaited<ReturnType<typeof sealedRevision>>,capturedAt:string)=>capturePartyOnlyComparator({revisionId,manifestJson:sealed.revision.manifest_json,manifestSha256:sealed.revision.manifest_sha256,membershipIds:sealed.members.map(row=>row.membership_id),capturedAt});
    const firstComparator=comparatorFor(first.revisionId,sealedFirst,'2027-02-01T12:01:00Z');
    assert.equal(firstComparator.members.length,134);
    assert.equal(firstComparator.servesTraffic,false);
    assert.throws(()=>capturePartyOnlyComparator({revisionId:first.revisionId,manifestJson:sealedFirst.revision.manifest_json,manifestSha256:'bad',membershipIds:sealedFirst.members.map(row=>row.membership_id),capturedAt:'2027-02-01T12:01:00Z'}),/digest mismatch/);
    assert.equal(await ownerOperationsForecastOwner(request.forecastId,'fixture-owner'),'system:prospective-evidence-v1');
    assert.equal((await listResolutionQueue('fixture-owner')).length,0);
    assert.equal((await listResolutionQueue('fixture-owner',true)).find(row=>row.forecastId===request.forecastId)?.candidateVotes,0);
    assert.deepEqual(await listSafeOutcomeCandidates(request.forecastId,'system:prospective-evidence-v1'),[]);
    assert.deepEqual(await getProspectiveServingResults(),[]);
    assert.equal((await getQuickEvidenceProspectiveScorecard(db)).cohort.resolvedForecastsInScope,0);

    // Ingest a later official engrossment and retain distinct content.
    sourceFixture.hf1Engrossment = 2;
    assert.equal((await syncLiveRevisorStatusBatch()).failed,0);
    const version2 = await currentVersion(2);
    const hash2 = await storeFixtureObservation(target.id,version2.id,version2.version_key,secondText,
      '2027-02-02T10:00:00Z','2027-02-02T12:00:00Z');
    assert.notEqual(hash2,hash1);
    assert.equal((await retainedTargetTextAsOf(db,target.id,request.asOf))?.textSha256,hash1);
    try {
      process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = 'true';
      assert.deepEqual(await forecastSourceChamberPassageAtIntroduction(target.id),introductionForecast,
        'later engrossments must not change the introduction prediction or original model identity');
    } finally {
      if (prevStage3Auth === undefined) delete process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
      else process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = prevStage3Auth;
    }
    assert.equal((await db.query<{text_hash:string}>('SELECT text_hash FROM bill_versions WHERE id=$1',[initialVersion.id])).rows[0].text_hash,initialHash);
    assert.equal((await ensureProspectiveEvidenceForecasts()).seededForecasts,0);

    let second: Awaited<ReturnType<typeof executeQuickRuntimeForecast>>;
    try {
      process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = 'true';
      second = await executeQuickRuntimeForecast({...request,asOf:'2027-02-03T12:00:00Z'});
    } finally {
      if (prevStage3Auth === undefined) delete process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027;
      else process.env.VOTEPREDICT_AUTHORIZE_MN_STAGE3_2027 = prevStage3Auth;
    }
    assert.equal(second.revisionNumber,2);
    assert.equal(second.modelVersion,first.modelVersion);
    const sealedSecond = await sealedRevision(second.revisionId);
    assert.equal(sealedSecond.revision.bill_version_id,version2.id);
    assert.equal(JSON.parse(sealedSecond.revision.manifest_json).target.textSha256,hash2);
    assert.equal(evidenceShadow(sealedSecond).features.directSupport,4);
    assert.equal(evidenceShadow(sealedSecond).features.memberPrimaryItems,4);
    assert.equal(evidenceShadow(sealedSecond).features.priorSameBillAmendmentYes,2);
    const receipt2=await verifyQuickEvidenceReceipt(db,second.revisionId,sealedSecond.members.map(row=>row.membership_id));
    assert.notEqual(receipt2.sha256,receipt1.sha256);
    assert.equal(receipt2.payload.members.find(row=>row.membershipId===evidenceMember)!.byFeature.directSupport.length,4);
    assert.deepEqual(await verifyQuickEvidenceReceipt(db,first.revisionId,sealedFirst.members.map(row=>row.membership_id)),receipt1);
    const comparator=comparatorFor(second.revisionId,sealedSecond,'2027-02-03T12:01:00Z');
    assert.equal(comparator.members.length,134);
    assert.deepEqual(comparatorFor(first.revisionId,sealedFirst,'2027-02-01T12:01:00Z'),firstComparator);
    assert.deepEqual(await sealedRevision(first.revisionId),sealedFirst,
      'a later official version and revision must not rewrite the first revision, inputs or evidence');

    // Make a synthetic recorded final roll call only after the valid revisions.
    const owner='system:prospective-evidence-v1';
    const resolve=(voteEventId:string)=>resolveSafeForecastOutcome({forecastId:request.forecastId,ownerUserId:owner,voteEventId});
    await assert.rejects(resolve(historicalVote),/official matching passage/);
    await assert.rejects(resolve(amendment),/official matching passage/);
    // The database acceptance clock is real even when source/forecast dates
    // are synthetic. Keep the synthetic outcome strictly later on future CI
    // reruns too; do not override the production append-only clock.
    const laterDate=new Date(Math.max(Date.now(),receipt2.acceptedAt.getTime())+2*86400000).toISOString().slice(0,10);
    const outcomeOn=laterDate>'2027-02-05'?laterDate:'2027-02-05';
    // Exercise the actual reviewed canonical admission path against migrated
    // disposable PostgreSQL. All original bytes and clocks are synthetic.
    const {admitReviewed2027Passage,CANONICAL_VOTE_REVIEW_TYPE,classifyExactHousePassageResult}=await import('../src/operations/2027-canonical-vote-admission.js');
    const {reconcile2027VoteCandidate,VOTE_CANDIDATE_TYPE}=await import('../src/operations/2027-vote-intake.js');
    const {DAILY_COLLECTION_SOURCE_RECEIPT_TYPE}=await import('../src/operations/2027-daily-collection.js');
    const {canonicalJson}=await import('../src/evidence/canonical-json.js');
    const {normalizeMemberName,parseHouseVoteDetailHtml}=await import('../src/sources/minnesota/house-votes.js');
    const sourceClock=outcomeOn+'T20:00:00.000Z';
    const reviewClock=new Date(Date.parse(sourceClock)+60000).toISOString();
    const admissionClock=new Date(Date.parse(reviewClock)+60000);
    const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
    const seedBlob=async(body:string,mediaType:string,acceptedAt=sourceClock)=>{
      const digest=hash(body);
      await db.query('INSERT INTO evidence_content_blobs(sha256,body,media_type,accepted_at) VALUES($1,$2,$3,$4) ON CONFLICT(sha256) DO NOTHING',
        [digest,Buffer.from(body),mediaType,acceptedAt]);return digest;
    };
    const sourceUrl='https://www.house.mn.gov/Votes/Details?SessionKey=901&BillNumber=HF1';
    const seedReceipt=async(url:string,body:string,postBody?:string)=>{
      const responseBodySha256=await seedBlob(body,'application/octet-stream');
      const receipt={schemaVersion:'2027-source-observation-v1',session:'2027-2028',runId:'901:1',sourceKind:'house_vote',sourceUrl:url,httpStatus:200,
        mediaType:'text/html',observedAt:sourceClock,responseBodySha256,responseBodyBytes:Buffer.byteLength(body),
        ...(postBody?{requestMethod:'POST',requestBodySha256:hash(postBody)}:{})};
      return {receipt,sha256:await seedBlob(JSON.stringify(receipt),DAILY_COLLECTION_SOURCE_RECEIPT_TYPE)};
    };
    const discovery=[
      await seedReceipt('https://www.house.mn.gov/Votes','<a href="/Votes/Summary/901">2027 - 2028 Regular Session</a>'),
      await seedReceipt('https://www.house.mn.gov/Votes/Summary/901','<h1>2027 - 2028 Regular Session</h1>'),
      await seedReceipt('https://www.house.mn.gov/Votes/GetVoteSummary','[{"Number":"HF1"}]',JSON.stringify({SessionKey:901,sortOption:'BillNumber'})),
    ];
    const rosterRows=(await db.query<{membershipId:string;legislatorId:string;name:string;normalizedName:string;startsOn:string;endsOn:string}>(`
      SELECT m.id::text AS "membershipId",l.id::text AS "legislatorId",l.name,l.normalized_name AS "normalizedName",
      m.starts_on::text AS "startsOn",m.ends_on::text AS "endsOn"
      FROM memberships m JOIN legislators l ON l.id=m.legislator_id WHERE m.session_id=$1 AND m.chamber_id=$2 ORDER BY m.district,l.id`,[target.session_id,chamber])).rows;
    const choices=rosterRows.map((m,i)=>({membershipId:m.membershipId,legislatorId:m.legislatorId,sourceName:m.name,
      normalizedName:normalizeMemberName(m.name),sourceOrdinal:i,choice:i<78?'yea' as const:'nay' as const}));
    const named=(choice:'yea'|'nay',list=choices)=>list.filter(x=>x.choice===choice).map(x=>'<p>'+x.sourceName+'</p>').join('');
    const detail=(list=choices)=>'<html><p>HF1</p><p>Passage</p><p>78 YEA and 56 Nay</p><p>Date: '+outcomeOn.slice(5,7)+'/'+outcomeOn.slice(8)+'/'+outcomeOn.slice(0,4)+'</p><p>Journal Page 1</p><p>Those who voted in the affirmative were:</p>'+named('yea',list)+'<p>Those who voted in the negative were:</p>'+named('nay',list)+'</html>';
    const events=parseHouseVoteDetailHtml({html:detail(),sessionKey:'901',sourceUrl});
    assert.equal(events.length,1);
    const event=events[0],externalKey=event.externalKey;
    const candidate=reconcile2027VoteCandidate(event,{chamber:'house',roster:rosterRows,knownBills:new Map([['HF1',target.id]]),observedAt:sourceClock});
    assert.equal(candidate.rollReconciled,true);
    const candidateDoc=async(html:string)=>{
      const source=await seedReceipt(sourceUrl,html);
      return seedBlob(JSON.stringify({schemaVersion:'2027-vote-candidate-document-v1',session:'2027-2028',chamber:'house',
        sourceUrl,observedAt:sourceClock,sourceReceiptSha256:source.sha256,sourceBodySha256:source.receipt.responseBodySha256,
        discoveryReceiptSha256s:discovery.map(x=>x.sha256),parserVersion:'synthetic fixture',candidates:[candidate],
        canonicalWriteAllowed:false,automaticOutcomeEligible:false}),VOTE_CANDIDATE_TYPE);
    };
    const candidateSha256=await candidateDoc(detail());
    const question='The question was taken on the passage of the bill and the roll was called.';
    const resultText='The bill was passed, as amended, and its title agreed to.';
    const resultSourceUrl='https://www.house.mn.gov/cco/journals/2027-28/J'+outcomeOn.slice(5).replace('-','')+'001.htm';
    const journal=(day=outcomeOn,page=1,q=question,prefix='')=>{
      const label=new Intl.DateTimeFormat('en-US',{weekday:'long',month:'long',day:'numeric',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T00:00:00Z'));
      return '<html><p>Journal of the House - 1st Day - '+label+' - Top of Page '+page+'</p>'+prefix+'<p>H. F. No. 1, A bill for an act relating to a synthetic fixture.</p><p>The bill was read for the third time and placed upon its final passage.</p><p>'+q+' There were 78 yeas and 56 nays.</p><p>Those who voted in the affirmative were:</p>'+named('yea')+'<p>Those who voted in the negative were:</p>'+named('nay')+'<p>'+resultText+'</p></html>';
    };
    const seedJournal=async(html:string)=>{
      const digest=await seedBlob(html,'application/octet-stream');
      await db.query(`INSERT INTO source_documents(jurisdiction_id,session_id,chamber_id,source_kind,source_url,fetched_at,content_sha256,http_status)
        SELECT jurisdiction_id,$1,$2,'house_journal',$3,$4,$5,200 FROM legislative_sessions WHERE id=$1`,
        [target.session_id,chamber,resultSourceUrl,sourceClock,digest]);
      return digest;
    };
    const resultSourceSha256=await seedJournal(journal());
    const versionObservationId=(await db.query<{id:string}>('SELECT id::text FROM forecast_bill_text_observations WHERE bill_version_id=$1 AND text_sha256=$2',
      [version2.id,hash2])).rows[0].id;
    const passageReview={schemaVersion:'2027-canonical-passage-review-v1',session:'2027-2028',chamber:'house',reviewedAt:reviewClock,
      candidateSha256,candidateEventSha256:hash(canonicalJson(candidate)),externalKey,billIdentifier:'HF1',billId:target.id,
      billVersionId:version2.id,versionKey:version2.version_key,versionObservationId,versionTextSha256:hash2,occurredOn:outcomeOn,
      question,passed:true,resultText,resultSourceUrl,resultSourceSha256,questionLocator:'Synthetic journal question',resultLocator:'Synthetic journal result',
      choiceLocator:'Synthetic full named roll',choices};
    const reviewApproval=(value:unknown)=>{const body=Buffer.from(JSON.stringify(value));return {body,expectedSha256:hash(body),reviewReference:'https://github.com/killjoy00/votepredict/issues/1698#issuecomment-2'};};
    const approved=reviewApproval(passageReview);
    const noAdmission=async()=>{
      assert.equal((await db.query('SELECT id FROM vote_events WHERE session_id=$1 AND chamber_id=$2 AND external_key=$3',[target.session_id,chamber,externalKey])).rows.length,0);
      assert.equal((await db.query('SELECT id FROM forecast_resolutions WHERE forecast_id=$1',[request.forecastId])).rows.length,0);
    };
    await assert.rejects(admitReviewed2027Passage(db,{...approved,expectedSha256:'e'.repeat(64)},admissionClock),/exact independently reviewed/i);await noAdmission();
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,candidateEventSha256:'f'.repeat(64)}),admissionClock),/exact reviewed candidate/i);await noAdmission();
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,versionTextSha256:hash1}),admissionClock),/version observation unresolved/);await noAdmission();
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,resultText:'A different result.'}),admissionClock),/dated page, question, named roll and explicit result mismatch/);await noAdmission();
    const wrongChoice=structuredClone(passageReview);wrongChoice.choices[0].choice='nay';
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval(wrongChoice),admissionClock),/reviewed candidate roll/i);await noAdmission();
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,passed:false}),admissionClock),/dated page, question, named roll and explicit result mismatch/);await noAdmission();
    const yesterday=new Date(Date.parse(outcomeOn+'T00:00:00Z')-86400000).toISOString().slice(0,10);
    for(const wrongJournal of [
      journal(yesterday),
      journal(outcomeOn,2),
      journal(outcomeOn,1,'The question was taken on the repassage of the bill and the roll was called.','<p>'+question+'</p>'),
    ]){
      const wrongSha=await seedJournal(wrongJournal);
      await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,resultSourceSha256:wrongSha}),admissionClock),/House journal sitting date mismatch|dated page, question, named roll and explicit result mismatch/);
      await noAdmission();
    }
    const swapped=structuredClone(choices);
    swapped[0].choice='nay';swapped[78].choice='yea';
    const wrongRaw=await candidateDoc(detail(swapped));
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,candidateSha256:wrongRaw}),admissionClock),/Raw House detail event or named choices differ/);
    await noAdmission();
    const senateHeld={...passageReview,chamber:'senate',choices:choices.slice(0,67)};
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval(senateHeld),admissionClock),/Senate canonical admission held/);
    await noAdmission();
    for(const [sentence,kind,measure,expected] of [
      ['The bill was passed.','passage','bill',true],
      ['The bill was passed and its title agreed to.','passage','bill',true],
      ['The bill was passed, as amended, and its title agreed to.','passage','bill',true],
      ['The bill was repassed, as amended by the Senate, and its title agreed to.','repassage','bill',true],
      ['The bill was not passed.','passage','bill',false],
      ['The bill did not pass.','passage','bill',false],
      ['The bill was not repassed.','repassage','bill',false],
      ['The resolution was adopted.','passage','resolution',true],
      ['The resolution did not adopt.','passage','resolution',false],
      ['The bill was passed over.','passage','bill',undefined],
      ['The bill was not passed over.','passage','bill',undefined],
      ['The bill was passed to another committee.','passage','bill',undefined],
      ['The bill was passed provisionally.','passage','bill',undefined],
      ['The bill was passedx.','passage','bill',undefined],
      ['The bill was passed, pending reconsideration.','passage','bill',undefined],
      ['The bill was repassed.','passage','bill',undefined],
      ['The bill was passed.','repassage','bill',undefined],
      ['The bill was adopted.','passage','bill',undefined],
      ['The resolution was passed.','passage','resolution',undefined],
    ] as const)assert.equal(classifyExactHousePassageResult(sentence,kind,measure),expected,sentence);
    for(const nonDispositive of [
      'The bill was passed over.',
      'The bill was not passed over.',
      'The bill was passed to another committee.',
      'The bill was passed provisionally.',
      'The bill was passedx.',
      'The bill was passed, pending reconsideration.',
      'The bill was repassed.',
      'The bill was adopted.',
    ]){
      const badResult=await seedJournal(journal().replace(resultText,nonDispositive));
      await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,
        resultSourceSha256:badResult,resultText:nonDispositive,passed:!nonDispositive.includes(' not ')}),admissionClock),
        /dated page, question, named roll and explicit result mismatch/);
      await noAdmission();
    }
    const mismatchedReading=await seedJournal(journal().replace('its final passage.','its repassage.'));
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,resultSourceSha256:mismatchedReading}),admissionClock),
      /dated page, question, named roll and explicit result mismatch/);
    await noAdmission();
    const admitted=await admitReviewed2027Passage(db,approved,admissionClock);
    assert.equal(admitted.created,true);assert.equal(admitted.memberChoices,134);assert.equal(admitted.forecastsResolved,0);
    const outcome=admitted.voteEventId;
    const admissionRows=async()=>(await db.query('SELECT * FROM vote_events WHERE id=$1',[outcome])).rows;
    const admittedRows=await admissionRows();
    assert.equal((await admitReviewed2027Passage(db,approved,admissionClock)).created,false);
    assert.deepEqual(await admissionRows(),admittedRows);
    assert.equal((await db.query('SELECT media_type FROM evidence_content_blobs WHERE sha256=$1',[admitted.reviewSha256])).rows[0].media_type,CANONICAL_VOTE_REVIEW_TYPE);
    await assert.rejects(admitReviewed2027Passage(db,reviewApproval({...passageReview,questionLocator:'Different locator requiring review'}),admissionClock),/conflicting canonical vote/i);
    assert.deepEqual(await admissionRows(),admittedRows);
    assert.equal((await db.query('SELECT id FROM forecast_resolutions WHERE forecast_id=$1',[request.forecastId])).rows.length,0);
    const emptyForecast=(await db.query<{id:string}>(`
      INSERT INTO forecasts(owner_user_id,target_type,target_kind,bill_id,target_chamber_id,session_id,created_at)
      VALUES('fixture-owner','bill','house_floor_passage',$1,$2,$3,'2027-01-20T12:00:00Z') RETURNING id`,[target.id,chamber,target.session_id])).rows[0].id;
    assert.equal(await ownerOperationsForecastOwner(emptyForecast,'fixture-owner'),'fixture-owner');
    await assert.rejects(ownerOperationsForecastOwner(emptyForecast,'unrelated-owner'),/Forecast not found/);
    await assert.rejects(resolveSafeForecastOutcome({forecastId:emptyForecast,ownerUserId:'fixture-owner',voteEventId:outcome}),/No strictly pre-vote/);
    const wrongChamber=(await db.query<{id:string}>("SELECT id FROM chambers WHERE slug='senate'")).rows[0].id;
    const insertMismatch=async(key:string,sessionId:string,chamberId:string)=>(await db.query<{id:string}>(`
      INSERT INTO vote_events(session_id,chamber_id,bill_id,source_document_id,external_key,vote_kind,motion_text,occurred_on,yea_count,nay_count,passed,is_passage)
      SELECT $2,$3,bill_id,source_document_id,$4,'passage','Synthetic mismatched passage',$5::date,78,56,true,true FROM vote_events WHERE id=$1 RETURNING id`,[outcome,sessionId,chamberId,key,outcomeOn])).rows[0].id;
    const crossSession=await insertMismatch('wrong-session',priorSession,chamber);
    const crossChamber=await insertMismatch('wrong-chamber',target.session_id,wrongChamber);
    await assert.rejects(resolve(crossSession),/official matching passage/);
    await assert.rejects(resolve(crossChamber),/official matching passage/);
    await db.query('DELETE FROM vote_events WHERE id=ANY($1::uuid[])',[[crossSession,crossChamber]]);
    await assert.rejects(makeVote(target.session_id,target.id,externalKey,outcomeOn,78),/duplicate key/);
    const ambiguous=await makeVote(target.session_id,target.id,'synthetic-2027-ambiguous',outcomeOn,78);
    assert.equal((await listSafeOutcomeCandidates(request.forecastId,owner)).length,2);
    assert.equal((await listResolutionQueue('fixture-owner',true)).find(row=>row.forecastId===request.forecastId)?.candidateVotes,2);
    await assert.rejects(resolve(outcome),/Multiple official passage candidates/);
    assert.equal((await db.query('SELECT id FROM forecast_resolutions WHERE forecast_id=$1',[request.forecastId])).rows.length,0);
    // Only the disposable fixture removes its artificial ambiguity; real
    // canonical correction requires the independent review/admission owner.
    await db.query('DELETE FROM vote_events WHERE id=$1',[ambiguous]);
    assert.deepEqual((await listSafeOutcomeCandidates(request.forecastId,owner)).map(row=>row.id),[outcome]);
    await db.query(`INSERT INTO member_votes(vote_event_id,membership_id,source_member_name,normalized_member_name,choice) VALUES($1,$2,'Synthetic alias duplicate','synthetic alias duplicate','nay')`,[outcome,evidenceMember]);
    await assert.rejects(resolve(outcome),/Duplicate or mismatched member outcome/);
    assert.equal((await db.query('SELECT id FROM forecast_resolutions WHERE forecast_id=$1',[request.forecastId])).rows.length,0);
    await db.query("DELETE FROM member_votes WHERE vote_event_id=$1 AND normalized_member_name='synthetic alias duplicate'",[outcome]);
    await Promise.all([resolve(outcome),resolve(outcome)]);
    const readResolution=async()=>(await db.query('SELECT * FROM forecast_resolutions WHERE forecast_id=$1',[request.forecastId])).rows;
    const resolvedOnce=await readResolution();
    assert.equal(resolvedOnce.length,1);
    await resolve(outcome);
    assert.deepEqual(await readResolution(),resolvedOnce);
    await assert.rejects(resolve(historicalVote),/already linked/);
    assert.deepEqual(await readResolution(),resolvedOnce);
    assert.equal((await listResolutionQueue('fixture-owner',true)).some(row=>row.forecastId===request.forecastId),false);
    const servingResults=await getProspectiveServingResults();
    assert.equal(servingResults.length,1);
    assert.equal(servingResults[0].revisionId,second.revisionId);
    assert.equal(servingResults[0].memberResolved,134);
    const {createElement}=await import('react');
    const {renderToStaticMarkup}=await import('react-dom/server');
    const {ProspectiveServingResults}=await import('../src/app/dashboard/operations/prospective-serving-results.js');
    const markup=renderToStaticMarkup(createElement(ProspectiveServingResults,{rows:servingResults}));
    assert.match(markup,/134 scored/);
    assert.match(markup,/r2 · Quick/);
    assert.match(markup,/sealed primary experimental comparison/);
    const pairRows=(await db.query<{membership_id:string;choice:'yea'|'nay'}>(`SELECT membership_id::text,choice FROM member_votes WHERE vote_event_id=$1 AND choice IN ('yea','nay') ORDER BY membership_id`,[outcome])).rows;
    const pairs=pairRows.map(row=>({membershipId:row.membership_id,outcome:row.choice==='yea'?1 as const:0 as const}));
    const comparatorScore=scorePartyOnlyComparator(comparator,{revisionId:second.revisionId,occurredOn:outcomeOn,actualPassed:true,actualYes:78,pairs});
    assert.equal(comparatorScore.memberOutcomes,134);
    assert.throws(()=>scorePartyOnlyComparator(comparator,{revisionId:first.revisionId,occurredOn:outcomeOn,actualPassed:true,actualYes:78,pairs}),/lineage mismatch/);
    assert.throws(()=>scorePartyOnlyComparator(comparator,{revisionId:second.revisionId,occurredOn:'2027-02-03',actualPassed:true,actualYes:78,pairs}),/strictly before/);
    assert.throws(()=>scorePartyOnlyComparator(comparator,{revisionId:second.revisionId,occurredOn:outcomeOn,actualPassed:true,actualYes:78,pairs:[...pairs,pairs[0]]}),/Invalid paired/);
    const scorecard = await getQuickEvidenceProspectiveScorecard(db);
    assert.equal(scorecard.cohort.selectedStrictlyPreVoteCases,1);
    assert.equal(scorecard.minimums.memberOutcomes.observed,134);
    assert.equal(scorecard.minimums.membersWithAppliedDirectionalEvidence.observed,1);
    const repeatedScorecard=await getQuickEvidenceProspectiveScorecard(db);
    assert.deepEqual(repeatedScorecard.cohort,scorecard.cohort);
    assert.deepEqual(repeatedScorecard.minimums,scorecard.minimums);
    assert.equal(scorecard.primaryScoringAllowed,false);
    assert.equal(scorecard.metrics,null);
    assert.equal((await db.query<{enabled:boolean}>('SELECT enabled FROM forecast_schedules WHERE forecast_id=$1',[request.forecastId])).rows[0].enabled,false);
    assert.deepEqual(await sealedRevision(first.revisionId),sealedFirst);
    assert.deepEqual(await sealedRevision(second.revisionId),sealedSecond);
    assert.deepEqual(await verifyQuickEvidenceReceipt(db,first.revisionId,sealedFirst.members.map(row=>row.membership_id)),receipt1);
    assert.deepEqual(await verifyQuickEvidenceReceipt(db,second.revisionId,sealedSecond.members.map(row=>row.membership_id)),receipt2);

    assert.equal((await ensureProspectiveEvidenceForecasts()).seededForecasts,0);
    // Synthetic replay metrics only: no serving or primary protocol change.
    assert.equal((await getQuickEvidenceProspectiveScorecard(db,{revealMetrics:true})).metrics?.memberOutcomes,134);

    const lateServing=(await db.query<{id:string}>(`INSERT INTO forecast_revisions(forecast_id,revision_number,research_mode,model_version,generated_at,metadata)
      VALUES($1,999,'quick','member-eb-v1.2-decay180',$2::timestamptz-'1 day'::interval,'{}') RETURNING id::text`,
      [request.forecastId,outcomeOn+'T12:00:00Z'])).rows[0].id;
    assert.equal((await getProspectiveServingResults()).length,0);
    const lateManifestJson=JSON.stringify({fixture:'backdated late acceptance'});
    await db.query("INSERT INTO forecast_input_manifests(revision_id,schema_version,manifest_json,manifest_sha256,accepted_at) VALUES($1,'forecast-input-manifest-v1',$2,$3,$4)",[lateServing,lateManifestJson,hash(lateManifestJson),outcomeOn+'T00:00:00Z']);
    assert.equal((await getProspectiveServingResults()).length,0);

    const heldLate=await getQuickEvidenceProspectiveScorecard(db,{revealMetrics:true});
    assert.equal(heldLate.cohort.selectedStrictlyPreVoteCases,0);
    assert.equal(heldLate.cohort.exclusions[0]?.revisionId,lateServing);
    assert.equal(heldLate.metrics?.memberOutcomes,0);
  } finally {
    restoreFetch?.();
    try {
      await appPool?.end();
      // No forced termination or swallowed cleanup error. A leaked connection
      // is a test failure, not a reason to kill another pool's active session.
      await admin.query(`DROP DATABASE IF EXISTS "${databaseName}"`);
    } finally {
      if(previousPool)fixtureGlobal.votePredictPool=previousPool;
      else delete fixtureGlobal.votePredictPool;
      if(priorDatabaseUrl===undefined)delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL=priorDatabaseUrl;
      if(priorUnpooledUrl===undefined)delete process.env.DATABASE_URL_UNPOOLED;
      else process.env.DATABASE_URL_UNPOOLED=priorUnpooledUrl;
      await admin.end();
    }
  }
});
