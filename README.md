# School Clinic Appointment and Patient Queue System

School Clinic is a role-based web system for booking clinic appointments, organizing student walk-ins, maintaining consultation records, viewing patient history, and monitoring monthly clinic activities.

**Live URL:** https://school-clinic-system-729z.onrender.com/login

## 2. Problem Statement, Objectives and Intended Users

School clinics commonly manage appointments, patient queues, and consultation records through separate forms or manual records. This makes scheduling conflicts, queue tracking, and access to patient information difficult to manage consistently.

### Objectives

- Provide secure student registration and role-based authentication.
- Allow students to request clinic appointments and track their status.
- Prevent conflicting appointments and walk-in sessions.
- Organize walk-in and appointment patients in a 30-minute queue schedule.
- Record consultation symptoms, observations, assessments, and medicines.
- Restrict consultation records to authorized clinic staff.
- Generate monthly clinic statistics and frequently reported visit reasons.
- Provide responsive pages for desktop, tablet, and mobile devices.
- Test authentication, booking, queue behavior, and role restrictions.

### Intended Users

- **Students:** register accounts, book appointments, cancel appointments, and view their records.
- **School Nurses:** manage appointments and walk-ins, update queues, and record consultations.
- **School Physicians:** view patient queues, consultation records, and student medical history.

## 3. Features

- Student registration and login
- Staff login and session-based logout
- Password hashing with bcrypt
- Role-based access control
- Student appointment booking and cancellation
- Nurse appointment approval, rejection, and cancellation handling
- Nurse registration of walk-in students
- 30-minute appointment and walk-in scheduling
- Automatic queue-number generation
- Weekly queue calendar with date-based schedule entries
- Queue status management
- New consultation records
- Automatic patient name and symptom population from queue selection
- Consultation medicine recording
- Medicine dispensing logs with patient, medicine, quantity, date, and staff details
- Student consultation-history display
- Monthly reports for appointments, walk-ins, consultations, and visit reasons
- Monthly medicine dispensing history and totals
- Staff activity logs
- System architecture overview page
- Before-and-after UI/UX comparison page
- Responsive interface
- Jest and Supertest API/page tests

## 4. Technology Stack

- Node.js
- Express.js
- SQLite
- EJS templates
- HTML, CSS, and JavaScript
- bcryptjs
- express-session
- Helmet
- Jest
- Supertest
- Render

### Installed Dependencies

```text
bcryptjs
ejs
express
express-session
helmet
sqlite3
jest
supertest
```

## 5. System Architecture

The application uses an MVC-style structure:

```text
config/       Database connection and initialization
middleware/   Authentication and role authorization
public/       Stylesheets and browser assets
tests/        Jest and Supertest tests
views/        EJS pages for student and staff interfaces
app.js        Express application, routes, and middleware
server.js     Database initialization and server startup
database/     Local SQLite database directory
```

The main architecture areas are:

- Session authentication and role authorization
- Student, appointment, queue, and consultation workflows
- SQLite relational database storage
- Server-rendered EJS pages
- Role-restricted staff pages
- REST-style Express routes

## 6. Main Workflow

1. A student registers or logs in.
2. The student submits an appointment request for an available 30-minute session.
3. The nurse approves or rejects the request.
4. Approval creates a queue entry and schedule entry.
5. The nurse or physician opens the queue and records a consultation.
6. Saving the consultation automatically marks the queue and appointment completed.
7. The student can view the appointment and consultation record.
8. Staff can view monthly clinic activity.

## 7. Required Programming Concepts

| Concept | Implementation |
|---|---|
| Objects | Student, appointment, queue, consultation, and medicine data |
| Conditionals | Appointment status and role authorization checks |
| Modules | Database, middleware, routes, views, and application modules |
| Async/Await | SQLite queries and request handling |
| HTTP Methods | Login, registration, booking, updating, and cancellation routes |
| Middleware | Session authentication and role restrictions |
| CRUD | Student appointments, queue entries, consultations, and staff updates |

## 8. AI Slop vs. Engineered UI/UX

The side-by-side comparison page demonstrates how appointment booking improves from an unstructured paper-style process to a validated, role-aware digital workflow.

