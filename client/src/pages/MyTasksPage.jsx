import { AlertTriangle, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import TaskCard from '../components/TaskCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { boardColumns } from './BoardPage.jsx';

export default function MyTasksPage() {
  const { user } = useAuth();
  const { taskRevision } = useRealtime();
  const [tasks, setTasks] = useState([]);
  const [search, setSearch] = useState('');
  const [mobileColumn, setMobileColumn] = useState('todo');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const result = await api(`/tasks?assignedUserId=${user.id}&archived=exclude`);
      setTasks(result.tasks);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (!background) setLoading(false);
    }
  }, [user.id]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (taskRevision) load({ background: true });
  }, [load, taskRevision]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter((task) => !query
      || `${task.title} ${task.description || ''}`.toLowerCase().includes(query));
  }, [search, tasks]);

  async function moveTask(taskId, status) {
    const current = tasks.find((task) => Number(task.id) === Number(taskId));
    if (!current || current.status === status || current.archivedAt) return;
    setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? { ...task, status } : task));
    try {
      const result = await api(`/tasks/${taskId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? result.task : task));
      setMobileColumn(status);
    } catch (requestError) {
      setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? current : task));
      setError(requestError.message);
    }
  }

  function dragStart(event, taskId) {
    event.dataTransfer.setData('text/task-id', String(taskId));
    event.dataTransfer.effectAllowed = 'move';
  }

  function drop(event, status) {
    event.preventDefault();
    moveTask(event.dataTransfer.getData('text/task-id'), status);
  }

  return <div className="page board-page">
    <PageHeader eyebrow="Personal workload" title="My tasks" description="Only tasks assigned directly to you appear here." actions={<><label className="search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search my tasks" /></label><button className="icon-button bordered" onClick={load} title="Refresh"><RefreshCw size={18} /></button></>} />
    {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
    <div className="mobile-column-tabs">{boardColumns.map((column) => <button key={column.id} className={mobileColumn === column.id ? 'active' : ''} onClick={() => setMobileColumn(column.id)}><span style={{ background: column.accent }} />{column.title}<b>{filtered.filter((task) => task.status === column.id).length}</b></button>)}</div>
    {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading your tasks…</div> : <section className="kanban">{boardColumns.map((column) => { const items = filtered.filter((task) => task.status === column.id); return <div className={`column mobile-${mobileColumn === column.id ? 'visible' : 'hidden'}`} key={column.id} style={{ '--column-accent': column.accent }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, column.id)}><div className="column-head"><span className="column-dot" /><h2>{column.title}</h2><span>{items.length}</span></div><div className="column-body">{items.map((task) => <TaskCard key={task.id} task={task} columns={boardColumns} onDragStart={dragStart} onStatusChange={moveTask} />)}{items.length === 0 && <div className="empty-column">No matching tasks</div>}</div></div>; })}</section>}
  </div>;
}
