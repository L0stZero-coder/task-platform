import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Bell, ClipboardList, LayoutDashboard, ListTodo, LogOut, Menu, Repeat2, ShieldAlert, UserRoundCog, Users, Warehouse, X } from 'lucide-react';
import { NavLink, Outlet } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';

export default function AppLayout() {
  const { user, logout } = useAuth();
  const { notificationRevision, taskRevision } = useRealtime();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const canApprove = ['admin', 'manager'].includes(user.role);
  const loadUnread = useCallback(() => {
    api('/notifications/unread-count').then((result) => setUnread(result.unread)).catch(() => {});
  }, []);
  const loadPendingApprovals = useCallback(() => {
    if (!canApprove) return;
    api('/tasks?approvalStatus=pending&archived=exclude')
      .then((result) => setPendingApprovals(result.tasks.length))
      .catch(() => {});
  }, [canApprove]);

  useEffect(() => {
    loadUnread();
    const timer = setInterval(loadUnread, 30_000);
    window.addEventListener('wye-notifications-changed', loadUnread);
    return () => { clearInterval(timer); window.removeEventListener('wye-notifications-changed', loadUnread); };
  }, [loadUnread]);

  useEffect(() => {
    if (notificationRevision) loadUnread();
  }, [loadUnread, notificationRevision]);

  useEffect(() => { loadPendingApprovals(); }, [loadPendingApprovals]);
  useEffect(() => {
    if (taskRevision) loadPendingApprovals();
  }, [loadPendingApprovals, taskRevision]);

  const links = [
    { to: '/board', label: 'Task board', icon: ClipboardList },
    { to: '/my-tasks', label: 'My tasks', icon: ListTodo, roles: ['admin', 'manager'] },
    { to: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { to: '/reports/daily', label: 'Reports', icon: BarChart3, roles: ['admin', 'manager'] },
    { to: '/recurring-tasks', label: 'Recurring tasks', icon: Repeat2, roles: ['admin', 'manager'] },
    { to: '/notifications', label: 'Notifications', icon: Bell, badge: unread },
    { to: '/pending-approvals', label: 'Pending approvals', icon: ShieldAlert, badge: pendingApprovals, roles: ['admin', 'manager'] },
    { to: '/team', label: 'Team', icon: Users, roles: ['admin', 'manager'] },
    { to: '/account', label: 'My account', icon: UserRoundCog },
  ];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand-row"><div className="brand"><Warehouse size={24} /><span>Unitrix</span></div><button className="sidebar-close" onClick={() => setOpen(false)}><X size={20} /></button></div>
        <nav>{links.filter((link) => !link.roles || link.roles.includes(user.role)).map(({ to, label, icon: Icon, badge }) => <NavLink key={to} to={to} onClick={() => setOpen(false)}><Icon size={19} />{label}{badge > 0 && <b className="nav-badge">{badge > 99 ? '99+' : badge}</b>}</NavLink>)}</nav>
        <div className="sidebar-foot"><div className="profile"><span className="profile-avatar">{user.name.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><div><strong>{user.name}</strong><span>{user.role}</span></div></div><button className="icon-button" onClick={logout} title="Sign out"><LogOut size={18} /></button></div>
      </aside>
      {open && <button className="sidebar-scrim" onClick={() => setOpen(false)} aria-label="Close menu" />}
      <main className="workspace"><button className="floating-menu" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={21} /></button><Outlet /></main>
    </div>
  );
}
