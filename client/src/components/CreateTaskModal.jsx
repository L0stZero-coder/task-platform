import { AlertTriangle, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import AssigneePicker from './AssigneePicker.jsx';

export default function CreateTaskModal({ users, onClose, onCreated }) {
  const { user } = useAuth();
  const [form, setForm] = useState({
    title: '',
    description: '',
    priority: 'medium',
    assignedUserIds: user.role === 'staff' ? [Number(user.id)] : [],
    teamLeaderUserId: '',
    dueDate: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const team = users.filter((person) => person.is_active && (user.role === 'staff'
    ? person.role === 'staff'
    : (['manager', 'staff'].includes(person.role) || Number(person.id) === Number(user.id))));
  const leaderCandidates = team.filter((person) => person.role === 'staff'
    && form.assignedUserIds.map(Number).includes(Number(person.id)));

  function setAssignees(assignedUserIds) {
    const leaderStillAssigned = assignedUserIds.map(Number).includes(Number(form.teamLeaderUserId));
    setForm({ ...form, assignedUserIds, teamLeaderUserId: leaderStillAssigned ? form.teamLeaderUserId : '' });
  }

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
          teamLeaderUserId: form.teamLeaderUserId ? Number(form.teamLeaderUserId) : null,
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
        <AssigneePicker users={team} value={form.assignedUserIds} onChange={setAssignees} />
        <label>Team Leader<select value={form.teamLeaderUserId} onChange={(event) => setForm({ ...form, teamLeaderUserId: event.target.value })}><option value="">No Team Leader</option>{leaderCandidates.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select><small className="field-help">Choose one of the assigned Staff members to lead this task and give performance feedback.</small></label>
        {user.role === 'staff' && <div className="approval-help"><strong>Manager approval required</strong><span>You can start this task immediately. It will enter reports and CSV exports after approval.</span></div>}
        {error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Creating…' : 'Create task'}<Plus size={17} /></button></div>
      </form>
    </div>
  );
}
