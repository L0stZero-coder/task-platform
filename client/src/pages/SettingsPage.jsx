import { AlertTriangle, CheckCircle2, RefreshCw, Save, Settings, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';

const editableRoles = ['manager', 'staff'];

export default function SettingsPage() {
  const [workspace, setWorkspace] = useState({ organizationName: '', warehouseName: '', presentationMessage: '' });
  const [catalog, setCatalog] = useState([]);
  const [rolePermissions, setRolePermissions] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/settings');
      setWorkspace(data.workspace);
      setCatalog(data.permissionCatalog);
      setRolePermissions(data.rolePermissions);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function toggle(role, permissionKey) {
    setRolePermissions((current) => ({
      ...current,
      [role]: {
        ...current[role],
        [permissionKey]: !current[role]?.[permissionKey],
      },
    }));
  }

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const data = await api('/settings', {
        method: 'PATCH',
        body: JSON.stringify({ workspace, rolePermissions }),
      });
      setWorkspace(data.workspace);
      setCatalog(data.permissionCatalog);
      setRolePermissions(data.rolePermissions);
      setNotice('Settings saved. Users may need to refresh or sign in again to see permission changes.');
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="page settings-page">
      <PageHeader eyebrow="Admin controls" title="Settings and permissions" description="Prepare Unitrix for presentation and control what each role can access." actions={<button className="icon-button bordered" onClick={load} title="Refresh settings"><RefreshCw size={18} /></button>} />
      {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      {notice && <div className="notice success"><CheckCircle2 size={17} />{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}
      {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading settings…</div> : (
        <form onSubmit={save}>
          <section className="settings-grid">
            <article className="settings-card">
              <div className="section-title"><Settings size={20} /><div><h2>Workspace presentation</h2><p>These labels help the app feel prepared for a director demo.</p></div></div>
              <label>Organisation / product name<input value={workspace.organizationName} onChange={(event) => setWorkspace({ ...workspace, organizationName: event.target.value })} required /></label>
              <label>Warehouse name<input value={workspace.warehouseName} onChange={(event) => setWorkspace({ ...workspace, warehouseName: event.target.value })} required /></label>
              <label>Presentation message<textarea rows="3" maxLength="240" value={workspace.presentationMessage} onChange={(event) => setWorkspace({ ...workspace, presentationMessage: event.target.value })} /></label>
            </article>
            <article className="settings-card permission-card">
              <div className="section-title"><ShieldCheck size={20} /><div><h2>Role permissions</h2><p>Admin permissions are locked for safety. Manager and Staff permissions can be adjusted.</p></div></div>
              <div className="permission-table">
                <div className="permission-row permission-head"><span>Permission</span>{editableRoles.map((role) => <b key={role}>{role}</b>)}</div>
                {catalog.map((permission) => (
                  <div className="permission-row" key={permission.key}>
                    <span><strong>{permission.label}</strong><small>{permission.description}</small></span>
                    {editableRoles.map((role) => (
                      <label className="switch" key={`${role}-${permission.key}`}>
                        <input
                          type="checkbox"
                          checked={Boolean(rolePermissions[role]?.[permission.key])}
                          disabled={permission.key === 'settings.manage'}
                          onChange={() => toggle(role, permission.key)}
                        />
                        <em />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
              <p className="settings-warning">Tip: keep Staff access narrow for live use. For a director demo, temporarily enabling Audit Log for Managers can be useful.</p>
            </article>
          </section>
          <div className="settings-actions"><button className="primary-button" disabled={saving}><Save size={17} />{saving ? 'Saving…' : 'Save settings'}</button></div>
        </form>
      )}
    </div>
  );
}
