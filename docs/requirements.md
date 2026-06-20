# Warehouse Task Management System Requirements

## Decision

The product will be a custom web application for approximately 10–18 warehouse staff. It must not depend on Wix, Google Sites, Squarespace, or another website builder.

## Roles

- **Admin:** full access, user management, task management, and reports.
- **Manager:** create and assign tasks, monitor progress, edit task details, and view reports.
- **Staff:** view assigned tasks, update status, add notes, and move work through the workflow.

## Core workflow

- Secure username and password authentication with role-based access.
- Task title, description, priority, assignee, due date, and notes.
- Kanban stages: To do, In progress, Waiting, and Completed.
- Desktop drag-and-drop and a touch-friendly mobile equivalent.
- Dashboard totals for due today, overdue, in progress, and completed tasks.
- Daily, weekly, staff performance, and overdue task reports.
- CSV files generated only as exports; MySQL remains the system of record.

## Technical direction

- React + Vite frontend with separate routed pages.
- Node.js + Express API.
- MySQL database.
- JWT authentication.
- Responsive design for warehouse phones as well as desktop screens.

## Future expansion

- Barcode scanning
- Photo uploads
- Stock-related tasks
- Notifications and email alerts
- Daily and weekly recurring tasks
- Audit history and activity logs
