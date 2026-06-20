import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardList, Clock3, RefreshCw } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function DashboardPage() {
  const { user } = useAuth(); const [stats, setStats] = useState({ total: 0, dueToday: 0, overdue: 0, completed: 0, inProgress: 0 }); const [loading, setLoading] = useState(true);
  useEffect(() => { api('/dashboard').then((data) => setStats(data.stats)).finally(() => setLoading(false)); }, []);
  return <div className="page"><PageHeader eyebrow="Operations overview" title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}.`} description="A quick view of work moving across the warehouse." />{loading ? <div className="loading-state"><RefreshCw className="spin" />Loading dashboard…</div> : <><div className="stats-grid dashboard-stats"><StatCard icon={ClipboardList} label="Total tasks" value={stats.total} /><StatCard icon={Clock3} label="In progress" value={stats.inProgress} tone="amber" /><StatCard icon={CalendarDays} label="Due today" value={stats.dueToday} tone="blue" /><StatCard icon={AlertTriangle} label="Overdue" value={stats.overdue} tone="red" /><StatCard icon={CheckCircle2} label="Completed" value={stats.completed} tone="green" /></div><section className="dashboard-panel"><span className="eyebrow">Completion</span><strong>{stats.total ? Math.round((stats.completed / stats.total) * 100) : 0}%</strong><div className="progress"><span style={{ width: `${stats.total ? (stats.completed / stats.total) * 100 : 0}%` }} /></div><p>{stats.completed} of {stats.total} tasks completed.</p></section></>}</div>;
}
