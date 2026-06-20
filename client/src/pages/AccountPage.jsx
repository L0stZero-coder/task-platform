import { AlertTriangle, CheckCircle2, KeyRound, Save } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function AccountPage() {
  const { user } = useAuth();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(event) {
    event.preventDefault(); setError(''); setSuccess('');
    if (form.newPassword !== form.confirmPassword) { setError('New passwords do not match.'); return; }
    setSaving(true);
    try {
      const result = await api('/auth/change-password', { method: 'POST', body: JSON.stringify({ currentPassword: form.currentPassword, newPassword: form.newPassword }) });
      setSuccess(result.message); setForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  return <div className="page"><PageHeader eyebrow="Your account" title="Profile and security" description="Keep your sign-in details private and up to date." /><div className="account-grid"><section className="account-card profile-summary"><span>{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><div><h2>{user.name}</h2><p>@{user.username}</p><b>{user.role}</b></div></section><form className="account-card password-card" onSubmit={submit}><div className="section-title"><KeyRound size={20} /><div><h2>Change password</h2><p>Use at least 8 characters.</p></div></div><label>Current password<input type="password" autoComplete="current-password" value={form.currentPassword} onChange={(event) => setForm({ ...form, currentPassword: event.target.value })} required /></label><label>New password<input type="password" autoComplete="new-password" minLength="8" value={form.newPassword} onChange={(event) => setForm({ ...form, newPassword: event.target.value })} required /></label><label>Confirm new password<input type="password" autoComplete="new-password" minLength="8" value={form.confirmPassword} onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })} required /></label>{error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}{success && <div className="form-success"><CheckCircle2 size={16} />{success}</div>}<button className="primary-button" disabled={saving}>{saving ? 'Saving…' : 'Change password'}<Save size={17} /></button></form></div></div>;
}
