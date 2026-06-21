import { AlertTriangle, CalendarClock, Edit3, Pause, Play, Plus, RefreshCw, Repeat2, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import RecurringTaskModal from '../components/RecurringTaskModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';

function formatDate(value) {
  if (!value) return 'Not generated yet';
  return new Date(value).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export default function RecurringTasksPage() {
  const { user } = useAuth();
  const { scheduleRevision, taskRevision } = useRealtime();
  const [schedules, setSchedules] = useState([]);
  const [users, setUsers] = useState([]);
  const [editing, setEditing] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const [scheduleData, userData] = await Promise.all([api('/recurring-tasks'), api('/users')]);
      setSchedules(scheduleData.schedules);
      setUsers(userData.users);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (!background) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (scheduleRevision || taskRevision) load({ background: true });
  }, [load, scheduleRevision, taskRevision]);

  async function toggle(schedule) {
    try {
      const result = await api(`/recurring-tasks/${schedule.id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !schedule.isActive }) });
      setSchedules((items) => items.map((item) => item.id === schedule.id ? result.schedule : item));
    } catch (requestError) { setError(requestError.message); }
  }

  async function runNow() {
    setRunning(true); setError('');
    try { await api('/recurring-tasks/run', { method: 'POST' }); await load(); }
    catch (requestError) { setError(requestError.message); }
    finally { setRunning(false); }
  }

  async function remove(schedule) {
    if (!window.confirm(`Delete the recurring schedule “${schedule.title}”? Generated tasks will remain.`)) return;
    try {
      await api(`/recurring-tasks/${schedule.id}`, { method: 'DELETE' });
      setSchedules((items) => items.filter((item) => item.id !== schedule.id));
    } catch (requestError) { setError(requestError.message); }
  }

  function saved(schedule) {
    setSchedules((items) => items.some((item) => item.id === schedule.id)
      ? items.map((item) => item.id === schedule.id ? schedule : item)
      : [schedule, ...items]);
    setModalOpen(false); setEditing(null);
  }

  return (
    <>
      <div className="page recurring-page">
        <PageHeader eyebrow="Task automation" title="Recurring tasks" description="Create warehouse tasks automatically every day or every week." actions={<><button className="secondary-button" onClick={runNow} disabled={running}><RefreshCw size={17} className={running ? 'spin' : ''} />Run due schedules</button><button className="primary-button" onClick={() => { setEditing(null); setModalOpen(true); }}><Plus size={18} />New schedule</button></>} />
        {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
        {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading recurring tasks…</div> : schedules.length ? <section className="schedule-grid">{schedules.map((schedule) => <article className={`schedule-card ${schedule.isActive ? '' : 'paused'}`} key={schedule.id}>
          <header><span className="schedule-icon"><Repeat2 size={19} /></span><div><span className="eyebrow">{schedule.frequency === 'daily' ? 'Every day' : 'Every week'}</span><h2>{schedule.title}</h2></div><span className={`schedule-state ${schedule.isActive ? 'active' : ''}`}>{schedule.isActive ? 'Active' : 'Paused'}</span></header>
          <p>{schedule.description || 'No description provided.'}</p>
          <div className="schedule-facts"><span><b>Assigned team</b>{schedule.assigneeName || 'Unassigned'}</span><span><b>Priority</b><em className={`priority ${schedule.priority}`}>{schedule.priority}</em></span><span><b>Due window</b>{schedule.dueAfterHours} hours</span><span><b>Tasks created</b>{schedule.generatedTasks}</span></div>
          <div className="schedule-time"><CalendarClock size={16} /><span><b>Next run</b>{formatDate(schedule.nextRunAt)}</span><span><b>Last run</b>{formatDate(schedule.lastRunAt)}</span></div>
          <footer><button className="secondary-button" onClick={() => toggle(schedule)}>{schedule.isActive ? <Pause size={15} /> : <Play size={15} />}{schedule.isActive ? 'Pause' : 'Resume'}</button><button className="icon-button bordered" title="Edit schedule" onClick={() => { setEditing(schedule); setModalOpen(true); }}><Edit3 size={16} /></button>{user.role === 'admin' && <button className="icon-button bordered schedule-delete" title="Delete schedule" onClick={() => remove(schedule)}><Trash2 size={16} /></button>}</footer>
        </article>)}</section> : <section className="empty-page"><Repeat2 size={31} /><h2>No recurring tasks yet</h2><p>Create a daily or weekly schedule and Unitrix will place each generated task on the normal task board.</p></section>}
      </div>
      {modalOpen && <RecurringTaskModal users={users} schedule={editing} onClose={() => { setModalOpen(false); setEditing(null); }} onSaved={saved} />}
    </>
  );
}
