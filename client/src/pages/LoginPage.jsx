import { AlertTriangle, ChevronRight, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';

export default function LoginPage() {
  const { login } = useAuth();
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  async function submit(event) { event.preventDefault(); setLoading(true); setError(''); try { login(await api('/auth/login', { method: 'POST', body: JSON.stringify(form) })); } catch (requestError) { setError(requestError.message); } finally { setLoading(false); } }
  return <main className="login-page"><section className="login-story"><div className="brand brand-light"><Warehouse size={25} /><span>Unitrix</span></div><div className="story-copy"><span className="eyebrow">Warehouse operations</span><h1>Every task.<br />Clearly moving.</h1><p>A focused workspace for the team on the floor and the people keeping work on track.</p></div><div className="story-status"><span className="pulse" /> Built for fast-moving warehouse teams</div></section><section className="login-panel"><form className="login-card" onSubmit={submit}><div className="mobile-brand brand"><Warehouse size={24} /><span>Unitrix</span></div><span className="eyebrow">Welcome back</span><h2>Sign in to your workspace</h2><p className="muted">Use the credentials provided by your warehouse administrator.</p><label>Username<input autoComplete="username" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} required /></label><label>Password<input type="password" autoComplete="current-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} required /></label>{error && <div className="form-error"><AlertTriangle size={16} />{error}</div>}<button className="primary-button wide" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}<ChevronRight size={18} /></button></form></section></main>;
}
