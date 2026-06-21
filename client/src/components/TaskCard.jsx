import { Archive, CalendarDays, GripVertical, Repeat2, ShieldAlert } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function TaskCard({ task, columns, onDragStart, onStatusChange }) {
  const overdue = task.dueDate && new Date(task.dueDate) < new Date() && task.status !== 'completed';
  const archived = Boolean(task.archivedAt);
  const assignees = task.assignees || [];
  return (
    <article className={`task-card ${archived ? 'archived' : ''}`} draggable={!archived} onDragStart={(event) => onDragStart(event, task.id)}>
      <div className="task-topline"><span className={`priority ${task.priority}`}>{task.priority}</span><span className="task-top-badges">{task.approvalStatus === 'pending' && <span className="pending-badge"><ShieldAlert size={10} />Pending approval</span>}{task.recurringScheduleId && <span className="recurring-badge"><Repeat2 size={10} />Recurring</span>}{archived ? <span className="archived-badge"><Archive size={11} />Archived</span> : <GripVertical className="drag-handle" size={15} />}</span></div>
      <h3><Link to={`/tasks/${task.id}`}>{task.title}</Link></h3>
      {task.description && <p>{task.description}</p>}
      <div className="task-meta"><span className={overdue ? 'overdue' : ''}><CalendarDays size={13} />{task.dueDate ? new Date(task.dueDate).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'No date'}</span><span className="assignee-stack" title={task.assigneeName || 'Unassigned'}>{assignees.slice(0, 3).map((person) => <b key={person.id}>{person.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</b>)}{assignees.length > 3 && <em>+{assignees.length - 3}</em>}{!assignees.length && <b>—</b>}</span></div>
      <label className="mobile-status"><span>Move to</span><select value={task.status} disabled={archived} onChange={(event) => onStatusChange(task.id, event.target.value)}>{columns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}</select></label>
    </article>
  );
}
