import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDatabase } from './config/database.js';
import { authenticate } from './middleware/auth.js';
import { errorHandler, notFound } from './middleware/errors.js';
import auditRoutes from './routes/audit.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import eventRoutes from './routes/events.js';
import notificationRoutes from './routes/notifications.js';
import recurringTaskRoutes from './routes/recurringTasks.js';
import reportRoutes from './routes/reports.js';
import settingsRoutes from './routes/settings.js';
import taskRoutes from './routes/tasks.js';
import userRoutes from './routes/users.js';
import { startAutomation } from './services/automation.js';

const isProduction = process.env.NODE_ENV === 'production';
const minimumJwtSecretLength = isProduction ? 32 : 24;

function envFlag(name, defaultValue = false) {
  const value = process.env[name];
  if (value === undefined) return defaultValue;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < minimumJwtSecretLength) {
  console.error(`JWT_SECRET must be configured with at least ${minimumJwtSecretLength} characters.`);
  process.exit(1);
}

const app = express();
const port = Number(process.env.PORT || 4000);
const allowDevOrigins = envFlag('ALLOW_DEV_ORIGINS', !isProduction);
const allowLanOrigins = envFlag('ALLOW_LAN_ORIGINS', !isProduction);
const allowInsecureProductionOrigins = envFlag('ALLOW_INSECURE_PRODUCTION_ORIGINS', false);
const trustProxy = envFlag('TRUST_PROXY', isProduction);
const requireHttps = envFlag('REQUIRE_HTTPS', isProduction);
const shouldServeClient = envFlag('SERVE_CLIENT', isProduction);
const clientDistPath = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const configuredOrigins = new Set(
  (process.env.CLIENT_URLS || process.env.CLIENT_URL || (isProduction ? '' : 'http://localhost:5174'))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

if (allowDevOrigins) {
  configuredOrigins.add('http://localhost:5174');
  configuredOrigins.add('http://127.0.0.1:5174');
}

if (isProduction && configuredOrigins.size === 0) {
  console.error('CLIENT_URL or CLIENT_URLS must be configured in production.');
  process.exit(1);
}

for (const origin of configuredOrigins) {
  try {
    const url = new URL(origin);
    if (isProduction && !allowInsecureProductionOrigins && url.protocol !== 'https:') {
      console.error(`Production client origin must use HTTPS: ${origin}`);
      process.exit(1);
    }
  } catch {
    console.error(`Invalid client origin configured: ${origin}`);
    process.exit(1);
  }
}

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

function isLocalRequest(req) {
  const host = req.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

if (trustProxy) app.set('trust proxy', 1);

app.use(helmet({
  hsts: isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
}));
app.use((req, res, next) => {
  if (!requireHttps || req.secure || isLocalRequest(req)) return next();
  if ((req.method === 'GET' || req.method === 'HEAD') && req.headers.host) {
    return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
  }
  return res.status(426).json({ message: 'HTTPS is required.' });
});
app.use(cors({
  origin(origin, callback) {
    if (!origin || configuredOrigins.has(origin) || (allowLanOrigins && isPrivateLanOrigin(origin))) return callback(null, true);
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
app.use('/api/audit', authenticate, auditRoutes);
app.use('/api/events', authenticate, eventRoutes);
app.use('/api/dashboard', authenticate, dashboardRoutes);
app.use('/api/notifications', authenticate, notificationRoutes);
app.use('/api/recurring-tasks', authenticate, recurringTaskRoutes);
app.use('/api/reports', authenticate, reportRoutes);
app.use('/api/settings', authenticate, settingsRoutes);
app.use('/api/tasks', authenticate, taskRoutes);
app.use('/api/users', authenticate, userRoutes);

if (shouldServeClient) {
  const indexPath = path.join(clientDistPath, 'index.html');
  if (existsSync(indexPath)) {
    app.use(express.static(clientDistPath, {
      index: false,
      maxAge: isProduction ? '1d' : 0,
    }));
    app.get(/^(?!\/api(?:\/|$)).*/, (req, res) => res.sendFile(indexPath));
  } else {
    console.warn(`SERVE_CLIENT is enabled but ${indexPath} was not found. Run npm run build first.`);
  }
}

app.use(notFound);
app.use(errorHandler);

app.listen(port, '0.0.0.0', () => {
  console.log(`Unitrix Task Platform API listening on http://localhost:${port}`);
  for (const address of lanAddresses()) console.log(`Unitrix LAN API: http://${address}:${port}`);
  if (shouldServeClient) console.log(`Unitrix frontend serving from ${clientDistPath}`);
  startAutomation();
});
