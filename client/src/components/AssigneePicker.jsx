function initials(name) {
  return name.split(' ').map((part) => part[0]).slice(0, 2).join('');
}

export default function AssigneePicker({ users, value, onChange, label = 'Assign team members' }) {
  const selected = new Set((value || []).map(Number));

  function toggle(userId) {
    const id = Number(userId);
    onChange(selected.has(id)
      ? [...selected].filter((selectedId) => selectedId !== id)
      : [...selected, id]);
  }

  return <fieldset className="assignee-picker">
    <legend>{label}<span>{selected.size} selected</span></legend>
    <div>{users.map((person) => <label className={selected.has(Number(person.id)) ? 'selected' : ''} key={person.id}>
      <input type="checkbox" checked={selected.has(Number(person.id))} onChange={() => toggle(person.id)} />
      <b>{initials(person.name)}</b><span>{person.name}{person.role === 'manager' && <small>Manager</small>}{!person.is_active && <small>Inactive</small>}</span>
    </label>)}</div>
    {!users.length && <small className="field-help">Create an active Manager or Staff account before assigning work.</small>}
  </fieldset>;
}
