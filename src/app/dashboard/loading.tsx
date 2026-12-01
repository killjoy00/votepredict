import styles from './command-center.module.css';

export default function DashboardLoading() {
  return <main className={styles.shell} aria-busy="true"><p role="status" className={styles.empty}>Loading stored legislative records…</p></main>;
}
