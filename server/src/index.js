import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { networkInterfaces } from 'node:os';
import { checkDatabase } from './config/database.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import eventRoutes from './routes/events.js';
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
const configuredOrigins = new Set(
  (process.env.CLIENT_URLS || process.env.CLIENT_URL || 'http://localhost:5174')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);
configuredOrigins.add('http://localhost:5174');
configuredOrigins.add('http://127.0.0.1:5174');

function isPrivateLanOrigin(origin) {
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol) || url.port !== '5174') return false;
    const octets = url.hostname.split('.').map(Number);
    if (octets.length !== 4 || octets.some((value) => !Number.isInteger(value) || value < 0 || value > 255)) return false;
    return octets[0] === 10
      || (octets[0] === 192 && octets[1] === 168)
      || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31);
  } catch {
    return false;
  }
}

function lanAddresses() {
  return Object.values(networkInterfaces())
    .flat()
    .filter((address) => address && address.family === 'IPv4' && !address.internal)
    .map((address) => address.address);
}

app.use(helmet());
app.use(cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.has(origin) || isPrivateLanOrigin(origin)) return callback(null, true);
    return callback(new Error('This website origin is not allowed to access the API.'));
  },
}));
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
app.use('/api/events', authenticate, eventRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);
app.use('/api/notifications', authenticate, notificationRoutes);
app.use('/api/recurring-tasks', authenticate, recurringTaskRoutes);
app.use('/api/reports', authenticate, reportRoutes);
app.use('/api/tasks', authenticate, taskRoutes);
app.use('/api/users', authenticate, userRoutes);
app.use(notFound);
app.use(errorHandler);

app.listen(port, '0.0.0.0', () => {
  console.log(`Unitrix Task Platform API listening on http://localhost:${port}`);
  for (const address of lanAddresses()) console.log(`Unitrix LAN API: http://${address}:${port}`);
  startAutomation();
});
