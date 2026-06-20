import { AlertTriangle, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';

export default function CreateTaskModal({ users, onClose, onCreated }) {
  const [form, setForm] = useState({ title: '', description: '', priority: 'medium', assignedUserId: '', dueDate: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const staff = users.filter((person) => person.is_active && person.role === 'staff');

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const result = await api('/tasks', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          assignedUserId: form.assignedUserId ? Number(form.assignedUserId) : null,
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
          <label>Assign to<select value={form.assignedUserId} onChange={(event) => setForm({ ...form, assignedUserId: event.target.value })}><option value="">Unassigned</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select>{!staff.length && <small className="field-help">Create an active Staff account before assigning work.</small>}</label>
        </div>
        <label>Due date<input type="datetime-local" value={form.dueDate} onChange={(event) => setForm({ ...form, dueDate: event.target.value })} /></label>
        {error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Creating…' : 'Create task'}<Plus size={17} /></button></div>
      </form>
    </div>
  );
}
