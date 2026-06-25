# Unitrix deployment readiness checklist

This is the final milestone before connecting the app to a real domain. Work through it in order.

## 1. Production configuration

Use `.env.production.example` as the server-side template.

Required decisions:

- Final app URL, for example `https://app.your-domain.com`.
- Whether the API is served on the same domain as `/api` or on a separate domain such as `https://api.your-domain.com/api`.
- Production MySQL host, database name, username, and password.

Recommended production settings:

```env
NODE_ENV=production
TRUST_PROXY=true
REQUIRE_HTTPS=true
ALLOW_DEV_ORIGINS=false
ALLOW_LAN_ORIGINS=false
ALLOW_INSECURE_PRODUCTION_ORIGINS=false
```

Generate a production JWT secret with:

```bash
node -e "console.log(crypto.randomBytes(48).toString('hex'))"
```

If the frontend is hosted separately, set the frontend build variable from `client/.env.production.example`. If the Node server serves the built frontend, `VITE_API_URL=/api` is the safest default.

## 2. HTTPS and domain plan

Preferred simple setup:

- Frontend/domain: `https://app.your-domain.com`
- API path: `https://app.your-domain.com/api`
- `SERVE_CLIENT=true`
- `CLIENT_URL=https://app.your-domain.com`

Alternative split setup:

- Frontend/domain: `https://app.your-domain.com`
- API/domain: `https://api.your-domain.com/api`
- `SERVE_CLIENT=false`
- `CLIENT_URL=https://app.your-domain.com`
- Frontend `VITE_API_URL=https://api.your-domain.com/api`

Use HTTPS only in production. Local Wi-Fi testing can continue on HTTP with `npm run dev`, but that should not be exposed outside the private network.

## 3. Production build and route-refresh test

Run:

```bash
npm run check
npm run preview:built
```

Then open `http://localhost:4000` and test direct refresh on:

- `/board`
- `/tasks/:id`
- `/team`
- `/my-tasks`
- `/reports/daily`
- `/reports/weekly`
- `/pending-approvals`
- `/notifications`

The built app is also ready for static hosts that support Netlify-style `_redirects`. The file `client/public/_redirects` ensures direct URL refreshes return `index.html`.

## 4. Security and permissions test

Before live use, verify with Admin, Manager, and Staff test accounts:

- Staff cannot open `/team`, `/reports/*`, `/recurring-tasks`, `/my-tasks`, or `/pending-approvals`.
- Staff-created tasks start as pending approval.
- Pending tasks are visible on the board but excluded from reports and CSV until approved.
- Only Admin/Manager can approve tasks.
- Only Admin/Manager can permanently delete tasks.
- Only Admin can create, edit, deactivate, or reset passwords for accounts.
- Managers can view team/report data but cannot create or edit accounts.
- Staff can assign new staff-created tasks only to Staff accounts.
- Task Team Leaders can leave feedback for assigned Staff members.
- Deactivated users cannot sign in.

## 5. MySQL backup and restore

Create a backup:

```bash
npm run backup:db
```

Backups are stored in `.local/backups`, which is intentionally ignored by Git.

Restore a backup only after confirming the current database can be replaced:

```powershell
npm run restore:db -- -BackupFile .local\backups\wye_task_platform-YYYYMMDD-HHMMSS.sql -Force
```

Before going live, make at least one test backup and keep a copy outside the server, such as a secure external drive or private cloud storage.

## 6. Mobile go-live testing

Test on at least one iPhone and one Android phone if possible.

Mobile checklist:

- Login and logout.
- Board drag/drop or mobile status selector.
- Create task as Admin, Manager, and Staff.
- Staff-created task approval.
- Multi-assignee task status behavior.
- Recurring-task individual status behavior.
- Task detail page: edit, notes, comments, activity history.
- My Tasks for Admin/Manager.
- Pending approvals queue.
- Notifications and unread badges.
- Reports filters and CSV export.
- Team page account creation, edit/deactivate, and password reset.

## Questions to answer before buying/connecting the domain

1. What exact domain or subdomain do you want? My suggestion is `app.<your-domain>`.
2. Do you prefer one-host deployment where the Node server serves both the app and API, or split hosting with separate frontend/API services?
3. Where should daily database backups be copied outside the server?
4. Who should own the first live Admin account?
