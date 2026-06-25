import { AlertTriangle, Archive, ArrowLeft, CalendarDays, Camera, CheckCircle2, Clock3, Download, Edit3, Image, MessageSquare, RefreshCw, Repeat2, RotateCcw, Save, ShieldAlert, ShieldCheck, Star, Trash2, Upload, UserCheck, UserRound, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, blobApi } from '../api.js';
import AssigneePicker from '../components/AssigneePicker.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { boardColumns } from './BoardPage.jsx';

function toDateInput(value) {
  if (!value) return '';
  const date = new Date(value);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function formatDate(value, includeTime = false) {
  if (!value) return 'Not set';
  return new Date(value).toLocaleString('en-GB', includeTime
    ? { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: 'numeric', month: 'short', year: 'numeric' });
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / 1024 / 102.4) / 10} MB`;
}

function AttachmentPreview({ taskId, attachment }) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    let active = true;
    let objectUrl = '';
    blobApi(`/tasks/${taskId}/attachments/${attachment.id}/content`)
      .then(({ blob }) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.id, taskId]);
  if (!url) return <span className="attachment-thumb"><Image size={18} /></span>;
  return <img className="attachment-thumb" src={url} alt={attachment.fileName} />;
}

function activityText(item) {
  const details = typeof item.details === 'string' ? JSON.parse(item.details) : (item.details || {});
  const labels = {
    'task.created': 'created this task',
    'task.note_added': 'added a note',
    'task.archived': 'archived this task',
    'task.restored': 'restored this task',
    'task.performance_feedback_added': 'added performance feedback',
    'task.approved': 'approved this task for reporting',
  };
  if (item.action === 'task.status_changed') {
    const from = boardColumns.find((column) => column.id === details.from)?.title || details.from;
    const to = boardColumns.find((column) => column.id === details.to)?.title || details.to;
    return `${details.scope === 'personal' ? 'moved their assignment' : 'moved all assignments'} from ${from} to ${to}`;
  }
  if (item.action === 'task.updated') {
    const names = { assignedUserIds: 'assignees', teamLeaderUserId: 'Team Leader', dueDate: 'due date', title: 'title', description: 'description', priority: 'priority' };
    const fields = (details.fields || []).map((field) => names[field] || field);
    return `updated ${fields.join(', ') || 'task details'}`;
  }
  return labels[item.action] || item.action.replace('task.', '').replaceAll('_', ' ');
}

export default function TaskPage() {
  const { taskId } = useParams();
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const { lastTaskEvent } = useRealtime();
  const [data, setData] = useState(null);
  const [users, setUsers] = useState([]);
  const [editForm, setEditForm] = useState(null);
  const [note, setNote] = useState('');
  const [feedbackDrafts, setFeedbackDrafts] = useState({});
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const canEditTask = hasPermission('tasks.edit');
  const canApproveTask = hasPermission('tasks.approve');
  const canArchiveTask = hasPermission('tasks.archive');
  const canDeleteTask = hasPermission('tasks.delete');

  const load = useCallback(async ({ background = false } = {}) => {
    if (!background) setLoading(true);
    setError('');
    try {
      const requests = [api(`/tasks/${taskId}`)];
      if (canEditTask) requests.push(api('/users'));
      const [taskData, userData] = await Promise.all(requests);
      setData(taskData);
      if (userData) setUsers(userData.users);
      setEditForm({
        title: taskData.task.title,
        description: taskData.task.description || '',
        priority: taskData.task.priority,
        assignedUserIds: taskData.task.assignedUserIds || [],
        teamLeaderUserId: taskData.task.teamLeaderUserId || '',
        dueDate: toDateInput(taskData.task.dueDate),
      });
      setFeedbackDrafts(Object.fromEntries((taskData.feedback || []).map((item) => [item.revieweeUserId, {
        rating: String(item.rating),
        comment: item.comment,
      }])));
    } catch (requestError) {
      setError(requestError.message);
      if (requestError.status === 403 || requestError.status === 404) setData(null);
    } finally {
      if (!background) setLoading(false);
    }
  }, [canEditTask, taskId]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!lastTaskEvent) return;
    if (lastTaskEvent.taskId && Number(lastTaskEvent.taskId) !== Number(taskId)) return;
    if (editing || saving) {
      setNotice('This task changed on another device. Finish or cancel editing to refresh it.');
      return;
    }
    load({ background: true });
  }, [editing, lastTaskEvent, load, saving, taskId]);

  const activeTeam = users.filter((person) => (['manager', 'staff'].includes(person.role) || Number(person.id) === Number(user.id))
    && (person.is_active || data?.task.assignedUserIds?.includes(Number(person.id))));
  const leaderCandidates = activeTeam.filter((person) => person.role === 'staff' && person.is_active
    && editForm?.assignedUserIds.map(Number).includes(Number(person.id)));

  function setEditAssignees(assignedUserIds) {
    const leaderStillAssigned = assignedUserIds.map(Number).includes(Number(editForm.teamLeaderUserId));
    setEditForm({ ...editForm, assignedUserIds, teamLeaderUserId: leaderStillAssigned ? editForm.teamLeaderUserId : '' });
  }

  async function updateStatus(status) {
    setSaving(true); setError('');
    try {
      const result = await api(`/tasks/${taskId}/status`, { method: 'PATCH', body: JSON.stringify({ status }) });
      setData((current) => ({ ...current, task: result.task }));
      setNotice('Task status updated.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function saveDetails(event) {
    event.preventDefault(); setSaving(true); setError('');
    try {
      const result = await api(`/tasks/${taskId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editForm,
          assignedUserIds: editForm.assignedUserIds.map(Number),
          teamLeaderUserId: editForm.teamLeaderUserId ? Number(editForm.teamLeaderUserId) : null,
          dueDate: editForm.dueDate ? new Date(editForm.dueDate).toISOString() : null,
        }),
      });
      setData((current) => ({ ...current, task: result.task }));
      setEditing(false); setNotice('Task details saved.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function addNote(event) {
    event.preventDefault();
    if (!note.trim()) return;
    setSaving(true); setError('');
    try {
      const result = await api(`/tasks/${taskId}/notes`, { method: 'POST', body: JSON.stringify({ note }) });
      setData((current) => ({ ...current, notes: [result.note, ...current.notes] }));
      setNote(''); setNotice('Note added.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function uploadAttachment(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setUploadingAttachment(true); setError('');
    try {
      if (!file.type.startsWith('image/')) throw new Error('Please choose a photo/image file.');
      const dataBase64 = await fileToBase64(file);
      const result = await api(`/tasks/${taskId}/attachments`, {
        method: 'POST',
        body: JSON.stringify({ fileName: file.name, mimeType: file.type, dataBase64 }),
      });
      setData((current) => ({ ...current, attachments: [result.attachment, ...(current.attachments || [])] }));
      setNotice('Photo attached to this task.');
      await load({ background: true });
    } catch (requestError) { setError(requestError.message); }
    finally { setUploadingAttachment(false); }
  }

  async function downloadAttachment(attachment) {
    setError('');
    try {
      const { blob } = await blobApi(`/tasks/${taskId}/attachments/${attachment.id}/content`);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = attachment.fileName;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (requestError) { setError(requestError.message); }
  }

  async function deleteAttachment(attachment) {
    if (!window.confirm(`Remove photo “${attachment.fileName}” from this task?`)) return;
    setSaving(true); setError('');
    try {
      await api(`/tasks/${taskId}/attachments/${attachment.id}`, { method: 'DELETE' });
      setData((current) => ({ ...current, attachments: current.attachments.filter((item) => Number(item.id) !== Number(attachment.id)) }));
      setNotice('Photo removed.');
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function saveFeedback(event, revieweeUserId) {
    event.preventDefault();
    const draft = feedbackDrafts[revieweeUserId] || { rating: '3', comment: '' };
    if (!draft.comment.trim()) return;
    setSaving(true); setError('');
    try {
      await api(`/tasks/${taskId}/feedback/${revieweeUserId}`, {
        method: 'PUT',
        body: JSON.stringify({ rating: Number(draft.rating), comment: draft.comment }),
      });
      setNotice('Performance feedback saved.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function setArchived(archived) {
    setSaving(true); setError('');
    try {
      const result = await api(`/tasks/${taskId}/archive`, { method: 'PATCH', body: JSON.stringify({ archived }) });
      setData((current) => ({ ...current, task: result.task }));
      setNotice(archived ? 'Task archived.' : 'Task restored.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function approveTask() {
    setSaving(true); setError('');
    try {
      const result = await api(`/tasks/${taskId}/approval`, { method: 'PATCH' });
      setData((current) => ({ ...current, task: result.task }));
      setNotice('Task approved and added to reports and CSV exports.');
      await load();
    } catch (requestError) { setError(requestError.message); }
    finally { setSaving(false); }
  }

  async function deleteTask() {
    if (!window.confirm('Permanently delete this task and all of its notes and status history?')) return;
    setSaving(true); setError('');
    try {
      await api(`/tasks/${taskId}`, { method: 'DELETE' });
      navigate('/board');
    } catch (requestError) { setError(requestError.message); setSaving(false); }
  }

  if (loading) return <div className="page"><div className="loading-state"><RefreshCw className="spin" />Loading task…</div></div>;
  if (!data) return <div className="page"><Link className="back-link" to="/board"><ArrowLeft size={16} />Back to board</Link><div className="empty-page"><AlertTriangle /><h2>{error || 'Task not found'}</h2></div></div>;

  const { task, notes, activity, history, feedback = [], attachments = [] } = data;
  const archived = Boolean(task.archivedAt);
  const pendingApproval = task.approvalStatus === 'pending';
  const overdue = task.dueDate && new Date(task.dueDate) < new Date() && task.status !== 'completed';
  const individualStatus = Boolean(task.recurringScheduleId);
  const personalRecurringStatus = individualStatus && task.assignedUserIds.includes(Number(user.id));
  const isTeamLeader = user.role === 'staff' && Number(task.teamLeaderUserId) === Number(user.id);
  const feedbackTargets = task.assignees.filter((assignee) => Number(assignee.id) !== Number(task.teamLeaderUserId)
    && assignee.role === 'staff');
  const statusLabel = (status) => boardColumns.find((column) => column.id === status)?.title || status;

  return (
    <div className="page task-detail-page">
      <Link className="back-link" to="/board"><ArrowLeft size={16} />Back to task board</Link>
      <header className="task-detail-header"><div><div className="task-heading-meta"><span className={`priority ${task.priority}`}>{task.priority}</span><span>Task #{task.id}</span>{pendingApproval && <span className="pending-badge"><ShieldAlert size={11} />Pending approval</span>}{task.recurringScheduleId && <span className="recurring-badge"><Repeat2 size={11} />Recurring</span>}{archived && <span className="archived-badge"><Archive size={12} />Archived</span>}</div><h1>{task.title}</h1><p>Created by {task.creatorName} on {formatDate(task.createdAt)}.</p></div>{(canEditTask || canApproveTask) && !archived && <div className="task-header-actions">{pendingApproval && canApproveTask && <button className="primary-button" disabled={saving} onClick={approveTask}><ShieldCheck size={16} />Approve task</button>}{canEditTask && <button className="secondary-button" onClick={() => setEditing(!editing)}><Edit3 size={16} />{editing ? 'Cancel editing' : 'Edit task'}</button>}</div>}</header>
      {error && <div className="notice"><AlertTriangle size={17} />{error}<button onClick={() => setError('')}><X size={16} /></button></div>}
      {notice && <div className="notice success"><CheckCircle2 size={17} />{notice}<button onClick={() => setNotice('')}><X size={16} /></button></div>}
      {pendingApproval && <div className="approval-banner"><ShieldAlert size={18} /><div><strong>Waiting for Manager or Admin approval</strong><span>The team can continue working. This task is excluded from performance reports and CSV exports until approved.</span></div></div>}
      {archived && <div className="archive-banner"><Archive size={18} /><div><strong>This task is archived</strong><span>Restore it to change status, edit details, or add notes.</span></div></div>}
      <div className="task-detail-grid">
        <main className="task-main-column">
          <section className="detail-card status-card"><div><span className="eyebrow">{individualStatus ? (personalRecurringStatus ? 'Your stage' : 'Overall stage') : 'Current stage'}</span><h2>{statusLabel(task.status)}</h2>{individualStatus && <p>{personalRecurringStatus ? 'Your teammates keep their own status.' : 'Changing this moves every assignee.'}</p>}</div><label>Status<select value={task.status} disabled={saving || archived} onChange={(event) => updateStatus(event.target.value)}>{boardColumns.map((column) => <option key={column.id} value={column.id}>{column.title}</option>)}</select></label></section>
          <section className="detail-card">
            <div className="section-heading"><div><span className="eyebrow">Task information</span><h2>Details</h2></div></div>
            {editing ? <form className="task-edit-form" onSubmit={saveDetails}><label>Title<input value={editForm.title} onChange={(event) => setEditForm({ ...editForm, title: event.target.value })} required /></label><label>Description<textarea rows="5" value={editForm.description} onChange={(event) => setEditForm({ ...editForm, description: event.target.value })} /></label><div className="form-grid"><label>Priority<select value={editForm.priority} onChange={(event) => setEditForm({ ...editForm, priority: event.target.value })}><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option><option value="urgent">Urgent</option></select></label><label>Due date<input type="datetime-local" value={editForm.dueDate} onChange={(event) => setEditForm({ ...editForm, dueDate: event.target.value })} /></label></div><AssigneePicker users={activeTeam} value={editForm.assignedUserIds} onChange={setEditAssignees} /><label>Team Leader<select value={editForm.teamLeaderUserId} onChange={(event) => setEditForm({ ...editForm, teamLeaderUserId: event.target.value })}><option value="">No Team Leader</option>{leaderCandidates.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select><small className="field-help">The Team Leader must be an assigned Staff member.</small></label><button className="primary-button" disabled={saving}><Save size={16} />{saving ? 'Saving…' : 'Save task'}</button></form> : <><p className="task-description">{task.description || 'No description has been added.'}</p><div className="detail-facts"><div><UserRound size={17} /><span>Assigned team<strong>{task.assigneeName || 'Unassigned'}</strong></span></div><div><UserCheck size={17} /><span>Team Leader<strong>{task.teamLeaderName || 'Not assigned'}</strong></span></div><div className={overdue ? 'overdue' : ''}><CalendarDays size={17} /><span>Due date<strong>{formatDate(task.dueDate, true)}</strong></span></div><div><Clock3 size={17} /><span>Last updated<strong>{formatDate(task.updatedAt, true)}</strong></span></div>{task.approvalStatus === 'approved' && <div><ShieldCheck size={17} /><span>Approved by<strong>{task.approvedByName || 'System'} · {formatDate(task.approvedAt, true)}</strong></span></div>}{task.scheduledFor && <div><Repeat2 size={17} /><span>Scheduled for<strong>{formatDate(task.scheduledFor, true)}</strong></span></div>}</div>{individualStatus && task.assignees.length > 0 && <div className="assignee-progress"><span className="eyebrow">Individual progress</span>{task.assignees.map((assignee) => <div key={assignee.id}><strong>{assignee.name}</strong><em className={`member-status ${assignee.status}`}>{statusLabel(assignee.status)}</em></div>)}</div>}</>}
          </section>
          <section className="detail-card attachments-card">
            <div className="section-heading"><div><span className="eyebrow">Photo evidence</span><h2>Attachments <small>{attachments.length}</small></h2></div><Camera size={19} /></div>
            {!archived && <label className="attachment-upload"><Upload size={16} /><span>{uploadingAttachment ? 'Uploading photo…' : 'Attach photo'}</span><input type="file" accept="image/*" disabled={uploadingAttachment || saving} onChange={uploadAttachment} /></label>}
            <div className="attachment-grid">
              {attachments.map((attachment) => (
                <article key={attachment.id} className="attachment-card">
                  <AttachmentPreview taskId={taskId} attachment={attachment} />
                  <div><strong>{attachment.fileName}</strong><span>{attachment.userName} · {formatBytes(attachment.fileSize)} · {formatDate(attachment.createdAt, true)}</span></div>
                  <footer><button className="icon-button bordered" title="Download photo" onClick={() => downloadAttachment(attachment)}><Download size={15} /></button>{(Number(attachment.userId) === Number(user.id) || canDeleteTask) && <button className="icon-button bordered schedule-delete" title="Delete photo" onClick={() => deleteAttachment(attachment)}><Trash2 size={15} /></button>}</footer>
                </article>
              ))}
              {!attachments.length && <div className="empty-notes"><Image size={20} />No photos attached yet.</div>}
            </div>
          </section>
          {(task.teamLeaderUserId || feedback.length > 0) && <section className="detail-card feedback-card">
            <div className="section-heading"><div><span className="eyebrow">Team Leader review</span><h2>Performance feedback <small>{feedback.length}</small></h2></div><Star size={19} /></div>
            {isTeamLeader && !archived && <div className="feedback-forms">{feedbackTargets.map((assignee) => {
              const existing = feedback.find((item) => Number(item.revieweeUserId) === Number(assignee.id));
              const draft = feedbackDrafts[assignee.id] || { rating: String(existing?.rating || 3), comment: existing?.comment || '' };
              return <form key={assignee.id} onSubmit={(event) => saveFeedback(event, assignee.id)}><header><strong>{assignee.name}</strong>{existing && <span>Feedback saved</span>}</header><label>Performance rating<select value={draft.rating} onChange={(event) => setFeedbackDrafts({ ...feedbackDrafts, [assignee.id]: { ...draft, rating: event.target.value } })}><option value="1">1 - Needs improvement</option><option value="2">2 - Developing</option><option value="3">3 - Good</option><option value="4">4 - Very good</option><option value="5">5 - Excellent</option></select></label><label>Feedback<textarea rows="3" maxLength="2000" value={draft.comment} onChange={(event) => setFeedbackDrafts({ ...feedbackDrafts, [assignee.id]: { ...draft, comment: event.target.value } })} placeholder="Describe performance, strengths, and improvements…" required /></label><button className="primary-button" disabled={saving || !draft.comment.trim()}><Save size={15} />{existing ? 'Update feedback' : 'Save feedback'}</button></form>;
            })}{!feedbackTargets.length && <p className="empty-activity">Assign another Staff member to this task before giving feedback.</p>}</div>}
            {!isTeamLeader && <div className="feedback-list">{feedback.map((item) => <article key={item.id}><header><strong>{item.revieweeName}</strong><span>{'★'.repeat(item.rating)}{'☆'.repeat(5 - item.rating)}</span></header><p>{item.comment}</p><small>Reviewed by {item.reviewerName} · {formatDate(item.updatedAt, true)}</small></article>)}{!feedback.length && <p className="empty-activity">No performance feedback has been added yet.</p>}</div>}
          </section>}
          <section className="detail-card notes-card"><div className="section-heading"><div><span className="eyebrow">Team conversation</span><h2>Notes <small>{notes.length}</small></h2></div></div>{!archived && <form className="note-form" onSubmit={addNote}><textarea rows="3" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Add an update or useful warehouse detail…" maxLength="2000" required /><div><span>{note.length}/2000</span><button className="primary-button" disabled={saving || !note.trim()}><MessageSquare size={16} />Add note</button></div></form>}<div className="notes-list">{notes.map((item) => <article key={item.id}><span>{item.userName.split(' ').map((part) => part[0]).slice(0, 2).join('')}</span><div><header><strong>{item.userName}</strong><em>{item.userRole}</em><time>{formatDate(item.createdAt, true)}</time></header><p>{item.note}</p></div></article>)}{!notes.length && <div className="empty-notes"><MessageSquare size={20} />No notes yet.</div>}</div></section>
        </main>
        <aside className="task-side-column">
          <section className="detail-card activity-card"><div className="section-heading"><div><span className="eyebrow">Audit trail</span><h2>Activity</h2></div></div><div className="activity-list">{activity.map((item) => <article key={item.id}><span /><div><p><strong>{item.userName || 'System'}</strong> {activityText(item)}</p><time>{formatDate(item.createdAt, true)}</time></div></article>)}{!activity.length && <p className="empty-activity">No activity recorded.</p>}</div></section>
          <section className="detail-card history-card"><div className="section-heading"><div><span className="eyebrow">Movement</span><h2>Status history</h2></div></div>{history.map((item) => <article key={item.id}><span>{boardColumns.find((column) => column.id === item.oldStatus)?.title || 'New'}</span><b>→</b><span>{boardColumns.find((column) => column.id === item.newStatus)?.title}</span><small>{item.changedByName}<br />{formatDate(item.changedAt, true)}</small></article>)}{!history.length && <p className="empty-activity">No status changes yet.</p>}</section>
          {(canArchiveTask || canDeleteTask) && <section className="detail-card admin-task-actions"><span className="eyebrow">Task controls</span><h2>{archived ? 'Restore or permanently delete' : 'Permanently delete task'}</h2><p>{archived ? 'Restore this task to active work, or remove it and its task records permanently.' : 'Permanent deletion removes this task, its notes, assignments, feedback, photos, and status history.'}</p>{canArchiveTask && <button className="secondary-button" disabled={saving} onClick={() => setArchived(!archived)}>{archived ? <RotateCcw size={16} /> : <Archive size={16} />}{archived ? 'Restore task' : 'Archive task'}</button>}{canDeleteTask && <button className="danger-button" disabled={saving} onClick={deleteTask}><Trash2 size={16} />Delete permanently</button>}</section>}
        </aside>
      </div>
    </div>
  );
}
