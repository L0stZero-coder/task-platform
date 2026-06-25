import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardList, Clock3, RefreshCw, ShieldAlert, TrendingUp, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import StatCard from '../components/StatCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { boardColumns } from './BoardPage.jsx';

const statusLabels = Object.fromEntries(boardColumns.map((column) => [column.id, column.title]));

function formatDate(value) {
  if (!value) return 'No due date';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function actionLabel(action) {
  return action.replaceAll('_', ' ').replaceAll('.', ' / ');
}

function Breakdown({ title, items, labels = {} }) {
  const max = Math.max(1, ...items.map((item) => item.total));
  return <section className="dashboard-card"><div className="dashboard-card-head"><span className="eyebrow">{title}</span></div><div className="breakdown-list">{items.map((item) => <article key={item.label || 'none'}><div><span>{labels[item.label] || item.label || 'Unassigned'}</span><b>{item.total}</b></div><div className="breakdown-track"><span style={{ width: `${(item.total / max) * 100}%` }} /></div></article>)}{!items.length && <p className="report-empty">No matching data yet.</p>}</div></section>;
}

export default function DashboardPage() {
  const { user, hasPermission } = useAuth();
  const { taskRevision } = useRealtime();
  const [dashboard, setDashboard] = useState(null);
  const [loading, setLoading] = useState(true);
  const canSeeOperations = hasPermission('reports.view') || hasPermission('tasks.approve');

  const load = useCallback((background = false) => {
    if (!background) setLoading(true);
    return api('/dashboard')
      .then((data) => setDashboard(data))
      .finally(() => { if (!background) setLoading(false); });
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (taskRevision) load(true); }, [load, taskRevision]);

  const stats = dashboard?.stats || { total: 0, dueToday: 0, overdue: 0, completed: 0, inProgress: 0, pendingApprovals: 0, completionRate: 0 };

  return (
    <div className="page dashboard-page">
      <PageHeader eyebrow="Executive operations view" title={`Good ${new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 18 ? 'afternoon' : 'evening'}, ${user.name.split(' ')[0]}.`} description="A presentation-ready snapshot of warehouse performance, accountability, and current risk." actions={<button className="icon-button bordered" onClick={() => load()} title="Refresh dashboard"><RefreshCw size={18} /></button>} />
      {loading || !dashboard ? <div className="loading-state"><RefreshCw className="spin" />Loading dashboard…</div> : <>
        <div className="stats-grid dashboard-stats">
          <StatCard icon={ClipboardList} label="Active tasks" value={stats.total} />
          <StatCard icon={Clock3} label="In progress" value={stats.inProgress} tone="amber" />
          <StatCard icon={CalendarDays} label="Due today" value={stats.dueToday} tone="blue" />
          <StatCard icon={AlertTriangle} label="Overdue" value={stats.overdue} tone="red" />
          <StatCard icon={CheckCircle2} label="Completed" value={stats.completed} tone="green" />
          {canSeeOperations && <StatCard icon={ShieldAlert} label="Pending approvals" value={stats.pendingApprovals} tone="amber" />}
        </div>

        <section className="executive-hero">
          <div>
            <span className="eyebrow">Completion health</span>
            <strong>{stats.completionRate}%</strong>
            <div className="progress"><span style={{ width: `${stats.completionRate}%` }} /></div>
            <p>{stats.completed} of {stats.total} active tasks completed. Average completion is {stats.avgCompletionHours ?? '—'} hours.</p>
          </div>
          <div className="hero-facts">
            <article><TrendingUp size={18} /><span>Completed today</span><b>{stats.completedToday}</b></article>
            <article><CalendarDays size={18} /><span>Completed this week</span><b>{stats.completedThisWeek}</b></article>
            <article className={stats.overdue ? 'risk' : 'good'}><AlertTriangle size={18} /><span>Operational risk</span><b>{stats.overdue ? `${stats.overdue} overdue` : 'Clear'}</b></article>
          </div>
        </section>

        <div className="dashboard-grid">
          <Breakdown title="Status mix" items={dashboard.statusBreakdown} labels={statusLabels} />
          <Breakdown title="Priority pressure" items={dashboard.priorityBreakdown} />
        </div>

        {canSeeOperations && (
          <section className="dashboard-card">
            <div className="dashboard-card-head"><span className="eyebrow">Workload risk</span><h2>Team workload</h2></div>
            <div className="workload-list">
              {dashboard.workload.map((person) => (
                <article key={person.userId}>
                  <span><Users size={16} /></span>
                  <div><strong>{person.userName}</strong><small>{person.userRole}</small></div>
                  <b>{person.openTasks} open</b>
                  <em className={person.overdueTasks ? 'risk' : ''}>{person.overdueTasks} overdue</em>
                </article>
              ))}
              {!dashboard.workload.length && <p className="report-empty">No active team workload yet.</p>}
            </div>
          </section>
        )}

        <div className="dashboard-grid">
          <section className="dashboard-card">
            <div className="dashboard-card-head"><span className="eyebrow">Live work</span><h2>Recently updated tasks</h2></div>
            <div className="recent-task-list">
              {dashboard.recentTasks.map((task) => <Link key={task.id} to={`/tasks/${task.id}`}><strong>{task.title}</strong><span>{task.assigneeName || 'Unassigned'} · {formatDate(task.dueDate)}</span><em className={`priority ${task.priority}`}>{task.priority}</em></Link>)}
              {!dashboard.recentTasks.length && <p className="report-empty">No tasks yet.</p>}
            </div>
          </section>
          {canSeeOperations && (
            <section className="dashboard-card">
              <div className="dashboard-card-head"><span className="eyebrow">Accountability</span><h2>Recent activity</h2></div>
              <div className="activity-list compact">
                {dashboard.recentActivity.map((item) => <article key={item.id}><span /><div><p><strong>{item.userName || 'System'}</strong> {actionLabel(item.action)}</p><time>{new Date(item.createdAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></div></article>)}
                {!dashboard.recentActivity.length && <p className="empty-activity">No activity yet.</p>}
              </div>
            </section>
          )}
        </div>
      </>}
    </div>
  );
}
