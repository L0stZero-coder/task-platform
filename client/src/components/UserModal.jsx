import { AlertTriangle, KeyRound, Save, UserPlus, X } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function UserModal({ mode, person, onClose, onSaved }) {
  const { user } = useAuth();
  const canAssignAdmin = user.role === 'admin';
  const roleOptions = canAssignAdmin
    ? ['staff', 'manager', 'admin']
    : ['staff', 'manager'];
  const [form, setForm] = useState({
    name: person?.name || '',
    username: person?.username || '',
    role: roleOptions.includes(person?.role) ? person.role : 'staff',
    isActive: person ? Boolean(person.is_active) : true,
    password: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const titles = {
    create: ['New account', 'Add team member'],
    edit: ['Account details', `Manage ${person?.name}`],
    reset: ['Security', `Reset ${person?.name}'s password`],
  };

  async function submit(event) {
    event.preventDefault();
    setError('');
    if ((mode === 'create' || mode === 'reset') && form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      if (mode === 'create') {
        const result = await api('/users', { method: 'POST', body: JSON.stringify({ name: form.name, username: form.username, role: form.role, password: form.password }) });
        onSaved(result.user, 'created');
      } else if (mode === 'edit') {
        const result = await api(`/users/${person.id}`, { method: 'PATCH', body: JSON.stringify({ name: form.name, username: form.username, role: form.role, isActive: form.isActive }) });
        onSaved(result.user, 'updated');
      } else {
        await api(`/users/${person.id}/password`, { method: 'PATCH', body: JSON.stringify({ password: form.password }) });
        onSaved(person, 'password');
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form className="modal user-modal" onSubmit={submit} onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-heading"><div><span className="eyebrow">{titles[mode][0]}</span><h2>{titles[mode][1]}</h2></div><button type="button" className="icon-button" onClick={onClose}><X size={20} /></button></div>
        {mode !== 'reset' && <>
          <label>Full name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required autoFocus /></label>
          <label>Username<input value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} required /></label>
          <div className="form-grid">
            <label>Role<select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>{roleOptions.map((role) => <option key={role} value={role}>{role[0].toUpperCase() + role.slice(1)}</option>)}</select></label>
            {mode === 'edit' && <label>Account status<select value={form.isActive ? 'active' : 'inactive'} onChange={(event) => setForm({ ...form, isActive: event.target.value === 'active' })}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>}
          </div>
        </>}
        {(mode === 'create' || mode === 'reset') && <div className="password-fields"><label>{mode === 'reset' ? 'New password' : 'Temporary password'}<input type="password" minLength="8" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required autoFocus={mode === 'reset'} /></label><label>Confirm password<input type="password" minLength="8" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} required /></label><p>Use at least 8 characters. Share temporary passwords privately.</p></div>}
        {error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}
        <div className="modal-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={saving}>{saving ? 'Saving…' : mode === 'create' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Save changes'}{mode === 'create' ? <UserPlus size={17} /> : mode === 'reset' ? <KeyRound size={17} /> : <Save size={17} />}</button></div>
      </form>
    </div>
  );
}
