import { AlertTriangle, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import AssigneePicker from './AssigneePicker.jsx';

export default function CreateTaskModal({ users, onClose, onCreated }) {
  const { user } = useAuth();
  const [form, setForm] = useState({ title: '', description: '', priority: 'medium', assignedUserIds: [], dueDate: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const team = users.filter((person) => person.is_active && (['manager', 'staff'].includes(person.role)
    || Number(person.id) === Number(user.id)));

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await api('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          assignedUserIds: form.assignedUserIds.map(Number),
          dueDate: form.dueDate ? new Date(form.dueDate).toISOString() : null,
        }),
      });
      onCreated(result.task);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading"><div><span className="eyebrow">New work item</span><h2>Create a task</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={20} /></button></div>
        <label>Task title<input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} placeholder="Prepare outbound pallets" required autoFocus /></label>
        <label>Description<textarea rows="4" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></label>
        <div className="form-grid">
          <label>Priority<select value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
          <label>Due date<input type="datetime-local" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label>
        </div>
        <AssigneePicker users={team} value={form.assignedUserIds} onChange={(assignedUserIds) => setForm({ ...form, assignedUserIds })} />
        {error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Creating…' : 'Create task'}<Plus size={17} /></button></div>
      </form>
    </div>
  );
}