**In the deployed system:** [/compare](https://school-clinic-system-729z.onrender.com/compare)

The comparison highlights:

- Scattered paper or message-based requests versus one structured booking flow
- Missing slot checks versus 30-minute schedule-conflict validation
- Manual status follow-up versus approval, queue, and consultation status tracking

## 9. REST and Application Routes

| Method | Path | Description | Access |
|---|---|---|---|
| POST | `/register` | Register a student | Public |
| POST | `/login` | Authenticate a user | Public |
| POST | `/logout` | End a session | Authenticated |
| GET | `/dashboard` | Role-based dashboard | Authenticated |
| GET | `/architecture` | View the system architecture overview | Public |
| GET | `/compare` | View the before-and-after UI/UX comparison | Public |
| GET | `/appointments/book` | Appointment booking page | Student |
| POST | `/appointments` | Submit an appointment request | Student |
| POST | `/appointments/:id/cancel` | Cancel an appointment | Student |
| POST | `/appointments/:id/status` | Approve, reject, or complete an appointment | Nurse |
| GET | `/queue/register` | Walk-in patient registration | Nurse |
| POST | `/queue` | Register a walk-in patient | Nurse |
| GET | `/queue` | View the patient queue | Authenticated |
| POST | `/queue/:id/status` | Update queue status | Staff |
| GET | `/calendar` | View the weekly queue calendar | Authenticated |
| GET | `/consultations/new` | Create a consultation | Nurse/Physician |
| POST | `/consultations` | Save a consultation | Nurse/Physician |
| GET | `/consultations` | View consultation records | Nurse/Physician |
| GET | `/dispensing` | Record and review medicine dispensing logs | Nurse/Physician |
| POST | `/dispensing` | Save a medicine dispensing record | Nurse/Physician |
| GET | `/reports` | View monthly reports | Nurse/Physician |
| GET | `/api/queue` | Retrieve current queue data as JSON | Public |

## 10. System Architecture Page

The architecture page is available within the deployed application and documents how users, web pages, Express routes, middleware, business rules, and SQLite fit together.

**In the deployed system:** [/architecture](https://school-clinic-system-729z.onrender.com/architecture)

The page includes:

- User and browser layer
- Express application and EJS views
- Authentication, role authorization, and validation layer
- SQLite data layer and core tables
- Appointment-to-consultation workflow
- Render deployment notes

The route is implemented in `app.js`, and its view is in `views/architecture.ejs`.

## 11. Database Structure

SQLite is used for persistent application data.

| Table | Main Purpose |
|---|---|
| `users` | Account credentials and roles |
| `students` | Student number, course, year level, and linked user |
| `appointments` | Student booking date, time, reason, and status |
| `queue` | Queue number, type, date, time, reason, and status |
| `consultations` | Symptoms, observations, assessment, medicine, and staff |
| `medicines` | Medicine names |
| `dispensing_logs` | Medicine dispensing history |
| `activity_logs` | Important staff and account actions |

Local database path:

```text
database/clinic.sqlite
```

The SQLite file is excluded from Git and is created automatically when the application starts.

## 12. Installation and Local Run

Requirements:

- Node.js 20 or newer
- npm

```powershell
npm install
Copy-Item .env.example .env
npm start
```

Open `http://localhost:3000`.

For development with automatic restart:

```powershell
npm run dev
```

## 13. Environment Variables

| Variable | Purpose |
|---|---|
| `PORT` | Local server port |
| `SESSION_SECRET` | Signs and secures Express sessions |
| `DB_PATH` | Optional custom SQLite database path |

Create a local `.env` file using `.env.example` as a guide.

## 14. Test Accounts

| Account | Email | Password | Role |
|---|---|---|---|
| Clinic Nurse | `nurse@school.edu` | `Password123!` | Nurse |
| Clinic Physician | `physician@school.edu` | `Password123!` | Physician |

Students must use the student registration page or be registered by the nurse through walk-in registration.

## 15. Testing

Run the Jest and Supertest suite:

```powershell
npm test
```

The tests cover:

- Login page availability
- Student registration
- Student dashboard access
- Appointment booking
- Nurse role authorization
- Test database initialization
- Public architecture and UI/UX comparison pages
- Staff-only medicine dispensing and dispensing history

## 16. Deployment

The application is deployed on Render.

Deployment settings:

```text
Build command: npm install
Start command: npm start
Health check: /login
Runtime: Node.js
Environment variable: SESSION_SECRET
```

Configuration is documented in `render.yaml`.

The free Render deployment currently uses temporary SQLite storage. A Render persistent disk is required for permanent database storage across restarts and redeployments.

## 17. Security and Privacy

- Passwords are hashed and never stored as plain text.
- Sessions are HTTP-only and protected using a session secret.
- Helmet adds security-related HTTP headers.
- Student consultation records are restricted to nurses and physicians.
- Appointment and queue updates validate supported statuses.
- Booking and walk-in sessions use overlap validation to prevent 30-minute conflicts.

## 18. AI Usage Disclosure

AI assistance was used for implementation scaffolding, UI generation, code review, and documentation support. Routes, forms, database changes, authorization behavior, tests, and deployment settings were reviewed and run locally by the project team.

## 19. Contributors

| Name | GitHub Username | Role |
|---|---|---|
| John Angelo De Vera | `geelo23` | Frontend, backend, database, testing, and deployment |
| Rhamsus Joshua Cagampan | `cagampanrhamsus` | Frontend, testing, backend |
| Raven Kristian| `RavenKrisrian` | Full stack developer|
| Joshua A. Taeza | `joshuataeza-c`| backend, deployment|
