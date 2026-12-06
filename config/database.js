const sqlite3 = require("sqlite3").verbose();
const path = require("path");
const bcrypt = require("bcryptjs");

const dbPath = process.env.DB_PATH || path.join(__dirname, "..", "database", "clinic.sqlite");
const db = new sqlite3.Database(dbPath);

const run = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (error) {
      if (error) reject(error);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });

const get = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (error, row) => (error ? reject(error) : resolve(row)));
  });

const all = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (error, rows) => (error ? reject(error) : resolve(rows)));
  });

async function initializeDatabase() {
  await run("PRAGMA foreign_keys = ON");
  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('student','nurse','physician'))
  )`);
  await run(`CREATE TABLE IF NOT EXISTS students (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL UNIQUE,
    student_number TEXT NOT NULL UNIQUE,
    course TEXT,
    year_level TEXT,
    FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
  )`);
  await run(`CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    appointment_date TEXT NOT NULL,
    appointment_time TEXT NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','cancelled','completed')),
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE,
    UNIQUE(student_id, appointment_date, appointment_time)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS queue (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    appointment_id INTEGER,
    queue_number TEXT NOT NULL,
    queue_type TEXT NOT NULL CHECK(queue_type IN ('appointment','walk-in')),
    status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','serving','completed','skipped','cancelled')),
    queue_date TEXT DEFAULT CURRENT_DATE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(student_id) REFERENCES students(id) ON DELETE CASCADE,
    FOREIGN KEY(appointment_id) REFERENCES appointments(id) ON DELETE SET NULL
  )`);
  const queueColumns = await all("PRAGMA table_info(queue)");
  if (!queueColumns.some((column) => column.name === "reason")) {
    await run("ALTER TABLE queue ADD COLUMN reason TEXT");
  }
  if (!queueColumns.some((column) => column.name === "scheduled_at")) {
    await run("ALTER TABLE queue ADD COLUMN scheduled_at TEXT");
  }
  await run(`CREATE TABLE IF NOT EXISTS consultations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    student_id INTEGER NOT NULL,
    staff_id INTEGER NOT NULL,
    queue_id INTEGER,
    symptoms TEXT NOT NULL,
    observations TEXT,
    assessment TEXT,
    recommendations TEXT,
    medicine TEXT,
    consultation_date TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(student_id) REFERENCES students(id),
    FOREIGN KEY(staff_id) REFERENCES users(id),
    FOREIGN KEY(queue_id) REFERENCES queue(id)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS medicines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    medicine_name TEXT NOT NULL,
    description TEXT
  )`);
  await run(`CREATE TABLE IF NOT EXISTS dispensing_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    consultation_id INTEGER,
    student_id INTEGER NOT NULL,
    medicine_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK(quantity > 0),
    staff_id INTEGER NOT NULL,
    date_dispensed TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(consultation_id) REFERENCES consultations(id),
    FOREIGN KEY(student_id) REFERENCES students(id),
    FOREIGN KEY(medicine_id) REFERENCES medicines(id),
    FOREIGN KEY(staff_id) REFERENCES users(id)
  )`);
  await run(`CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    action TEXT NOT NULL,
    details TEXT,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY(user_id) REFERENCES users(id)
  )`);

  const consultationColumns = await all("PRAGMA table_info(consultations)");
  if (!consultationColumns.some((column) => column.name === "medicine")) {
    await run("ALTER TABLE consultations ADD COLUMN medicine TEXT");
  }

  const existing = await get("SELECT id FROM users LIMIT 1");
  if (!existing) {
    const password = await bcrypt.hash("Password123!", 10);
    await run("INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)", ["Clinic Nurse", "nurse@school.edu", password, "nurse"]);
    await run("INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)", ["Clinic Physician", "physician@school.edu", password, "physician"]);
  }

  const medicineCount = await get("SELECT COUNT(*) AS count FROM medicines");
  if (medicineCount.count === 0) {
    await run("INSERT INTO medicines (medicine_name,description) VALUES (?,?)", ["Paracetamol", "Pain and fever relief"]);
    await run("INSERT INTO medicines (medicine_name,description) VALUES (?,?)", ["Cetirizine", "Antihistamine"]);
    await run("INSERT INTO medicines (medicine_name,description) VALUES (?,?)", ["Oral Rehydration Salts", "Fluid and electrolyte replacement"]);
  }
}

module.exports = { db, run, get, all, initializeDatabase };
