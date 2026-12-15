\set ON_ERROR_STOP on
SET search_path=tx_review,pg_catalog;
-- Synthetic IDs and payloads ONLY; exact frozen aggregate scale, not private data.
SELECT prepare_incoming();
INSERT INTO in_snapshot VALUES(repeat('a',64),'us-tx','90r',repeat('b',64),repeat('c',64),false);
INSERT INTO in_profile
SELECT repeat('a',64),'us-tx:90r:'||ch||':'||d,10000+i,ch,d,CASE WHEN i<=95 THEN 'DEM' ELSE 'REP' END,repeat('d',64),
 CASE WHEN ch='house' AND d=61 THEN 'certificate_withheld_pending_recount' WHEN ch='house' AND d=93 THEN 'eligibility_and_sworn_status_hold' END,NULL,NULL,false,'{}'::jsonb
FROM (SELECT i,CASE WHEN i<=150 THEN 'house' ELSE 'senate' END ch,CASE WHEN i<=150 THEN i ELSE i-150 END d FROM generate_series(1,181) i) a;
INSERT INTO in_service_term SELECT snapshot_sha,seat_key,t,'{}' FROM in_profile CROSS JOIN LATERAL generate_series(1,CASE WHEN lrl_id<=10020 THEN 5 ELSE 4 END)t;
INSERT INTO in_account
SELECT repeat('a',64),lpad(i::text,8,'0'),p.seat_key,CASE WHEN i<=182 THEN 'direct_candidate_or_officeholder' ELSE 'associated_specific_purpose_committee_separate' END,0,'{}' FROM generate_series(1,196)i JOIN in_profile p ON p.lrl_id=10000+CASE WHEN i<=181 THEN i ELSE i-181 END;
INSERT INTO in_report
SELECT a.snapshot_sha,lpad(i::text,9,'0'),a.filer_id,a.seat_key,a.relationship,date '2020-01-01'+i,false,false,0,0,0,'{}'
FROM generate_series(1,5401)i JOIN in_account a ON a.filer_id=lpad((CASE WHEN i<=5137 THEN (i-1)%182+1 WHEN i<=5257 THEN (i-5138)%5+183 ELSE (i-5258)%4+188 END)::text,8,'0');
UPDATE in_account a SET indexed_reports=(SELECT count(*) FROM in_report r WHERE r.filer_id=a.filer_id);
INSERT INTO in_detail_member SELECT repeat('a',64),k||'-'||p||'.jsonl.gz',repeat('e',64),repeat('f',64),1,k,p FROM unnest(ARRAY['contribution','expenditure','loan'])k CROSS JOIN unnest(ARRAY['2019-2024','2025-2026'])p;
CREATE TEMP TABLE detail_reports AS SELECT row_number() OVER (ORDER BY report_id)::integer AS idx,* FROM in_report WHERE report_id::integer<=5049 OR report_id::integer BETWEEN 5138 AND 5257;
CREATE UNIQUE INDEX ON detail_reports(idx);
INSERT INTO in_detail_row
SELECT r.snapshot_sha,k||'-synthetic.csv',n,k||'-'||CASE WHEN n%2=0 THEN '2019-2024' ELSE '2025-2026' END||'.jsonl.gz',r.report_id,r.filer_id,r.seat_key,r.relationship,k,logical_id::text,repeat('1',64)
FROM (SELECT k,n,CASE WHEN k='expenditure' AND n>318004 THEN CASE WHEN n<=320863 THEN n-318004 ELSE n-320863 END ELSE n END logical_id
FROM (VALUES('contribution',529494),('expenditure',320901),('loan',573)) q(k,c) CROSS JOIN LATERAL generate_series(1,c)n) t
JOIN detail_reports r ON r.idx=(logical_id-1)%5169+1;
UPDATE in_report r SET contributions=d.c,expenditures=d.e,loans=d.l FROM (SELECT report_id,count(*) FILTER(WHERE kind='contribution') c,count(*) FILTER(WHERE kind='expenditure') e,count(*) FILTER(WHERE kind='loan') l FROM in_detail_row GROUP BY report_id)d WHERE d.report_id=r.report_id;
INSERT INTO in_reconstructed_link SELECT p.snapshot_sha,p.report_id,c.report_id,p.filer_id,repeat('2',64),'affidavit_supported_not_numeric_predecessor','{}'
FROM (VALUES(1,183),(183,365),(2,184),(3,185),(4,186),(5,187),(6,188))q(p,c) JOIN in_report p ON p.report_id::integer=q.p JOIN in_report c ON c.report_id::integer=q.c;
UPDATE in_report SET superseded=true WHERE report_id IN (SELECT predecessor_id FROM in_reconstructed_link);
UPDATE in_report SET correction=true WHERE report_id IN (SELECT correction_id FROM in_reconstructed_link);
INSERT INTO in_amendment_exception SELECT repeat('a',64),r,'supported_direct_relationship','{}' FROM (SELECT predecessor_id r FROM in_reconstructed_link UNION SELECT correction_id FROM in_reconstructed_link)q;
INSERT INTO in_amendment_exception SELECT snapshot_sha,report_id,CASE WHEN n<=41 THEN 'chain_membership_only' ELSE 'unresolved' END,'{}' FROM (SELECT row_number() OVER(ORDER BY report_id) n,* FROM in_report WHERE report_id::integer BETWEEN 500 AND 576)q;
INSERT INTO in_chain_group SELECT repeat('a',64),encode(sha256(i::text::bytea),'hex'),lpad((i+182)::text,9,'0'),'membership_only_not_immediate_predecessor','{}' FROM generate_series(10,46)i;
INSERT INTO in_chain_member SELECT snapshot_sha,group_sha,current_report_id FROM in_chain_group UNION ALL SELECT snapshot_sha,group_sha,lpad((current_report_id::integer-182)::text,9,'0') FROM in_chain_group;
CREATE TEMP TABLE expected AS SELECT '{"profiles":181,"terms":744,"accounts":196,"directAccounts":182,"associatedAccounts":14,"emptyAssociatedAccounts":5,"reports":5401,"directReports":5137,"reportsWithDetails":5169,"members":6,"physicalRows":850968,"logicalLinks":848071,"repeatedGroups":2859,"contributions":529494,"expenditures":320901,"loans":573,"exceptions":90,"supported":13,"membershipOnly":41,"unresolved":36,"links":7,"chainGroups":37,"qualificationAdmitted":0}'::jsonb j;
BEGIN ISOLATION LEVEL SERIALIZABLE;
DO $$ BEGIN IF admit_snapshot(repeat('a',64),(SELECT j FROM expected))<=0 THEN RAISE EXCEPTION 'Initial insertion absent'; END IF; END $$;
COMMIT;
BEGIN ISOLATION LEVEL SERIALIZABLE;
DO $$ BEGIN IF admit_snapshot(repeat('a',64),(SELECT j FROM expected))<>0 THEN RAISE EXCEPTION 'Replay inserted rows'; END IF; END $$;
COMMIT;
-- Fail closed on conflicting existing source key; caught subtransaction rolls back.
DO $$ BEGIN
 UPDATE in_detail_row SET raw_row_sha=repeat('9',64) WHERE source_member='loan-synthetic.csv' AND source_line=1;
 BEGIN PERFORM admit_snapshot(repeat('a',64),(SELECT j FROM expected));RAISE EXCEPTION 'Conflict unexpectedly accepted'; EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Immutable input conflict:%' THEN RAISE; END IF; END;
 UPDATE in_detail_row SET raw_row_sha=repeat('1',64) WHERE source_member='loan-synthetic.csv' AND source_line=1;
END $$;
DO $$ BEGIN
 BEGIN UPDATE tx_review.profile SET model_eligible=true WHERE seat_key='us-tx:90r:house:61';RAISE EXCEPTION 'Qualification unexpectedly accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE tx_review.report SET seat_key='us-tx:90r:house:150' WHERE report_id='000000001';RAISE EXCEPTION 'Foreign account accepted'; EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 IF verify_snapshot(repeat('a',64))<>(SELECT j FROM expected) THEN RAISE EXCEPTION 'Final readback differs'; END IF;
END $$;
SELECT jsonb_build_object('syntheticRehearsal',true,'replayInserted',0,'conflictRejected',true,'crossAccountRejected',true,'qualificationRejected',true,'counts',verify_snapshot(repeat('a',64)));
