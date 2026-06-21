import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { RealtimeProvider } from './context/RealtimeContext.jsx';
import AppLayout from './components/AppLayout.jsx';
import AccountPage from './pages/AccountPage.jsx';
import BoardPage from './pages/BoardPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import MyTasksPage from './pages/MyTasksPage.jsx';
import NotFoundPage from './pages/NotFoundPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import PendingApprovalsPage from './pages/PendingApprovalsPage.jsx';
import RecurringTasksPage from './pages/RecurringTasksPage.jsx';
import ReportsPage from './pages/ReportsPage.jsx';
import TeamPage from './pages/TeamPage.jsx';
import TaskPage from './pages/TaskPage.jsx';

function RoleRoute({ roles, children }) {
  const { user } = useAuth();
  return roles.includes(user.role) ? children : <Navigate to="/board" replace />;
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
        <Route path="my-tasks" element={<RoleRoute roles={['admin', 'manager']}><MyTasksPage /></RoleRoute>} />
        <Route path="tasks/:taskId" element={<TaskPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="notifications" element={<NotificationsPage />} />
        <Route path="pending-approvals" element={<RoleRoute roles={['admin', 'manager']}><PendingApprovalsPage /></RoleRoute>} />
        <Route path="recurring-tasks" element={<RoleRoute roles={['admin', 'manager']}><RecurringTasksPage /></RoleRoute>} />
        <Route path="reports" element={<RoleRoute roles={['admin', 'manager']}><Navigate to="/reports/daily" replace /></RoleRoute>} />
        <Route path="reports/:reportType" element={<RoleRoute roles={['admin', 'manager']}><ReportsPage /></RoleRoute>} />
        <Route path="team" element={<RoleRoute roles={['admin', 'manager']}><TeamPage /></RoleRoute>} />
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
