import { AlertTriangle, Filter, Plus, RefreshCw, RotateCcw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import CreateTaskModal from '../components/CreateTaskModal.jsx';
import PageHeader from '../components/PageHeader.jsx';
import TaskCard from '../components/TaskCard.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';

export const boardColumns = [
  { id: 'todo', title: 'To do', accent: '#a97cc6' },
  { id: 'in_progress', title: 'In progress', accent: '#dfaa3c' },
  { id: 'waiting', title: 'Waiting', accent: '#378ec4' },
  { id: 'completed', title: 'Complete', accent: '#59a67d' },
];

const initialFilters = { priority: '', assignedUserId: '', status: '', overdue: false, archived: 'exclude' };

export default function BoardPage() {
  const { user, hasPermission } = useAuth();
  const { taskRevision } = useRealtime();
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [mobileColumn, setMobileColumn] = useState('todo');
  const canViewTeam = hasPermission('team.view');
  const canCreateTasks = hasPermission('tasks.create');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const requests = [
        api(`/tasks?archived=${canViewTeam ? filters.archived : 'exclude'}`),
        api(canViewTeam ? '/users' : '/users/assignable'),
      ];
      const [taskData, userData] = await Promise.all(requests);
      setTasks(taskData.tasks);
      if (userData) setUsers(userData.users);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      if (!background) setLoading(false);
    }
  }, [canViewTeam, filters.archived]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (taskRevision) load({ background: true });
  }, [load, taskRevision]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tasks.filter((task) => {
      if (query && !`${task.title} ${task.description || ''} ${task.assigneeName || ''}`.toLowerCase().includes(query)) return false;
      if (filters.priority && task.priority !== filters.priority) return false;
      if (filters.assignedUserId && !task.assignedUserIds?.includes(Number(filters.assignedUserId))) return false;
      if (filters.status && task.status !== filters.status) return false;
      if (filters.overdue && (!task.dueDate || new Date(task.dueDate) >= new Date() || task.status === 'completed')) return false;
      return true;
    });
  }, [filters.assignedUserId, filters.overdue, filters.priority, filters.status, search, tasks]);

  const activeFilterCount = [filters.priority, filters.assignedUserId, filters.status, filters.overdue, filters.archived !== 'exclude'].filter(Boolean).length;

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

  return (
    <>
      <div className="page board-page">
        <PageHeader eyebrow="Live workflow" title="Warehouse task board" description="Drag tasks between columns, or use Move to on mobile. Recurring tasks track each assignee separately." actions={<><label className="search"><Search size={17} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tasks" /></label><button className="icon-button bordered" onClick={load} title="Refresh"><RefreshCw size={18} /></button>{canCreateTasks && <button className="primary-button" onClick={() => setCreateOpen(true)}><Plus size={18} />New task</button>}</>} />
        {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
        <section className="filter-bar"><div className="filter-label"><Filter size={15} />Filters{activeFilterCount > 0 && <b>{activeFilterCount}</b>}</div><label>Priority<select value={filters.priority} onChange={(event) => setFilters({ ...filters, priority: event.target.value })}><option value="">All</option><option value="urgent">Urgent</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select></label><label>Status<select value={filters.status} onChange={(event) => setFilters({ ...filters, status: event.target.value })}><option value="">All</option>{boardColumns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}</select></label>{canViewTeam && <label>Assignee<select value={filters.assignedUserId} onChange={(event) => setFilters({ ...filters, assignedUserId: event.target.value })}><option value="">All team</option>{users.filter((person) => ['manager', 'staff'].includes(person.role) || Number(person.id) === Number(user.id)).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}{canViewTeam && <label>Archive<select value={filters.archived} onChange={(event) => setFilters({ ...filters, archived: event.target.value })}><option value="exclude">Active only</option><option value="only">Archived only</option><option value="include">All tasks</option></select></label>}<label className="check-filter"><input type="checkbox" checked={filters.overdue} onChange={(event) => setFilters({ ...filters, overdue: event.target.checked })} />Overdue only</label>{activeFilterCount > 0 && <button className="clear-filters" onClick={() => setFilters(initialFilters)}><RotateCcw size={13} />Reset</button>}</section>
        <div className="mobile-column-tabs">{boardColumns.map((column) => <button key={column.id} className={mobileColumn === column.id ? 'active' : ''} onClick={() => setMobileColumn(column.id)}><span style={{ background: column.accent }} />{column.title}<b>{filtered.filter((task) => task.status === column.id).length}</b></button>)}</div>
        {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading tasks…</div> : <section className="kanban">{boardColumns.map((column) => { const items = filtered.filter((task) => task.status === column.id); return <div className={`column mobile-${mobileColumn === column.id ? 'visible' : 'hidden'}`} key={column.id} style={{ '--column-accent': column.accent }} onDragOver={(event) => event.preventDefault()} onDrop={(event) => drop(event, column.id)}><div className="column-head"><span className="column-dot" /><h2>{column.title}</h2><span>{items.length}</span></div><div className="column-body">{items.map((task) => <TaskCard key={task.id} task={task} columns={boardColumns} onDragStart={dragStart} onStatusChange={moveTask} />)}{items.length === 0 && <div className="empty-column">No matching tasks</div>}</div></div>; })}</section>}
      </div>
      {createOpen && canCreateTasks && <CreateTaskModal users={users} onClose={() => setCreateOpen(false)} onCreated={(task) => { setTasks((items) => [task, ...items]); setCreateOpen(false); }} />}
    </>
  );
}
