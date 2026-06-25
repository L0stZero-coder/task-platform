import { AlertTriangle, KeyRound, Pencil, Plus, RefreshCw, ShieldCheck, UserCheck, Users, UserX, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import UserModal from '../components/UserModal.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export default function TeamPage() {
  const { user, hasPermission } = useAuth();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState(null);
  const canManageAccounts = hasPermission('team.manage');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/users');
      setPeople(data.users);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  function saved(person, action) {
    if (action === 'created') setPeople((current) => [...current, person].sort((a, b) => a.name.localeCompare(b.name)));
    if (action === 'updated') setPeople((current) => current.map((item) => Number(item.id) === Number(person.id) ? person : item));
    setNotice(action === 'password' ? `Password reset for ${person.name}.` : action === 'created' ? `${person.name} can now sign in.` : `${person.name}'s account was updated.`);
    setModal(null);
  }

  const activeCount = people.filter((person) => person.is_active).length;

  return (
    <div className="page">
      <PageHeader
        eyebrow="People and access"
        title="Warehouse team"
        description={`${activeCount} active account${activeCount === 1 ? '' : 's'} in this workspace.`}
        actions={canManageAccounts && <button className="primary-button" onClick={() => setModal({ mode: 'create' })}><Plus size={18} />Add person</button>}
      />
      {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      {notice && <div className="notice success"><UserCheck size={17} />{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}
      {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading team…</div> : (
        <div className="team-grid">
          {people.map((person) => (
            <article className={`person-card ${person.is_active ? '' : 'inactive'}`} key={person.id}>
              <span>{person.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span>
              <div className="person-details">
                <h2>{person.name}{Number(person.id) === Number(user.id) && <em>You</em>}</h2>
                <p>@{person.username}</p>
                <small className={person.is_active ? 'active' : ''}>{person.is_active ? <UserCheck size={11} /> : <UserX size={11} />}{person.is_active ? 'Active' : 'Inactive'}</small>
              </div>
              <div className="person-role"><ShieldCheck size={13} /><b>{person.role}</b></div>
              {canManageAccounts && (
                <div className="person-actions">
                  <button className="icon-button bordered" onClick={() => setModal({ mode: 'edit', person })} title={`Edit ${person.name}`}><Pencil size={15} /></button>
                  <button className="icon-button bordered" onClick={() => setModal({ mode: 'reset', person })} title={`Reset ${person.name}'s password`}><KeyRound size={15} /></button>
                </div>
              )}
            </article>
          ))}
          {!people.length && <div className="empty-page"><Users /><h2>No team members yet</h2></div>}
        </div>
      )}
      {modal && <UserModal mode={modal.mode} person={modal.person} onClose={() => setModal(null)} onSaved={saved} />}
    </div>
  );
}
