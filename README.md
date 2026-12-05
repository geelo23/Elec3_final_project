# School Clinic Appointment and Patient Queue System

A full-stack Node.js, Express, SQLite, and responsive CSS application for school clinic operations.

## Features

- Student registration and role-based login
- Appointment booking, approval, rejection, cancellation, and completion
- Walk-in registration and live patient queue management
- Authorized consultation records
- Medicine dispensing logs
- Monthly clinic reports
- Password hashing, sessions, activity logs, validation, and RBAC

## Run locally

```powershell
npm install
Copy-Item .env.example .env
npm start
```

Open `http://localhost:3000`.

Seeded accounts:

- Nurse: `nurse@school.edu`
- Physician: `physician@school.edu`
- Password: `Password123!`

## Test

```powershell
npm test
```

## Deploy on Render

Use Node as the environment, set `npm install` as the build command, `npm start` as the start command, and add `SESSION_SECRET` as an environment variable. Attach a persistent disk if SQLite data must survive restarts.
