\set ON_ERROR_STOP on
-- Scratch database only. Never install this as an application migration.
DO $$ BEGIN
 IF current_database() <> 'votepredict_texas_rehearsal' THEN
  RAISE EXCEPTION 'Dedicated disposable rehearsal database required';
 END IF;
END $$;
CREATE SCHEMA tx_review;
REVOKE ALL ON SCHEMA tx_review FROM PUBLIC;
SET search_path=tx_review,pg_catalog;
CREATE TABLE snapshot (
 snapshot_sha text PRIMARY KEY CHECK(snapshot_sha ~ '^[a-f0-9]{64}$'),
 jurisdiction text NOT NULL CHECK(jurisdiction='us-tx'),
 session_key text NOT NULL CHECK(session_key='90r'),
 identity_sha text NOT NULL CHECK(identity_sha ~ '^[a-f0-9]{64}$'),
 finance_sha text NOT NULL CHECK(finance_sha ~ '^[a-f0-9]{64}$'),
 model_eligible boolean NOT NULL CHECK(NOT model_eligible)
);
CREATE TABLE profile (
 snapshot_sha text REFERENCES snapshot NOT NULL,
 seat_key text NOT NULL CHECK(seat_key ~ '^us-tx:90r:(house|senate):[1-9][0-9]*$'),
 lrl_id integer NOT NULL CHECK(lrl_id>0),
 chamber text NOT NULL CHECK(chamber IN ('house','senate')),
 district integer NOT NULL,
 party text NOT NULL CHECK(party IN ('DEM','REP')),
 source_sha text NOT NULL CHECK(source_sha ~ '^[a-f0-9]{64}$'),
 qualification_hold text,
 qualified_on date CHECK(qualified_on IS NULL),
 sworn_on date CHECK(sworn_on IS NULL),
 model_eligible boolean NOT NULL CHECK(NOT model_eligible),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 PRIMARY KEY(snapshot_sha,seat_key), UNIQUE(snapshot_sha,lrl_id),
 CHECK(seat_key='us-tx:90r:'||chamber||':'||district),
 CHECK((chamber='house' AND district BETWEEN 1 AND 150) OR (chamber='senate' AND district BETWEEN 1 AND 31)),
 CHECK(qualification_hold IS NOT DISTINCT FROM CASE seat_key WHEN 'us-tx:90r:house:61' THEN 'certificate_withheld_pending_recount' WHEN 'us-tx:90r:house:93' THEN 'eligibility_and_sworn_status_hold' ELSE NULL END)
);
CREATE TABLE service_term (
 snapshot_sha text NOT NULL, seat_key text NOT NULL,
 term_ordinal integer NOT NULL CHECK(term_ordinal>0),
 payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 PRIMARY KEY(snapshot_sha,seat_key,term_ordinal),
 FOREIGN KEY(snapshot_sha,seat_key) REFERENCES profile
);
CREATE TABLE account (
 snapshot_sha text NOT NULL, filer_id text NOT NULL CHECK(filer_id ~ '^[0-9]{8}$'),
 seat_key text NOT NULL,
 relationship text NOT NULL CHECK(relationship IN ('direct_candidate_or_officeholder','associated_specific_purpose_committee_separate')),
 indexed_reports integer NOT NULL CHECK(indexed_reports>=0),payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_sha,filer_id), UNIQUE(snapshot_sha,filer_id,seat_key,relationship),
 FOREIGN KEY(snapshot_sha,seat_key) REFERENCES profile
);
CREATE TABLE report (
 snapshot_sha text NOT NULL,report_id text NOT NULL CHECK(report_id ~ '^[0-9]+$'),
 filer_id text NOT NULL, seat_key text NOT NULL, relationship text NOT NULL,
 filed_on date, correction boolean NOT NULL, superseded boolean NOT NULL,
 contributions integer NOT NULL CHECK(contributions>=0),
 expenditures integer NOT NULL CHECK(expenditures>=0),
 loans integer NOT NULL CHECK(loans>=0),payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_sha,report_id),
 UNIQUE(snapshot_sha,report_id,filer_id),
 UNIQUE(snapshot_sha,report_id,filer_id,seat_key,relationship),
 FOREIGN KEY(snapshot_sha,filer_id,seat_key,relationship) REFERENCES account(snapshot_sha,filer_id,seat_key,relationship)
);
CREATE TABLE detail_member (
 snapshot_sha text REFERENCES snapshot NOT NULL,
 member_name text NOT NULL, member_sha text NOT NULL CHECK(member_sha ~ '^[a-f0-9]{64}$'),
 archive_sha text NOT NULL CHECK(archive_sha ~ '^[a-f0-9]{64}$'), bytes bigint NOT NULL CHECK(bytes>0),
 kind text NOT NULL CHECK(kind IN ('contribution','expenditure','loan')),
 period text NOT NULL CHECK(period IN ('2019-2024','2025-2026')),
 PRIMARY KEY(snapshot_sha,member_name), UNIQUE(snapshot_sha,member_name,kind),
 UNIQUE(snapshot_sha,kind,period)
);
CREATE TABLE detail_row (
 snapshot_sha text NOT NULL, source_member text NOT NULL, source_line bigint NOT NULL CHECK(source_line>0),
 member_name text NOT NULL, report_id text NOT NULL, filer_id text NOT NULL,seat_key text NOT NULL,relationship text NOT NULL,
 kind text NOT NULL, transaction_id text NOT NULL CHECK(transaction_id ~ '^[0-9]+$'),
 raw_row_sha text NOT NULL CHECK(raw_row_sha ~ '^[a-f0-9]{64}$'),
 PRIMARY KEY(snapshot_sha,source_member,source_line),
 FOREIGN KEY(snapshot_sha,member_name,kind) REFERENCES detail_member(snapshot_sha,member_name,kind),
 FOREIGN KEY(snapshot_sha,report_id,filer_id,seat_key,relationship) REFERENCES report(snapshot_sha,report_id,filer_id,seat_key,relationship)
);
CREATE INDEX detail_report ON detail_row(snapshot_sha,report_id);
CREATE INDEX detail_logical ON detail_row(snapshot_sha,kind,report_id,filer_id,transaction_id);
CREATE TABLE amendment_exception (
 snapshot_sha text NOT NULL,report_id text NOT NULL,
 disposition text NOT NULL CHECK(disposition IN ('supported_direct_relationship','chain_membership_only','unresolved')),
 payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_sha,report_id), FOREIGN KEY(snapshot_sha,report_id) REFERENCES report
);
CREATE TABLE reconstructed_link (
 snapshot_sha text NOT NULL, predecessor_id text NOT NULL, correction_id text NOT NULL, filer_id text NOT NULL,
 evidence_sha text NOT NULL CHECK(evidence_sha ~ '^[a-f0-9]{64}$'),
 classification text NOT NULL CHECK(classification='affidavit_supported_not_numeric_predecessor'),
 payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_sha,predecessor_id,correction_id),
 CHECK(predecessor_id<>correction_id),
 FOREIGN KEY(snapshot_sha,predecessor_id,filer_id) REFERENCES report(snapshot_sha,report_id,filer_id),
 FOREIGN KEY(snapshot_sha,correction_id,filer_id) REFERENCES report(snapshot_sha,report_id,filer_id)
);
CREATE TABLE chain_group (
 snapshot_sha text NOT NULL,group_sha text NOT NULL CHECK(group_sha ~ '^[a-f0-9]{64}$'),current_report_id text NOT NULL,
 disposition text NOT NULL CHECK(disposition='membership_only_not_immediate_predecessor'), payload jsonb NOT NULL,
 PRIMARY KEY(snapshot_sha,group_sha),
 FOREIGN KEY(snapshot_sha,current_report_id) REFERENCES report
);
CREATE TABLE chain_member (
 snapshot_sha text NOT NULL,group_sha text NOT NULL,report_id text NOT NULL,
 PRIMARY KEY(snapshot_sha,group_sha,report_id),
 FOREIGN KEY(snapshot_sha,group_sha) REFERENCES chain_group,
 FOREIGN KEY(snapshot_sha,report_id) REFERENCES report
);
CREATE FUNCTION verify_snapshot(s text) RETURNS jsonb LANGUAGE plpgsql SET search_path=tx_review,pg_catalog AS $$
DECLARE n jsonb;
BEGIN
 IF (SELECT count(*) FROM snapshot WHERE snapshot_sha=s)<>1 THEN RAISE EXCEPTION 'Missing snapshot'; END IF;
 IF EXISTS(SELECT 1 FROM account a LEFT JOIN (SELECT filer_id,count(*) n FROM report WHERE snapshot_sha=s GROUP BY filer_id) r USING(filer_id) WHERE a.snapshot_sha=s AND a.indexed_reports<>coalesce(r.n,0)) THEN RAISE EXCEPTION 'Account report denominator mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM report r LEFT JOIN (SELECT report_id,count(*) FILTER(WHERE kind='contribution') c,count(*) FILTER(WHERE kind='expenditure') e,count(*) FILTER(WHERE kind='loan') l FROM detail_row WHERE snapshot_sha=s GROUP BY report_id) d USING(report_id) WHERE r.snapshot_sha=s AND (r.contributions,r.expenditures,r.loans)<>(coalesce(d.c,0),coalesce(d.e,0),coalesce(d.l,0))) THEN RAISE EXCEPTION 'Report detail denominator mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM reconstructed_link l JOIN report p ON (p.snapshot_sha,p.report_id)=(l.snapshot_sha,l.predecessor_id) JOIN report c ON (c.snapshot_sha,c.report_id)=(l.snapshot_sha,l.correction_id) WHERE l.snapshot_sha=s AND (NOT p.superseded OR NOT c.correction OR p.filed_on IS NULL OR c.filed_on IS NULL OR p.filed_on>c.filed_on)) THEN RAISE EXCEPTION 'Unsupported amendment direction'; END IF;
 IF EXISTS(WITH RECURSIVE walk(start_id,end_id,path,cycle) AS (
   SELECT predecessor_id,correction_id,ARRAY[predecessor_id,correction_id],false FROM reconstructed_link WHERE snapshot_sha=s
   UNION ALL SELECT w.start_id,l.correction_id,w.path||l.correction_id,l.correction_id=ANY(w.path) FROM walk w JOIN reconstructed_link l ON l.snapshot_sha=s AND l.predecessor_id=w.end_id WHERE NOT w.cycle
 ) SELECT 1 FROM walk WHERE cycle) THEN RAISE EXCEPTION 'Amendment cycle'; END IF;
 IF EXISTS(SELECT 1 FROM chain_group g WHERE g.snapshot_sha=s AND (NOT EXISTS(SELECT 1 FROM chain_member m WHERE (m.snapshot_sha,m.group_sha,m.report_id)=(s,g.group_sha,g.current_report_id)) OR (SELECT count(*) FROM chain_member m WHERE (m.snapshot_sha,m.group_sha)=(s,g.group_sha))<2)) THEN RAISE EXCEPTION 'Chain membership incomplete'; END IF;
 IF EXISTS(SELECT 1 FROM chain_member m JOIN chain_group g USING(snapshot_sha,group_sha) JOIN report r ON (r.snapshot_sha,r.report_id)=(m.snapshot_sha,m.report_id) JOIN report c ON (c.snapshot_sha,c.report_id)=(g.snapshot_sha,g.current_report_id) WHERE m.snapshot_sha=s AND r.filer_id<>c.filer_id) THEN RAISE EXCEPTION 'Cross-account chain'; END IF;
 n=jsonb_build_object(
 'profiles',(SELECT count(*) FROM profile WHERE snapshot_sha=s),'terms',(SELECT count(*) FROM service_term WHERE snapshot_sha=s),
 'accounts',(SELECT count(*) FROM account WHERE snapshot_sha=s),'directAccounts',(SELECT count(*) FROM account WHERE snapshot_sha=s AND relationship='direct_candidate_or_officeholder'),
 'associatedAccounts',(SELECT count(*) FROM account WHERE snapshot_sha=s AND relationship='associated_specific_purpose_committee_separate'),
 'emptyAssociatedAccounts',(SELECT count(*) FROM account WHERE snapshot_sha=s AND relationship='associated_specific_purpose_committee_separate' AND indexed_reports=0),
 'reports',(SELECT count(*) FROM report WHERE snapshot_sha=s),'directReports',(SELECT count(*) FROM report WHERE snapshot_sha=s AND relationship='direct_candidate_or_officeholder'),
 'reportsWithDetails',(SELECT count(*) FROM report WHERE snapshot_sha=s AND contributions+expenditures+loans>0),
 'members',(SELECT count(*) FROM detail_member WHERE snapshot_sha=s),
 'physicalRows',(SELECT count(*) FROM detail_row WHERE snapshot_sha=s),
 'logicalLinks',(SELECT count(*) FROM (SELECT DISTINCT kind,report_id,filer_id,transaction_id FROM detail_row WHERE snapshot_sha=s) q),
 'repeatedGroups',(SELECT count(*) FROM (SELECT 1 FROM detail_row WHERE snapshot_sha=s GROUP BY kind,report_id,filer_id,transaction_id HAVING count(*)>1) q),
 'contributions',(SELECT count(*) FROM detail_row WHERE snapshot_sha=s AND kind='contribution'),
 'expenditures',(SELECT count(*) FROM detail_row WHERE snapshot_sha=s AND kind='expenditure'),
 'loans',(SELECT count(*) FROM detail_row WHERE snapshot_sha=s AND kind='loan'),
 'exceptions',(SELECT count(*) FROM amendment_exception WHERE snapshot_sha=s),
 'supported',(SELECT count(*) FROM amendment_exception WHERE snapshot_sha=s AND disposition='supported_direct_relationship'),
 'membershipOnly',(SELECT count(*) FROM amendment_exception WHERE snapshot_sha=s AND disposition='chain_membership_only'),
 'unresolved',(SELECT count(*) FROM amendment_exception WHERE snapshot_sha=s AND disposition='unresolved'),
 'links',(SELECT count(*) FROM reconstructed_link WHERE snapshot_sha=s),'chainGroups',(SELECT count(*) FROM chain_group WHERE snapshot_sha=s),
 'qualificationAdmitted',(SELECT count(*) FROM profile WHERE snapshot_sha=s AND (model_eligible OR qualified_on IS NOT NULL OR sworn_on IS NOT NULL)));
 RETURN n;
