# Development Guide

## Build order

1. Project structure and local tooling
2. MySQL database
3. Authentication and roles
4. Task creation and assignment
5. Kanban workflow
6. Dashboard
7. Reporting and CSV export
8. Deployment

## Main tables

- `users`
- `tasks`
- `task_notes`
- `task_history`
- `activity_logs`

The schema is maintained in [`database/schema.sql`](../database/schema.sql).

## Working practices

- Develop locally first.
- Keep changes in Git from the beginning.
- Commit coherent milestones.
- Do not deploy until the core workflow is working and tested.
- Store operational data in MySQL, never in CSV files.
