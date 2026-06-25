import { AlertTriangle, Archive, CalendarDays, CheckCircle2, ClipboardList, Clock3, Download, Filter, RefreshCw, RotateCcw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, NavLink, useParams } from 'react-router-dom';
import { api, downloadApi } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';

const reportTypes = {
  daily: { title: 'Daily report', description: 'Tasks created today and their current progress.', days: 0 },
  weekly: { title: 'Weekly report', description: 'Work created across the last seven days.', days: 6 },
  staff: { title: 'Team performance', description: 'Workload, output, overdue work, and completion speed by assigned team member.', days: 29 },
  overdue: { title: 'Overdue tasks', description: 'Incomplete work whose due date has passed.', days: 89 },
};

const statusLabels = { todo: 'To do', in_progress: 'In progress', waiting: 'Waiting', completed: 'Completed' };

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function defaultFilters(type) {
  return { from: localDate(-reportTypes[type].days), to: localDate(), assignedUserId: '', status: '', priority: '', includeArchived: true };
}

function queryString(type, filters) {
  const params = new URLSearchParams({ type, from: filters.from, to: filters.to, includeArchived: String(filters.includeArchived) });
  if (filters.assignedUserId) params.set('assignedUserId', filters.assignedUserId);
  if (filters.status) params.set('status', filters.status);
  if (filters.priority) params.set('priority', filters.priority);
  return params.toString();
}

function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function Metric({ icon: Icon, label, value, suffix = '', tone = '' }) {
  return <article className={`report-metric ${tone}`}><span><Icon size={19} /></span><div><strong>{value}{suffix}</strong><p>{label}</p></div></article>;
}

function Breakdown({ title, items, labels = {} }) {
  const max = Math.max(1, ...items.map((item) => item.total));
  return <section className="report-panel breakdown-panel"><div className="report-panel-heading"><h2>{title}</h2></div><div className="breakdown-list">{items.map((item) => <article key={item.label}><div><span>{labels[item.label] || item.label}</span><b>{item.total}</b></div><div className="breakdown-track"><span style={{ width: `${(item.total / max) * 100}%` }} /></div></article>)}{!items.length && <p className="report-empty">No matching data.</p>}</div></section>;
}

