import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { RealtimeProvider } from './context/RealtimeContext.jsx';
import AppLayout from './components/AppLayout.jsx';
import AccountPage from './pages/AccountPage.jsx';
import AuditLogPage from './pages/AuditLogPage.jsx';
import BoardPage from './pages/BoardPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import MyTasksPage from './pages/MyTasksPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import PendingApprovalsPage from './pages/PendingApprovalsPage.jsx';
import RecurringTasksPage from './pages/RecurringTasksPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import TeamPage from './pages/TeamPage.jsx';
import TaskPage from './pages/TaskPage.jsx';

function PermissionRoute({ permission, children }) {
  const { hasPermission } = useAuth();
  return hasPermission(permission) ? children : <Navigate to="/board" replace />;
}

function ProtectedApp() {
  const { user, checking } = useAuth();
  if (checking) return <div className="app-loading">Opening Unitrix workspace…</div>;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<Navigate to="/board" replace />} />
        <Route path="board" element={<BoardPage />} />
        <Route path="my-tasks" element={<PermissionRoute permission="tasks.edit"><MyTasksPage /></PermissionRoute>} />
        <Route path="tasks/:taskId" element={<TaskPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="pending-approvals" element={<PermissionRoute permission="tasks.approve"><PendingApprovalsPage /></PermissionRoute>} />
        <Route path="recurring-tasks" element={<PermissionRoute permission="recurring.manage"><RecurringTasksPage /></PermissionRoute>} />
        <Route path="reports" element={<PermissionRoute permission="reports.view"><Navigate to="/reports/daily" replace /></PermissionRoute>} />
        <Route path="reports/:reportType" element={<PermissionRoute permission="reports.view"><ReportsPage /></PermissionRoute>} />
        <Route path="team" element={<PermissionRoute permission="team.view"><TeamPage /></PermissionRoute>} />
        <Route path="audit" element={<PermissionRoute permission="audit.view"><AuditLogPage /></PermissionRoute>} />
        <Route path="settings" element={<PermissionRoute permission="settings.manage"><SettingsPage /></PermissionRoute>} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

function AppRoutes() {
  const { user, checking } = useAuth();
  return (
    <Routes>
      <Route path="/login" element={checking ? <div className="app-loading">Opening Unitrix workspace…</div> : user ? <Navigate to="/board" replace /> : <LoginPage />} />
      <Route path="/*" element={<ProtectedApp />} />
    </Routes>
  );
}

export default function App() {
  return <BrowserRouter><AuthProvider><RealtimeProvider><AppRoutes /></RealtimeProvider></AuthProvider></BrowserRouter>;
}
