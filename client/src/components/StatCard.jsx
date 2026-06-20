export default function StatCard({ icon: Icon, label, value, tone }) {
  return <article className={`stat-card ${tone || ''}`}><span className="stat-icon"><Icon size={19} /></span><div><strong>{value}</strong><span>{label}</span></div></article>;
}
