import { AlertTriangle, Filter, RefreshCw, RotateCcw, ScrollText, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';

function localDate(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

function formatDate(value) {
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function actionLabel(action) {
  return action.replaceAll('_', ' ').replaceAll('.', ' / ');
}

function detailSummary(item) {
  const details = item.details || {};
  const pieces = [];
  if (details.taskId) pieces.push(<Link key="task" to={`/tasks/${details.taskId}`}>Task #{details.taskId}</Link>);
  if (details.userId) pieces.push(<span key="user">User #{details.userId}</span>);
  if (details.scheduleId) pieces.push(<span key="schedule">Schedule #{details.scheduleId}</span>);
  if (details.fields?.length) pieces.push(<span key="fields">Fields: {details.fields.join(', ')}</span>);
  if (details.type) pieces.push(<span key="type">{details.type}</span>);
  if (details.rows !== undefined) pieces.push(<span key="rows">{details.rows} rows</span>);
  return pieces.length ? pieces : <span>No extra details</span>;
}

export default function AuditLogPage() {
  const [filters, setFilters] = useState({ from: localDate(-14), to: localDate(), action: '', limit: 120 });
  const [draft, setDraft] = useState(filters);
  const [logs, setLogs] = useState([]);
  const [actions, setActions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ from: filters.from, to: filters.to, limit: String(filters.limit) });
      if (filters.action) params.set('action', filters.action);
      const data = await api(`/audit?${params.toString()}`);
      setLogs(data.logs);
      setActions(data.actions);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => { load(); }, [load]);

  function apply(event) {
    event.preventDefault();
    setFilters({ ...draft });
  }

  function reset() {
    const next = { from: localDate(-14), to: localDate(), action: '', limit: 120 };
    setDraft(next);
    setFilters(next);
  }

  return (
    <div className="page audit-page">
      <PageHeader eyebrow="Accountability" title="Central audit log" description="A director-friendly record of important activity across tasks, users, reports, and settings." actions={<button className="icon-button bordered" onClick={() => load()} title="Refresh audit log"><RefreshCw size={18} /></button>} />
      {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      <form className="audit-filters" onSubmit={apply}>
        <div className="filter-title"><Filter size={16} /><span>Audit filters</span></div>
        <label>From<input type="date" value={draft.from} onChange={(event) => setDraft({ ...draft, from: event.target.value })} /></label>
        <label>To<input type="date" value={draft.to} onChange={(event) => setDraft({ ...draft, to: event.target.value })} /></label>
        <label>Action<select value={draft.action} onChange={(event) => setDraft({ ...draft, action: event.target.value })}><option value="">All actions</option>{actions.map((item) => <option key={item.action} value={item.action}>{actionLabel(item.action)} ({item.total})</option>)}</select></label>
        <label>Rows<select value={draft.limit} onChange={(event) => setDraft({ ...draft, limit: Number(event.target.value) })}><option value="50">50</option><option value="120">120</option><option value="200">200</option><option value="300">300</option></select></label>
        <div className="report-filter-actions"><button type="button" className="icon-button bordered" title="Reset filters" onClick={reset}><RotateCcw size={16} /></button><button className="secondary-button">Apply filters</button></div>
      </form>
      {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading audit log…</div> : (
        <section className="audit-list">
          {logs.map((item) => (
            <article key={item.id}>
              <span><ScrollText size={17} /></span>
              <div>
                <header><strong>{item.userName || 'System'}</strong><em>{item.userRole || 'system'}</em><time>{formatDate(item.createdAt)}</time></header>
                <h2>{actionLabel(item.action)}</h2>
                <p>{detailSummary(item)}</p>
              </div>
            </article>
          ))}
          {!logs.length && <div className="empty-page"><ScrollText size={31} /><h2>No audit records found</h2><p>Try widening the date range or clearing the action filter.</p></div>}
        </section>
      )}
    </div>
  );
}
