import { Search } from 'lucide-react';
import { useState } from 'react';

function initials(name) {
  return name.split(' ').map((part) => part[0]).slice(0, 2).join('');
}

export default function AssigneePicker({ users, value, onChange, label = 'Assign team members' }) {
  const [search, setSearch] = useState('');
  const selected = new Set((value || []).map(Number));
  const query = search.trim().toLowerCase();
  const filteredUsers = users.filter((person) => !query
    || `${person.name} ${person.username || ''} ${person.role}`.toLowerCase().includes(query));

  function toggle(userId) {
    const id = Number(userId);
    onChange(selected.has(id)
      ? [...selected].filter((selectedId) => selectedId !== id)
      : [...selected, id]);
  }

  return <fieldset className="assignee-picker">
    <legend>{label}<span>{selected.size} selected</span></legend>
    {users.length > 0 && <label className="assignee-search"><Search size={14} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search team members" /></label>}
    <div>{filteredUsers.map((person) => <label className={selected.has(Number(person.id)) ? 'selected' : ''} key={person.id}>
      <input type="checkbox" checked={selected.has(Number(person.id))} onChange={() => toggle(person.id)} />
      <b>{initials(person.name)}</b><span>{person.name}{person.role !== 'staff' && <small>{person.role}</small>}{!person.is_active && <small>Inactive</small>}</span>
    </label>)}</div>
    {!users.length && <small className="field-help">Create an active Manager or Staff account before assigning work.</small>}
    {users.length > 0 && !filteredUsers.length && <small className="field-help">No team members match that search.</small>}
  </fieldset>;
}
