import { AlertTriangle, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import CreateTaskModal from '../components/CreateTaskModal.jsx';
import PageHeader from '../components/PageHeader.jsx';
import TaskCard from '../components/TaskCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export const boardColumns = [
  { id: 'todo', title: 'To do', accent: '#a97cc6' },
  { id: 'in_progress', title: 'In progress', accent: '#dfaa3c' },
  { id: 'waiting', title: 'Waiting', accent: '#378ec4' },
  { id: 'completed', title: 'Complete', accent: '#59a67d' },
];

export default function BoardPage() {
  const { user } = useAuth();
  const [tasks, setTasks] = useState([]); const [users, setUsers] = useState([]); const [search, setSearch] = useState(''); const [error, setError] = useState(''); const [loading, setLoading] = useState(true); const [createOpen, setCreateOpen] = useState(false); const [mobileColumn, setMobileColumn] = useState('todo');
  const canManage = user.role === 'admin' || user.role === 'manager';
  const load = useCallback(async () => { setLoading(true); setError(''); try { const requests = [api('/tasks')]; if (canManage) requests.push(api('/users')); const [taskData, userData] = await Promise.all(requests); setTasks(taskData.tasks); if (userData) setUsers(userData.users); } catch (requestError) { setError(requestError.message); } finally { setLoading(false); } }, [canManage]);
  useEffect(() => { load(); }, [load]);
  const filtered = useMemo(() => { const query = search.trim().toLowerCase(); return query ? tasks.filter((task) => `${task.title} ${task.description || ''} ${task.assigneeName || ''}`.toLowerCase().includes(query)) : tasks; }, [search, tasks]);
  async function moveTask(taskId, status) { const current = tasks.find((task) => Number(task.id) === Number(taskId)); if (!current || current.status === status) return; setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? { ...task, status } : task)); try { const result = await api(`/tasks/${taskId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) }); setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? result.task : task)); setMobileColumn(status); } catch (requestError) { setTasks((items) => items.map((task) => Number(task.id) === Number(taskId) ? current : task)); setError(requestError.message); } }
  function dragStart(event, taskId) { event.dataTransfer.setData('text/task-id', String(taskId)); event.dataTransfer.effectAllowed = 'move'; }
  function drop(event, status) { event.preventDefault(); moveTask(event.dataTransfer.getData('text/task-id'), status); }
  return <><div className="page"><PageHeader eyebrow="Live workflow" title="Warehouse task board" description="Drag tasks between columns, or use Move to on mobile." actions={<><label className="search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></label><button className="icon-button bordered" onClick={load}><RefreshCw size={18} /></button>{canManage && <button className="primary-button" onClick={() => setCreateOpen(true)}><Plus size={18} />New task</button>}</>} />{error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}<div className="mobile-column-tabs">{boardColumns.map((column) => <button key={column.id} className={mobileColumn === column.id ? 'active' : ''} onClick={() => setMobileColumn(column.id)}><span style={{ background: column.accent }} />{column.title}<b>{filtered.filter((task) => task.status === column.id).length}</b></button>)}</div>{loading ? <div className="loading-state"><RefreshCw className="spin" />Loading tasks…</div> : <section className="kanban">{boardColumns.map((column) => { const items = filtered.filter((task) => task.status === column.id); return <div className={`column mobile-${mobileColumn === column.id ? 'visible' : 'hidden'}`} key={column.id} style={{ '--column-accent': column.accent }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, column.id)}><div className="column-head"><span className="column-dot" /><h2>{column.title}</h2><span>{items.length}</span></div><div className="column-body">{items.map((task) => <TaskCard key={task.id} task={task} columns={boardColumns} onDragStart={dragStart} onStatusChange={moveTask} />)}{items.length === 0 && <div className="empty-column">Drop tasks here</div>}</div></div>; })}</section>}</div>{createOpen && <CreateTaskModal users={users} onClose={() => setCreateOpen(false)} onCreated={(task) => { setTasks((items) => [task, ...items]); setCreateOpen(false); }} />}</>;
}
