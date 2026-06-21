import { AlertTriangle, CalendarDays, CheckCircle2, Clock3, RefreshCw, ShieldCheck, UserRound, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { boardColumns } from './BoardPage.jsx';

function formatDate(value, includeTime = false) {
  if (!value) return 'Not set';
  return new Date(value).toLocaleString('en-GB', includeTime
    ? { dateStyle: 'medium', timeStyle: 'short' }
    : { dateStyle: 'medium' });
}

export default function PendingApprovalsPage() {
  const { taskRevision } = useRealtime();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [approvingId, setApprovingId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const result = await api('/tasks?approvalStatus=pending&archived=exclude');
      setTasks(result.tasks);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (!background) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (taskRevision) load({ background: true });
  }, [load, taskRevision]);

  async function approve(task) {
    setApprovingId(task.id); setError(''); setNotice('');
    try {
      await api(`/tasks/${task.id}/approval`, { method: 'PATCH' });
      setTasks((items) => items.filter((item) => Number(item.id) !== Number(task.id)));
      setNotice(`“${task.title}” was approved and is now included in reports and CSV exports.`);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setApprovingId(null);
    }
  }

  return <div className="page pending-approvals-page">
    <PageHeader eyebrow="Manager review" title="Pending approvals" description="Review Staff-created tasks before they enter performance reports and CSV exports." actions={<button className="icon-button bordered" title="Refresh pending approvals" onClick={load}><RefreshCw size={18} /></button>} />
    {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
    {notice && <div className="notice success"><CheckCircle2 size={17} />{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}
    {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading pending approvals…</div> : tasks.length ? <section className="approval-queue">{tasks.map((task) => <article key={task.id}>
      <header><div><span className={`priority ${task.priority}`}>{task.priority}</span><span className="pending-badge">Pending approval</span></div><em>{boardColumns.find((column) => column.id === task.status)?.title || task.status}</em></header>
      <h2><Link to={`/tasks/${task.id}`}>{task.title}</Link></h2>
      {task.description && <p>{task.description}</p>}
      <div className="approval-queue-facts"><span><UserRound size={15} /><b>Created by</b>{task.creatorName}</span><span><UserRound size={15} /><b>Assigned to</b>{task.assigneeName || 'Unassigned'}</span><span><CalendarDays size={15} /><b>Due</b>{formatDate(task.dueDate, true)}</span><span><Clock3 size={15} /><b>Submitted</b>{formatDate(task.createdAt, true)}</span></div>
      <footer><Link className="secondary-button" to={`/tasks/${task.id}`}>Review details</Link><button className="primary-button" disabled={approvingId === task.id} onClick={() => approve(task)}><ShieldCheck size={16} />{approvingId === task.id ? 'Approving…' : 'Approve task'}</button></footer>
    </article>)}</section> : <section className="empty-page"><ShieldCheck size={32} /><h2>No tasks waiting</h2><p>Staff-created tasks that need approval will appear here.</p></section>}
  </div>;
}
