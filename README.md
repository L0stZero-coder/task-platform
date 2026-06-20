# WYE Task Platform

A warehouse task management application for admins, managers, and warehouse staff.

## Stack

- React + Vite frontend
- Node.js + Express API
- MySQL database
- JWT authentication with role-based access control

## Local setup

1. Install Node.js 20+ and MySQL 8+.
2. Copy `.env.example` to `.env` and update the database credentials and secrets.
3. Create the database by running `database/schema.sql` in MySQL.
4. Install packages with `npm install`.
5. Create the first administrator with `npm run seed:admin -w server`.
6. Start both applications with `npm run dev`.

The frontend runs at `http://localhost:5173` and the API at `http://localhost:4000`.

## Useful commands

```bash
npm run dev
npm run check
npm run build
npm start
```

## Roles

- **Admin:** user management, all task actions, dashboard and reports.
- **Manager:** task creation and assignment, progress monitoring and reports.
- **Staff:** view assigned tasks, move tasks through the workflow, and add notes.

CSV is an export format only. MySQL is the system of record.