export default function ReportsPage() {
  const { user } = useAuth();
  const { taskRevision } = useRealtime();
  const { reportType } = useParams();
  const type = reportType || 'daily';
  const config = reportTypes[type];
  const [draft, setDraft] = useState(() => defaultFilters('daily'));
  const [filters, setFilters] = useState(() => defaultFilters('daily'));
  const [report, setReport] = useState(null);
  const [assignees, setAssignees] = useState([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState('');
  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!config) return;
    const next = defaultFilters(type);
    setDraft(next);
    setFilters(next);
  }, [config, type]);

  const load = useCallback(async ({ background = false } = {}) => {
    if (!config) return;
    const requestId = ++requestIdRef.current;
    if (!background) setLoading(true);
    setError('');
    try {
      const [reportData, userData] = await Promise.all([
        api(`/reports/${type}?${queryString(type, filters)}`),
        api('/reports/assignees'),
      ]);
      if (requestId !== requestIdRef.current) return;
      setReport(reportData);
      setAssignees(userData.users.filter((person) => ['manager', 'staff'].includes(person.role)
        || Number(person.id) === Number(user.id)));
    } catch (requestError) {
      if (requestId !== requestIdRef.current) return;
      setError(requestError.message);
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [config, filters, type, user.id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (taskRevision) load({ background: true });
  }, [load, taskRevision]);

  if (!config) return <Navigate to="/reports/daily" replace />;

  async function exportCsv() {
    setExporting(true); setError('');
    try {
      const result = await downloadApi(`/reports/export.csv?${queryString(type, filters)}`);
      const url = URL.createObjectURL(result.blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = result.filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setExporting(false);
    }
  }

  function applyFilters(event) {
    event.preventDefault();
    setFilters({ ...draft });
  }

  const summary = report?.summary;

  return (
    <div className="page reports-page">
      <PageHeader eyebrow="Performance analytics" title={config.title} description={config.description} actions={<button className="primary-button" disabled={!report || exporting} onClick={exportCsv}><Download size={17} />{exporting ? 'Exporting…' : 'Export CSV'}</button>} />
      <nav className="report-tabs">{Object.entries(reportTypes).map(([key, item]) => <NavLink key={key} to={`/reports/${key}`}>{item.title}</NavLink>)}</nav>
      {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      <form className="report-filters" onSubmit={applyFilters}><div className="filter-title"><Filter size={16} /><span>Report filters</span></div><label>From<input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} required /></label><label>To<input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} required /></label><label>Assignee<select value={draft.assignedUserId} onChange={(event) => setDraft({ ...draft, assignedUserId: event.target.value })}><option value="">All team</option>{assignees.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label><label>Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value })}><option value="">All statuses</option>{Object.entries(statusLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Priority<select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}><option value="">All priorities</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label><label className="include-archive"><input type="checkbox" checked={draft.includeArchived} onChange={(event) => setDraft({ ...draft, includeArchived: event.target.checked })} />Include archived</label><div className="report-filter-actions"><button type="button" className="icon-button bordered" title="Reset filters" onClick={() => { const next = defaultFilters(type); setDraft(next); setFilters(next); }}><RotateCcw size={16} /></button><button className="secondary-button">Apply filters</button></div></form>
      {loading || !report ? <div className="loading-state"><RefreshCw className="spin" />Calculating report…</div> : <>
        <section className="report-metrics"><Metric icon={ClipboardList} label="Tasks in range" value={summary.total} /><Metric icon={CheckCircle2} label="Completed" value={summary.completed} tone="green" /><Metric icon={AlertTriangle} label="Overdue" value={summary.overdue} tone="red" /><Metric icon={Clock3} label="Completion rate" value={summary.completionRate} suffix="%" tone="blue" /><Metric icon={Clock3} label="Avg. completion" value={summary.avgCompletionHours ?? '—'} suffix={summary.avgCompletionHours === null ? '' : 'h'} tone="amber" /><Metric icon={Archive} label="Archived included" value={summary.archived} /></section>
        <div className="report-chart-grid"><Breakdown title="Status breakdown" items={report.statusBreakdown} labels={statusLabels} /><Breakdown title="Priority breakdown" items={report.priorityBreakdown} /></div>
        {type === 'staff' && <section className="report-panel"><div className="report-panel-heading"><div><span className="eyebrow">People</span><h2>Team performance summary</h2></div><span>{report.staffPerformance.length} people</span></div><div className="responsive-table"><table><thead><tr><th>Team member</th><th>Assigned</th><th>Open</th><th>Completed</th><th>Overdue</th><th>Completion rate</th><th>Avg. hours</th></tr></thead><tbody>{report.staffPerformance.map((person) => { const rate = person.assignedTasks ? Math.round((person.completedTasks / person.assignedTasks) * 100) : 0; return <tr key={person.userId}><td data-label="Team member"><strong>{person.userName}</strong><small>{person.userRole}{!person.isActive ? ' · Inactive' : ''}</small></td><td data-label="Assigned">{person.assignedTasks}</td><td data-label="Open">{person.openTasks}</td><td data-label="Completed">{person.completedTasks}</td><td data-label="Overdue" className={person.overdueTasks ? 'cell-overdue' : ''}>{person.overdueTasks}</td><td data-label="Completion rate">{rate}%</td><td data-label="Avg. hours">{person.avgCompletionHours ?? '—'}</td></tr>; })}</tbody></table></div></section>}
        {(type === 'daily' || type === 'weekly') && <section className="report-panel"><div className="report-panel-heading"><div><span className="eyebrow">Timeline</span><h2>{type === 'daily' ? 'Today' : 'Daily task volume'}</h2></div></div><div className="trend-grid">{report.trend.map((day) => <article key={day.day}><CalendarDays size={16} /><span>{formatDate(day.day)}</span><strong>{day.total}</strong><small>{day.completed} complete · {day.overdue} overdue</small></article>)}{!report.trend.length && <p className="report-empty">No task activity in this date range.</p>}</div></section>}
        <section className="report-panel"><div className="report-panel-heading"><div><span className="eyebrow">Underlying data</span><h2>{type === 'overdue' ? 'Overdue task list' : 'Tasks in this report'}</h2></div><span>{report.tasks.length} rows</span></div><div className="responsive-table"><table><thead><tr><th>Task</th><th>Assignees</th><th>Priority</th><th>Status</th><th>Created</th><th>Due</th><th>Completion</th><th>Archive</th></tr></thead><tbody>{report.tasks.map((task) => <tr key={task.id}><td data-label="Task"><Link to={`/tasks/${task.id}`}>{task.title}</Link><small>#{task.id}</small></td><td data-label="Assignees">{task.assigneeName || 'Unassigned'}</td><td data-label="Priority"><span className={`priority ${task.priority}`}>{task.priority}</span></td><td data-label="Status">{statusLabels[task.status]}</td><td data-label="Created">{formatDate(task.createdAt)}</td><td data-label="Due" className={task.isOverdue ? 'cell-overdue' : ''}>{formatDate(task.dueDate)}</td><td data-label="Completion">{task.completionHours === null ? '—' : `${task.completionHours}h`}</td><td data-label="Archive">{task.archivedAt ? 'Archived' : 'Active'}</td></tr>)}</tbody></table></div>{!report.tasks.length && <p className="report-empty">No tasks match these filters.</p>}</section>
      </>}
    </div>
  );
}
