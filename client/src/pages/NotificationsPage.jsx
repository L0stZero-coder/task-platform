import { AlertTriangle, Bell, BellRing, CheckCheck, CheckCircle2, Clock3, MessageSquareText, RefreshCw, ShieldAlert, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import PageHeader from '../components/PageHeader.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';

const icons = {
  task_assigned: BellRing,
  recurring_task_created: RefreshCw,
  task_due_soon: Clock3,
  task_overdue: AlertTriangle,
  task_completed: CheckCircle2,
  task_note_added: MessageSquareText,
  task_approval_required: ShieldAlert,
  task_approved: ShieldCheck,
};

function changed() {
  window.dispatchEvent(new Event('wye-notifications-changed'));
}

export default function NotificationsPage() {
  const { notificationRevision } = useRealtime();
  const [notifications, setNotifications] = useState([]);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const result = await api(`/notifications?unreadOnly=${unreadOnly}`);
      setNotifications(result.notifications);
    } catch (requestError) { setError(requestError.message); }
    finally { if (!background) setLoading(false); }
  }, [unreadOnly]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (notificationRevision) load({ background: true });
  }, [load, notificationRevision]);

  async function mark(notification, read = true) {
    try {
      await api(`/notifications/${notification.id}/read`, { method: 'PATCH', body: JSON.stringify({ read }) });
      if (unreadOnly && read) setNotifications((items) => items.filter((item) => item.id !== notification.id));
      else setNotifications((items) => items.map((item) => item.id === notification.id ? { ...item, readAt: read ? new Date().toISOString() : null } : item));
      changed();
    } catch (requestError) { setError(requestError.message); }
  }

  async function markAll() {
    try {
      await api('/notifications/read-all', { method: 'POST' });
      if (unreadOnly) setNotifications([]);
      else setNotifications((items) => items.map((item) => ({ ...item, readAt: item.readAt || new Date().toISOString() })));
      changed();
    } catch (requestError) { setError(requestError.message); }
  }

  const unread = notifications.filter((item) => !item.readAt).length;
  return <div className="page notifications-page">
    <PageHeader eyebrow="Your updates" title="Notifications" description="Assignments, deadlines, notes, and completed work in one place." actions={<button className="secondary-button" onClick={markAll} disabled={!unread}><CheckCheck size={17} />Mark all read</button>} />
    {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
    <div className="notification-toolbar"><label><input type="checkbox" checked={unreadOnly} onChange={(event) => setUnreadOnly(event.target.checked)} />Unread only</label><button className="icon-button bordered" title="Refresh notifications" onClick={load}><RefreshCw size={17} /></button></div>
    {loading ? <div className="loading-state"><RefreshCw className="spin" />Loading notifications…</div> : notifications.length ? <section className="notification-list">{notifications.map((notification) => { const Icon = icons[notification.type] || Bell; return <article className={notification.readAt ? '' : 'unread'} key={notification.id}><span className="notification-icon"><Icon size={18} /></span><div><header><h2>{notification.title}</h2>{!notification.readAt && <b>New</b>}</header><p>{notification.message}</p><time>{new Date(notification.createdAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</time></div><footer>{notification.taskId && <Link className="secondary-button" to={`/tasks/${notification.taskId}`} onClick={() => { if (!notification.readAt) mark(notification); }}>View task</Link>}<button className="notification-read" onClick={() => mark(notification, !notification.readAt)}>{notification.readAt ? 'Mark unread' : 'Mark read'}</button></footer></article>; })}</section> : <section className="empty-page"><Bell size={31} /><h2>All caught up</h2><p>{unreadOnly ? 'You have no unread notifications.' : 'New assignments and deadline reminders will appear here.'}</p></section>}
  </div>;
}