END $$;
-- Both the private CSV load and synthetic rehearsal use these exact tables and
-- the same fail-closed immutable insertion routine. The incoming tables are temporary.
CREATE FUNCTION prepare_incoming() RETURNS void LANGUAGE plpgsql SET search_path=tx_review,pg_catalog AS $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['snapshot','profile','service_term','account','report','detail_member','detail_row','amendment_exception','reconstructed_link','chain_group','chain_member'] LOOP
  EXECUTE format('CREATE TEMP TABLE %I (LIKE tx_review.%I INCLUDING ALL) ON COMMIT PRESERVE ROWS','in_'||t,t);
 END LOOP;
END $$;
CREATE FUNCTION admit_snapshot(s text,expected jsonb) RETURNS bigint LANGUAGE plpgsql SET search_path=tx_review,pg_catalog AS $$
DECLARE t text; changed bigint; total bigint=0; bad boolean; n bigint; m bigint;
BEGIN
 IF current_database()<>'votepredict_texas_rehearsal' THEN RAISE EXCEPTION 'Rehearsal only'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('tx-review-rehearsal'));
 FOREACH t IN ARRAY ARRAY['snapshot','profile','service_term','account','report','detail_member','detail_row','amendment_exception','reconstructed_link','chain_group','chain_member'] LOOP
  EXECUTE format('SELECT EXISTS(SELECT 1 FROM pg_temp.%I WHERE snapshot_sha<>$1)','in_'||t) INTO bad USING s;
  IF bad THEN RAISE EXCEPTION 'Mixed input snapshot'; END IF;
  EXECUTE format('INSERT INTO tx_review.%I SELECT * FROM pg_temp.%I ON CONFLICT DO NOTHING',t,'in_'||t);
  GET DIAGNOSTICS changed=ROW_COUNT;total=total+changed;
  EXECUTE format('SELECT EXISTS(SELECT * FROM pg_temp.%I EXCEPT SELECT * FROM tx_review.%I WHERE snapshot_sha=$1)','in_'||t,t) INTO bad USING s;
  IF bad THEN RAISE EXCEPTION 'Immutable input conflict: %',t; END IF;
  EXECUTE format('SELECT count(*) FROM pg_temp.%I','in_'||t) INTO n;
  EXECUTE format('SELECT count(*) FROM tx_review.%I WHERE snapshot_sha=$1',t) INTO m USING s;
  IF n<>m THEN RAISE EXCEPTION 'Exact input scope mismatch: %',t; END IF;
 END LOOP;
 IF verify_snapshot(s)<>expected THEN RAISE EXCEPTION 'Snapshot aggregate verification mismatch'; END IF;
 RETURN total;
END $$;
