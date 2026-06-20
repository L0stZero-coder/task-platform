import { useState } from 'react';
import { BarChart3, ClipboardList, LayoutDashboard, LogOut, Menu, UserRoundCog, Users, Warehouse, X } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

export default function AppLayout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const links = [
    { to: '/board', label: 'Task board', icon: ClipboardList },
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/reports/daily', label: 'Reports', icon: BarChart3, roles: ['admin', 'manager'] },
    { to: '/team', label: 'Team', icon: Users, roles: ['admin', 'manager'] },
    { to: '/account', label: 'My account', icon: UserRoundCog },
  ];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand-row"><div className="brand"><Warehouse size={24} /><span>WYE</span></div><button className="sidebar-close" onClick={() => setOpen(false)}><X size={20} /></button></div>
        <nav>{links.filter((link) => !link.roles || link.roles.includes(user.role)).map(({ to, label, icon: Icon }) => <NavLink key={to} to={to} onClick={() => setOpen(false)}><Icon size={19} />{label}</NavLink>)}</nav>
        <div className="sidebar-foot"><div className="profile"><span className="profile-avatar">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><div><strong>{user.name}</strong><span>{user.role}</span></div></div><button className="icon-button" onClick={logout} title="Sign out"><LogOut size={18} /></button></div>
      </aside>
      {open && <button className="sidebar-scrim" onClick={() => setOpen(false)} aria-label="Close menu" />}
      <main className="workspace"><button className="floating-menu" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={21} /></button><Outlet /></main>
    </div>
  );
}
