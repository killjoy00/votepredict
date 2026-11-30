import Link from 'next/link';
import { countDirectoryScopes, directoryPage, directoryQuery, filterDirectory, parseDirectoryFilters, STATUS_LABELS, type DirectoryMembership, type DirectoryParams, type DirectoryStatus } from '@/legislators/directory';
import styles from './legislators.module.css';
import directoryStyles from './directory-history.module.css';

const path='/dashboard/legislators';

export function LegislatorDirectory({members,input}:{members:DirectoryMembership[];input:DirectoryParams}) {
  const filters=parseDirectoryFilters(input,members);
  const counts=countDirectoryScopes(members);
  const scopes:DirectoryStatus[]=['current','historical','future','non-current'];
  const chamberOptions=[...new Map(members.map(m=>[m.chamber_slug,m.chamber_name])).entries()];
  const partyOptions=[...new Set(members.map(m=>m.party))].sort();
  const sessionOptions=[...new Map(members.map(m=>[m.session_slug,m.session_name])).entries()];
  const result=directoryPage(filterDirectory(members,filters),filters.page);
  const membershipText=result.total===1?'membership':'memberships';

  return (
    <>
      <nav className={directoryStyles.scopes} aria-label="Directory scope">
        {[...scopes,'all'].map(scope=>(
          <Link key={scope} href={path+directoryQuery({...filters,scope,term:'all'},1)} aria-current={filters.scope===scope?'page':undefined} className={filters.scope===scope?directoryStyles.active:undefined}>
            <strong>{(scope==='all'?members.length:counts[scope as DirectoryStatus]).toLocaleString('en-US')}</strong>
            <span>{scope==='all'?'All stored memberships':STATUS_LABELS[scope as DirectoryStatus]}</span>
          </Link>
        ))}
      </nav>
      <p className={directoryStyles.note}>These counts are stored membership records, not unique people. Future-dated and non-current records are not a sworn-in roster; the separate 2027 preseason planning/archive dataset is not promoted to current membership here.</p>
      <form method="get" action={path} className={directoryStyles.filters} aria-label="Legislator filters">
        <input type="hidden" name="scope" value={filters.scope} />
        <label><span>Find a legislator</span><input name="q" type="search" maxLength={120} defaultValue={filters.q} placeholder="Name, district, party…" /></label>
        <label><span>Legislative term</span><select name="term" defaultValue={filters.term}>
          <option value="all">All terms</option>
          {sessionOptions.map(([slug,name])=><option key={slug} value={slug}>{name}</option>)}
        </select></label>
        <label><span>Chamber</span><select name="chamber" defaultValue={filters.chamber}>
          <option value="all">Both chambers</option>
          {chamberOptions.map(([slug,name])=><option key={slug} value={slug}>{name}</option>)}
        </select></label>
        <label><span>Party</span><select name="party" defaultValue={filters.party}>
          <option value="all">All parties</option>
          {partyOptions.map(p=><option key={p} value={p}>{p}</option>)}
        </select></label>
        <div className={directoryStyles.actions}><button type="submit">Apply filters</button><Link href={path+directoryQuery({scope:filters.scope,term:'all',chamber:'all',party:'all',q:'',page:1},1)}>Reset</Link></div>
      </form>
      <p className={directoryStyles.count}>{result.total?('Showing '+(result.offset+1)+'–'+(result.offset+result.rows.length)+' of '+result.total.toLocaleString('en-US')+' '+membershipText+' · '+result.people.toLocaleString('en-US')+' unique people across matching records'):'No stored memberships match these filters.'}</p>
      <section className={styles.directoryGrid} aria-label="Matching legislator memberships">
        {result.rows.map(member=>(
          <Link key={member.membership_id} href={'/dashboard/legislators/'+member.legislator_id} className={styles.memberCard}>
            <div className={styles.memberCardTopline}><span>{member.chamber_name}</span><span>{member.party}</span></div>
            <strong>{member.name}</strong>
            <p>{member.title} · District {member.district}</p>
            <p>{member.session_name} · {STATUS_LABELS[member.status]}</p>
            <span className={styles.openProfile}>Open person profile →</span>
          </Link>
        ))}
      </section>
      {result.total===0?<div className={styles.emptyState}><strong>No memberships match this scope.</strong><span>Try all terms or all stored memberships. Missing rows do not establish that a person did not serve or is not elected.</span></div>:null}
      <nav className={directoryStyles.pagination} aria-label="Directory pages">
        {result.page>1?<Link href={path+directoryQuery(filters,result.page-1)}>← Previous</Link>:<span>Previous</span>}
        <span>Page {result.page} of {result.pages}</span>
        {result.page<result.pages?<Link href={path+directoryQuery(filters,result.page+1)}>Next →</Link>:<span>Next</span>}
      </nav>
    </>
  );
}
