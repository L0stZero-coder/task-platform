import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { checkDatabase } from './config/database.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import notificationRoutes from './routes/notifications.js';
import recurringTaskRoutes from './routes/recurringTasks.js';
import reportRoutes from './routes/reports.js';
import taskRoutes from './routes/tasks.js';
import userRoutes from './routes/users.js';
import { startAutomation } from './services/automation.js';

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 24) {
  console.error('JWT_SECRET must be configured with at least 24 characters.');
  process.exit(1);
}

const app = express();
const port = Number(process.env.PORT || 4000);

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5174' }));
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', async (req, res) => {
  try {
    await checkDatabase();
    res.json({ status: 'ok', database: 'connected' });
  } catch {
    res.status(503).json({ status: 'error', database: 'unavailable' });
  }
});

app.use('/api/auth', authRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);
app.use('/api/notifications', authenticate, notificationRoutes);
app.use('/api/recurring-tasks', authenticate, recurringTaskRoutes);
app.use('/api/reports', authenticate, reportRoutes);
app.use('/api/tasks', authenticate, taskRoutes);
app.use('/api/users', authenticate, userRoutes);
app.use(notFound);
app.use(errorHandler);

app.listen(port, () => {
  console.log(`WYE Task Platform API listening on http://localhost:${port}`);
  startAutomation();
});
