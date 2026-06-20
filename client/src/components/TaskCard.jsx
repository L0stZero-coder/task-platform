import { CalendarDays, GripVertical } from 'lucide-react';

export default function TaskCard({ task, columns, onDragStart, onStatusChange }) {
  const overdue = task.dueDate && new Date(task.dueDate) < new Date() && task.status !== 'completed';
  return (
    <article className="task-card" draggable onDragStart={(event) => onDragStart(event, task.id)}>
      <div className="task-topline"><span className={`priority ${task.priority}`}>{task.priority}</span><GripVertical className="drag-handle" size={15} /></div>
      <h3>{task.title}</h3>
      {task.description && <p>{task.description}</p>}
      <div className="task-meta"><span className={overdue ? 'overdue' : ''}><CalendarDays size={13} />{task.dueDate ? new Date(task.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No date'}</span><span className="assignee" title={task.assigneeName || 'Unassigned'}>{task.assigneeName ? task.assigneeName.split(' ').map((part) => part[0]).slice(0, 2).join('') : '—'}</span></div>
      <label className="mobile-status"><span>Move to</span><select value={task.status} onChange={(event) => onStatusChange(task.id, event.target.value)}>{columns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}</select></label>
    </article>
  );
}
