import { AlertTriangle, Repeat2, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import AssigneePicker from './AssigneePicker.jsx';

function localInput(value) {
  if (value) {
    const date = new Date(value);
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }
  const date = new Date();
  date.setDate(date.getDate() + 1);
  date.setHours(6, 0, 0, 0);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export default function RecurringTaskModal({ users, schedule, onClose, onSaved }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    title: schedule?.title || '',
    description: schedule?.description || '',
    priority: schedule?.priority || 'medium',
    assignedUserIds: schedule?.assignedUserIds || [],
    frequency: schedule?.frequency || 'daily',
    dueAfterHours: schedule?.dueAfterHours || 8,
    nextRunAt: localInput(schedule?.nextRunAt),
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const team = users.filter((person) => person.is_active && (['manager', 'staff'].includes(person.role)
    || Number(person.id) === Number(user.id)));

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await api(schedule ? `/recurring-tasks/${schedule.id}` : '/recurring-tasks', {
        method: schedule ? 'PATCH' : 'POST',
        body: JSON.stringify({
          ...form,
          assignedUserIds: form.assignedUserIds.map(Number),
          dueAfterHours: Number(form.dueAfterHours),
          nextRunAt: new Date(form.nextRunAt).toISOString(),
        }),
      });
      onSaved(result.schedule);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal recurring-modal" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading"><div><span className="eyebrow">Task automation</span><h2>{schedule ? 'Edit recurring task' : 'New recurring task'}</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={20} /></button></div>
        <label>Task title<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Complete opening safety checks" required autoFocus /></label>
        <label>Description<textarea rows="3" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <div className="form-grid">
          <label>Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
          <label>Repeat<select value={form.frequency} onChange={(event) => setForm({ ...form, frequency: event.target.value })}><option value="daily">Every day</option><option value="weekly">Every week</option></select></label>
          <label>Due after<input type="number" min="1" max="720" value={form.dueAfterHours} onChange={(event) => setForm({ ...form, dueAfterHours: event.target.value })} required /><small className="field-help">Hours after each task is created.</small></label>
        </div>
        <AssigneePicker users={team} value={form.assignedUserIds} onChange={(assignedUserIds) => setForm({ ...form, assignedUserIds })} />
        <label>Next task creation<input type="datetime-local" value={form.nextRunAt} onChange={(event) => setForm({ ...form, nextRunAt: event.target.value })} required /><small className="field-help">Weekly schedules repeat on this weekday and time.</small></label>
        {error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : schedule ? 'Save schedule' : 'Create schedule'}<Repeat2 size={17} /></button></div>
      </form>
    </div>
  );
}
