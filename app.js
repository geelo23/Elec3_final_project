const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const path = require("path");
const { db, run, get, all, initializeDatabase } = require("./config/database");
const { requireAuth, requireRole } = require("./middleware/auth");
const { getClinicDate, getClinicMonth } = require("./utils/clinic-date");
const { getPhilippinesHolidays } = require("./utils/philippines-holidays");

const app = express();
const APPOINTMENT_TIMES = ["08:00","08:30","09:00","09:30","10:00","10:30","11:00","11:30","13:00","13:30","14:00","14:30","15:00","15:30","16:00","16:30"];

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
  secret: process.env.SESSION_SECRET || "development-session-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", maxAge: 1000 * 60 * 60 * 8 }
}));

async function logActivity(userId, action, details = "") {
  await run("INSERT INTO activity_logs (user_id, action, details) VALUES (?,?,?)", [userId || null, action, details]);
}

async function findStudentForUser(userId) {
  return get("SELECT * FROM students WHERE user_id = ?", [userId]);
}

function toMinutes(time) {
  const [hours, minutes] = String(time).split(":").map(Number);
  return hours * 60 + minutes;
}

function isValidDateString(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day;
}

async function hasSessionConflict(date, time, excludeQueueId = null, excludeAppointmentId = null) {
  const minutes = toMinutes(time);
  const conditions = [
    "appointment_date=?",
    "status NOT IN ('rejected','cancelled')"
  ];
  const params = [date];
  if (excludeAppointmentId) {
    conditions.push("id!=?");
    params.push(excludeAppointmentId);
  }
  const appointments = await all(
    `SELECT appointment_time FROM appointments WHERE ${conditions.join(" AND ")}`,
    params
  );
  if (appointments.some((item) => Math.abs(toMinutes(item.appointment_time) - minutes) < 30)) {
    return true;
  }

  let queueSql = `SELECT scheduled_at FROM queue
    WHERE queue_date=? AND status NOT IN ('cancelled','skipped','completed')`;
  const queueParams = [date];
  if (excludeQueueId) {
    queueSql += " AND id!=?";
    queueParams.push(excludeQueueId);
  }
  const queueEntries = await all(queueSql, queueParams);
  return queueEntries.some((item) => {
    if (!item.scheduled_at) return false;
    const scheduledTime = item.scheduled_at.slice(11, 16);
    return Math.abs(toMinutes(scheduledTime) - minutes) < 30;
  });
}

async function nextQueueNumber(date) {
  const max = await get(
    "SELECT queue_number FROM queue WHERE queue_date=? ORDER BY id DESC LIMIT 1",
    [date]
  );
  const nextNumber = max ? Number(String(max.queue_number).replace(/\D/g, "")) + 1 : 1;
  return `Q-${String(nextNumber).padStart(3, "0")}`;
}

function getWeekDates(selectedDate) {
  const start = new Date(`${selectedDate}T12:00:00`);
  const dayIndex = start.getDay();
  start.setDate(start.getDate() - (dayIndex === 0 ? 6 : dayIndex - 1));
  const week = [];
  for (let index = 0; index < 7; index++) {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    week.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`);
  }
  return week;
}

async function getBookingCalendar(selectedDate, studentId = null) {
  const week = getWeekDates(selectedDate);
  const previousDate = new Date(`${week[0]}T12:00:00`);
  previousDate.setDate(previousDate.getDate() - 7);
  const nextDate = new Date(`${week[0]}T12:00:00`);
  nextDate.setDate(nextDate.getDate() + 7);
  const formatDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const appointments = await all(`SELECT id,student_id,appointment_date,appointment_time,status
    FROM appointments
    WHERE appointment_date>=? AND appointment_date<=?
      AND status NOT IN ('rejected','cancelled')
    ORDER BY appointment_date,appointment_time`, [week[0], week[6]]);
  const walkIns = await all(`SELECT queue_date,scheduled_at,status
    FROM queue
    WHERE queue_date>=? AND queue_date<=?
      AND status NOT IN ('rejected','cancelled','skipped','completed')
    ORDER BY queue_date,scheduled_at`, [week[0], week[6]]);
  const events = appointments.map((appointment) => ({
    id: appointment.id,
    date: appointment.appointment_date,
    time: appointment.appointment_time,
    status: appointment.status,
    draggable: Boolean(
      studentId &&
      appointment.student_id === studentId &&
      ["pending", "approved"].includes(appointment.status)
    )
  }));
  walkIns.forEach((walkIn) => {
    if (walkIn.scheduled_at) {
      events.push({
        date: walkIn.queue_date,
        time: walkIn.scheduled_at.slice(11, 16),
        status: "walk-in"
      });
    }
  });
  return {
    week,
    events,
    previousDate: formatDate(previousDate),
    nextDate: formatDate(nextDate)
  };
}

function getMiniMonth(selectedDate) {
  const selected = new Date(`${selectedDate}T12:00:00`);
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1, 12);
  const start = new Date(first);
  start.setDate(first.getDate() - (first.getDay() === 0 ? 6 : first.getDay() - 1));
  const days = [];
  for (let index = 0; index < 42; index++) {
    const date = new Date(start);
    date.setDate(start.getDate() + index);
    days.push({
      date: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      day: date.getDate(),
      outside: date.getMonth() !== selected.getMonth()
    });
  }
  return {
    label: selected.toLocaleDateString(undefined, { month: "long", year: "numeric" }),
    days
  };
}

async function loadHolidays() {
  try {
    return { holidays: await getPhilippinesHolidays(), error: null };
  } catch (error) {
    console.error("Unable to load Philippine holidays:", error);
    return { holidays: [], error: "Philippine holidays could not be loaded. Please try again later." };
  }
}

async function renderBookingPage(req, res, error = null, status = 200, selectedDate = getClinicDate()) {
  const student = await findStudentForUser(req.session.user.id);
  const calendar = await getBookingCalendar(selectedDate, student.id);
  const holidayData = await loadHolidays();
  res.status(status).render("student/book", {
    title: "Book Appointment",
    user: req.session.user,
    error,
    selectedDate,
    today: getClinicDate(),
    miniMonth: getMiniMonth(selectedDate),
    holidays: holidayData.holidays,
    holidayError: holidayData.error,
    ...calendar
  });
}

app.get("/", (req, res) => res.redirect(req.session.user ? "/dashboard" : "/login"));

app.get("/architecture", (req, res) => {
  res.render("architecture", { title: "System Architecture", user: req.session.user || null });
});

app.get("/compare", (req, res) => {
  res.render("compare", { title: "AI Slop vs. Engineered UI/UX", user: req.session.user || null });
});

app.get("/login", (req, res) => {
  if (req.session.user) return res.redirect("/dashboard");
  res.render("auth/login", { title: "Login", error: null, user: null });
});

app.post("/login", async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await get("SELECT * FROM users WHERE email = ?", [String(email || "").trim().toLowerCase()]);
    if (!user || !(await bcrypt.compare(String(password || ""), user.password))) {
      return res.status(401).render("auth/login", { title: "Login", error: "Invalid email or password.", user: null });
    }
    req.session.user = { id: user.id, name: user.name, email: user.email, role: user.role };
    await logActivity(user.id, "login", "User logged in");
    res.redirect("/dashboard");
  } catch (error) { next(error); }
});

app.get("/register", (req, res) => res.render("auth/register", { title: "Student Registration", error: null, user: null }));

app.post("/register", async (req, res, next) => {
  try {
    const { name, email, password, studentNumber, course, yearLevel } = req.body;
    if (!name || !email || !password || !studentNumber) {
      return res.status(400).render("auth/register", { title: "Student Registration", error: "Please complete all required fields.", user: null });
    }
    if (String(password).length < 8) {
      return res.status(400).render("auth/register", { title: "Student Registration", error: "Password must be at least 8 characters.", user: null });
    }
    const existing = await get("SELECT id FROM users WHERE email = ?", [email.trim().toLowerCase()]);
    if (existing) return res.status(409).render("auth/register", { title: "Student Registration", error: "Email is already registered.", user: null });
    const hashed = await bcrypt.hash(password, 10);
    const user = await run("INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)", [name.trim(), email.trim().toLowerCase(), hashed, "student"]);
    await run("INSERT INTO students (user_id,student_number,course,year_level) VALUES (?,?,?,?)", [user.id, studentNumber.trim(), course || "", yearLevel || ""]);
    req.session.user = { id: user.id, name: name.trim(), email: email.trim().toLowerCase(), role: "student" };
    await logActivity(user.id, "register", "Student account registered");
    res.redirect("/dashboard");
  } catch (error) { next(error); }
});

app.post("/logout", requireAuth, async (req, res) => {
  await logActivity(req.session.user.id, "logout", "User logged out");
  req.session.destroy(() => res.redirect("/login"));
});

app.get("/dashboard", requireAuth, async (req, res, next) => {
  try {
    const user = req.session.user;
    const today = getClinicDate();
    if (user.role === "student") {
      const student = await findStudentForUser(user.id);
      if (!student) return res.redirect("/login");
      const appointments = await all(`SELECT * FROM appointments WHERE student_id=? ORDER BY appointment_date DESC,appointment_time DESC LIMIT 5`, [student.id]);
      const queue = await get(`SELECT * FROM queue WHERE student_id=? AND queue_date=? ORDER BY id DESC LIMIT 1`, [student.id, today]);
      const history = await all(`SELECT * FROM appointments WHERE student_id=? AND status='completed' ORDER BY appointment_date DESC LIMIT 5`, [student.id]);
      const consultations = await all(`SELECT * FROM consultations WHERE student_id=? ORDER BY consultation_date DESC`, [student.id]);
      return res.render("student/dashboard", { title: "Student Dashboard", user, student, appointments, queue, history, consultations });
    }
    const appointments = await all(`SELECT a.*,u.name,s.student_number FROM appointments a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id
      WHERE a.appointment_date>=? AND a.status IN ('pending','approved')
      ORDER BY a.appointment_date,a.appointment_time LIMIT 20`, [today]);
    const queue = await all(`SELECT q.*,u.name,s.student_number FROM queue q JOIN students s ON s.id=q.student_id JOIN users u ON u.id=s.user_id WHERE q.queue_date=? ORDER BY q.id`, [today]);
    const todayConsultations = await get(`SELECT COUNT(*) AS count FROM consultations WHERE date(consultation_date,'+8 hours')=?`, [today]);
    res.render("staff/dashboard", { title: "Clinic Dashboard", user, appointments, queue, todayConsultations: todayConsultations.count });
  } catch (error) { next(error); }
});

app.get("/appointments", requireAuth, requireRole("student"), async (req, res, next) => {
  try {
    const student = await findStudentForUser(req.session.user.id);
    const appointments = await all("SELECT * FROM appointments WHERE student_id=? ORDER BY appointment_date DESC,appointment_time DESC", [student.id]);
    const consultations = await all("SELECT * FROM consultations WHERE student_id=? ORDER BY consultation_date DESC", [student.id]);
    res.render("student/appointments", { title: "My Appointments", user: req.session.user, appointments, consultations });
  } catch (error) { next(error); }
});

app.get("/appointments/book", requireAuth, requireRole("student"), async (req, res, next) => {
  try {
    await renderBookingPage(req, res, null, 200, req.query.date || getClinicDate());
  } catch (error) { next(error); }
});

app.post("/appointments", requireAuth, requireRole("student"), async (req, res, next) => {
  try {
    const { appointmentDate, appointmentTime, reason } = req.body;
    if (!appointmentDate || !appointmentTime || !reason || !reason.trim()) {
      return await renderBookingPage(req, res, "Please complete every field.", 400, appointmentDate || getClinicDate());
    }
    if (appointmentDate < getClinicDate()) {
      return await renderBookingPage(req, res, "Appointment date cannot be in the past.", 400, appointmentDate);
    }
    const student = await findStudentForUser(req.session.user.id);
    if (await hasSessionConflict(appointmentDate, appointmentTime)) {
      return await renderBookingPage(
        req,
        res,
        "That 30-minute session conflicts with an existing appointment or walk-in schedule.",
        409,
        appointmentDate
      );
    }
    const appointment = await run("INSERT INTO appointments (student_id,appointment_date,appointment_time,reason) VALUES (?,?,?,?)",
      [student.id, appointmentDate, appointmentTime, reason.trim()]);
    await logActivity(req.session.user.id, "appointment_booked", `Appointment requested for ${appointmentDate} ${appointmentTime}`);
    res.redirect("/appointments");
  } catch (error) {
    if (error.code === "SQLITE_CONSTRAINT") {
      return await renderBookingPage(req, res, "That time conflicts with an existing appointment.", 409, req.body.appointmentDate || getClinicDate());
    }
    next(error);
  }
});

app.post("/appointments/:id/reschedule", requireAuth, requireRole("student"), async (req, res, next) => {
  try {
    const { appointmentDate, appointmentTime } = req.body;
    const student = await findStudentForUser(req.session.user.id);
    const appointment = await get(
      "SELECT * FROM appointments WHERE id=? AND student_id=? AND status IN ('pending','approved')",
      [req.params.id, student.id]
    );
    if (!appointment) {
      return res.status(404).json({ error: "Appointment not found or can no longer be changed." });
    }
    if (!isValidDateString(appointmentDate) || !APPOINTMENT_TIMES.includes(appointmentTime) || appointmentDate < getClinicDate()) {
      return res.status(400).json({ error: "Choose a valid future date and time." });
    }
    if (await hasSessionConflict(appointmentDate, appointmentTime, null, appointment.id)) {
      return res.status(409).json({ error: "That 30-minute session is already booked." });
    }

    await run(
      "UPDATE appointments SET appointment_date=?,appointment_time=? WHERE id=?",
      [appointmentDate, appointmentTime, appointment.id]
    );
    await run(
      "UPDATE queue SET queue_date=?,scheduled_at=? WHERE appointment_id=?",
      [appointmentDate, `${appointmentDate}T${appointmentTime}:00`, appointment.id]
    );
    await logActivity(
      req.session.user.id,
      "appointment_rescheduled",
      `Appointment ${appointment.id} moved to ${appointmentDate} ${appointmentTime}`
    );
    res.json({ ok: true, appointmentDate, appointmentTime });
  } catch (error) { next(error); }
});

app.post("/appointments/:id/cancel", requireAuth, requireRole("student"), async (req, res, next) => {
  try {
    const student = await findStudentForUser(req.session.user.id);
    await run("UPDATE appointments SET status='cancelled' WHERE id=? AND student_id=? AND status IN ('pending','approved')", [req.params.id, student.id]);
    await run("UPDATE queue SET status='cancelled' WHERE appointment_id=? AND student_id=?", [req.params.id, student.id]);
    res.redirect("/appointments");
  } catch (error) { next(error); }
});

app.get("/appointment-management", requireAuth, requireRole("nurse"), async (req, res, next) => {
  try {
    const appointments = await all(`SELECT a.*,u.name,u.email,s.student_number,s.course FROM appointments a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id ORDER BY a.appointment_date DESC,a.appointment_time`);
    res.render("nurse/appointments", { title: "Appointment Management", user: req.session.user, appointments });
  } catch (error) { next(error); }
});

app.post("/appointments/:id/status", requireAuth, requireRole("nurse"), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!["approved", "rejected", "completed"].includes(status)) return res.status(400).send("Invalid status");
    const appointment = await get("SELECT * FROM appointments WHERE id=?", [req.params.id]);
    if (!appointment) return res.status(404).send("Appointment not found");
    await run("UPDATE appointments SET status=? WHERE id=?", [status, req.params.id]);
    if (status === "rejected") {
      await run("UPDATE queue SET status='cancelled' WHERE appointment_id=?", [req.params.id]);
    } else if (status === "approved") {
      const existingQueue = await get("SELECT id FROM queue WHERE appointment_id=?", [req.params.id]);
      if (!existingQueue) {
        const queueNumber = await nextQueueNumber(appointment.appointment_date);
        await run(`INSERT INTO queue
          (student_id,appointment_id,queue_number,queue_type,status,queue_date,reason,scheduled_at)
          VALUES (?,?,?,?,?,?,?,?)`,
          [appointment.student_id, appointment.id, queueNumber, "appointment", "waiting",
            appointment.appointment_date, appointment.reason,
            `${appointment.appointment_date}T${appointment.appointment_time}:00`]);
      }
    } else if (status === "completed") {
      await run("UPDATE queue SET status='completed' WHERE appointment_id=?", [req.params.id]);
    }
    await logActivity(req.session.user.id, "appointment_status", `Appointment ${req.params.id} changed to ${status}`);
    res.redirect("/appointment-management");
  } catch (error) { next(error); }
});

app.get("/queue", requireAuth, async (req, res, next) => {
  try {
    const selectedDate = getClinicDate();
    const isStudent = req.session.user.role === "student";
    const student = isStudent ? await findStudentForUser(req.session.user.id) : null;
    const queue = await all(`SELECT q.*,u.name,s.student_number
      FROM queue q JOIN students s ON s.id=q.student_id JOIN users u ON u.id=s.user_id
      WHERE q.queue_date>=? ${isStudent ? "AND q.student_id=?" : ""}
      ORDER BY q.queue_date,COALESCE(q.scheduled_at,q.created_at),q.id`,
      isStudent ? [selectedDate, student.id] : [selectedDate]);
    const todayQueue = queue.filter((entry) => entry.queue_date === selectedDate);
    const pendingAppointments = isStudent ? [] : await all(`SELECT a.*,u.name,s.student_number
        FROM appointments a JOIN students s ON s.id=a.student_id JOIN users u ON u.id=s.user_id
        WHERE a.appointment_date>=? AND a.status='pending'
        ORDER BY a.appointment_date,a.appointment_time`, [selectedDate]);
    res.render("queue/index", { title: "Patient Queue", user: req.session.user, queue, todayQueue, student, selectedDate, pendingAppointments });
  } catch (error) { next(error); }
});

app.get("/calendar", requireAuth, async (req, res, next) => {
  try {
    const startDate = req.query.date || getClinicDate();
    const start = new Date(`${startDate}T12:00:00`);
    const dayIndex = start.getDay();
    start.setDate(start.getDate() - (dayIndex === 0 ? 6 : dayIndex - 1));
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    const formatDate = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    const week = [];
    for (let index = 0; index < 7; index++) {
      const date = new Date(start);
      date.setDate(date.getDate() + index);
      week.push(formatDate(date));
    }
    const entries = await all(`SELECT q.*,u.name,s.student_number
      FROM queue q JOIN students s ON s.id=q.student_id JOIN users u ON u.id=s.user_id
      WHERE q.queue_date>=? AND q.queue_date<=?
        AND q.status NOT IN ('cancelled','skipped','rejected')
      ORDER BY q.queue_date,COALESCE(q.scheduled_at,q.created_at),q.id`,
      [week[0], week[6]]);
    const holidayData = await loadHolidays();
    res.render("calendar/index", {
      title: "Queue Calendar", user: req.session.user,
      week, entries, selectedDate: startDate,
      miniMonth: getMiniMonth(startDate),
      holidays: holidayData.holidays,
      holidayError: holidayData.error
    });
  } catch (error) { next(error); }
});

app.get("/queue/register", requireAuth, requireRole("nurse"), async (req, res, next) => {
  try {
    const students = await all(`SELECT s.*,u.name,u.email FROM students s JOIN users u ON u.id=s.user_id ORDER BY u.name`);
    res.render("nurse/walk-in", { title: "Walk-in Registration", user: req.session.user, students, today: getClinicDate(), error: null });
  } catch (error) { next(error); }
});

app.post("/queue", requireAuth, requireRole("nurse"), async (req, res, next) => {
  try {
    const today = getClinicDate();
    const { name, email, password, studentNumber, course, yearLevel, queueDate, queueTime, reason } = req.body;
    if (!name || !email || !password || !studentNumber || !queueDate || !queueTime || !reason || !reason.trim()) {
      return res.status(400).render("nurse/walk-in", {
        title: "Walk-in Registration", user: req.session.user, today,
        error: "Patient details, date, time, and symptoms are required."
      });
    }
    if (queueDate < today) {
      return res.status(400).render("nurse/walk-in", { title: "Walk-in Registration", user: req.session.user, today, error: "The walk-in date cannot be in the past." });
    }
    if (await hasSessionConflict(queueDate, queueTime)) {
      return res.status(409).render("nurse/walk-in", {
        title: "Walk-in Registration", user: req.session.user, today,
        error: "This 30-minute session conflicts with an appointment or existing queue entry."
      });
    }
    const normalizedEmail = email.trim().toLowerCase();
    const existingUser = await get("SELECT id FROM users WHERE email=?", [normalizedEmail]);
    if (existingUser) {
      return res.status(409).render("nurse/walk-in", {
        title: "Walk-in Registration", user: req.session.user, today,
        error: "That email is already registered."
      });
    }
    const existingStudent = await get("SELECT id FROM students WHERE student_number=?", [studentNumber.trim()]);
    if (existingStudent) {
      return res.status(409).render("nurse/walk-in", {
        title: "Walk-in Registration", user: req.session.user, today,
        error: "That student number is already registered."
      });
    }
    const hashed = await bcrypt.hash(password, 10);
    const user = await run("INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)",
      [name.trim(), normalizedEmail, hashed, "student"]);
    const student = await run("INSERT INTO students (user_id,student_number,course,year_level) VALUES (?,?,?,?)",
      [user.id, studentNumber.trim(), course || "", yearLevel || ""]);
    const queueNumber = await nextQueueNumber(queueDate);
    await run(`INSERT INTO queue
      (student_id,queue_number,queue_type,status,queue_date,reason,scheduled_at)
      VALUES (?,?,?,?,?,?,?)`,
      [student.id, queueNumber, "walk-in", "waiting", queueDate, reason.trim(), `${queueDate}T${queueTime}:00`]);
    await logActivity(req.session.user.id, "walk-in_registered", `Queue ${queueNumber} registered`);
    res.redirect("/queue");
  } catch (error) { next(error); }
});

app.post("/queue/:id/status", requireAuth, requireRole("nurse", "physician"), async (req, res, next) => {
  try {
    const { status } = req.body;
    if (!["waiting", "serving", "completed", "skipped", "cancelled"].includes(status)) return res.status(400).send("Invalid status");
    const entry = await get("SELECT queue_date FROM queue WHERE id=?", [req.params.id]);
    if (!entry) return res.status(404).send("Queue entry not found");
    if (entry.queue_date !== getClinicDate()) {
      return res.status(400).send("Queue status can only be updated on its scheduled date.");
    }
    await run("UPDATE queue SET status=? WHERE id=?", [status, req.params.id]);
    await logActivity(req.session.user.id, "queue_status", `Queue ${req.params.id} changed to ${status}`);
    res.redirect("/queue");
  } catch (error) { next(error); }
});

app.get("/dispensing", requireAuth, requireRole("nurse", "physician"), async (req, res, next) => {
  try {
    const today = getClinicDate();
    const queue = await all(`SELECT q.id,q.queue_number,q.student_id,q.reason,u.name,s.student_number
      FROM queue q JOIN students s ON s.id=q.student_id JOIN users u ON u.id=s.user_id
      WHERE q.queue_date=? AND q.status IN ('waiting','serving')
      ORDER BY q.id`, [today]);
    const scheduledAppointments = await all(`SELECT a.*,q.queue_number,u.name,s.student_number
      FROM appointments a
      JOIN students s ON s.id=a.student_id
      JOIN users u ON u.id=s.user_id
      LEFT JOIN queue q ON q.appointment_id=a.id
      WHERE a.appointment_date>=? AND a.status IN ('pending','approved')
      ORDER BY a.appointment_date,a.appointment_time`, [today]);
    const logs = await all(`SELECT d.*,u.name AS patient_name,s.student_number,
      m.medicine_name,staff.name AS staff_name,c.symptoms,c.observations,c.assessment
      FROM dispensing_logs d
      JOIN students s ON s.id=d.student_id
      JOIN users u ON u.id=s.user_id
      JOIN medicines m ON m.id=d.medicine_id
      JOIN users staff ON staff.id=d.staff_id
      LEFT JOIN consultations c ON c.id=d.consultation_id
      ORDER BY d.date_dispensed DESC`);
    res.render("medicine/index", {
      title: "Medicine Dispensing", user: req.session.user, queue, logs, scheduledAppointments, error: null
    });
  } catch (error) { next(error); }
});

app.post("/dispensing", requireAuth, requireRole("nurse", "physician"), async (req, res, next) => {
  try {
    const { queueId, symptoms, observations, assessment, medicineName, quantity } = req.body;
    const quantityValue = Number(quantity);
    if (!queueId || !symptoms || !symptoms.trim() || !medicineName || !medicineName.trim() ||
        !Number.isInteger(quantityValue) || quantityValue < 1) {
      return res.status(400).send("Enter a queue number, reported symptoms, medicine name, and a positive whole-number quantity.");
    }

    const selectedQueue = await get(
      "SELECT * FROM queue WHERE id=? AND queue_date=? AND status IN ('waiting','serving')",
      [queueId, getClinicDate()]
    );
    if (!selectedQueue) return res.status(400).send("Invalid queue number.");

    const name = medicineName.trim();
    let medicine = await get("SELECT id FROM medicines WHERE lower(medicine_name)=lower(?)", [name]);
    if (!medicine) {
      const created = await run("INSERT INTO medicines (medicine_name,description) VALUES (?,?)", [name, ""]);
      medicine = { id: created.id };
    }
    const consultation = await run(`INSERT INTO consultations
      (student_id,staff_id,queue_id,symptoms,observations,assessment,medicine,recommendations)
      VALUES (?,?,?,?,?,?,?,?)`,
      [selectedQueue.student_id, req.session.user.id, selectedQueue.id,
        symptoms.trim(), observations ? observations.trim() : "",
        assessment ? assessment.trim() : "", name, ""]);
    await run(`INSERT INTO dispensing_logs
      (consultation_id,student_id,medicine_id,quantity,staff_id)
      VALUES (?,?,?,?,?)`,
      [consultation.id, selectedQueue.student_id, medicine.id, quantityValue, req.session.user.id]);
    await run("UPDATE queue SET status='completed' WHERE id=?", [selectedQueue.id]);
    if (selectedQueue.appointment_id) {
      await run("UPDATE appointments SET status='completed' WHERE id=?", [selectedQueue.appointment_id]);
    }
    await logActivity(req.session.user.id, "medicine_dispensed",
      `Recorded consultation and dispensed ${name} quantity ${quantityValue} to ${selectedQueue.queue_number}`);
    res.redirect("/dispensing");
  } catch (error) { next(error); }
});

app.get("/reports", requireAuth, requireRole("nurse", "physician"), async (req, res, next) => {
  try {
    const month = req.query.month || getClinicMonth();
    const appointments = await get("SELECT COUNT(*) AS count FROM appointments WHERE substr(appointment_date,1,7)=?", [month]);
    const walkIns = await get("SELECT COUNT(*) AS count FROM queue WHERE queue_type='walk-in' AND substr(queue_date,1,7)=?", [month]);
    const consultations = await get("SELECT COUNT(*) AS count FROM consultations WHERE substr(datetime(consultation_date,'+8 hours'),1,7)=?", [month]);
    const dispensing = await get("SELECT COUNT(*) AS count FROM dispensing_logs WHERE substr(datetime(date_dispensed,'+8 hours'),1,7)=?", [month]);
    const reasons = await all("SELECT reason,COUNT(*) AS count FROM appointments WHERE substr(appointment_date,1,7)=? GROUP BY reason ORDER BY count DESC LIMIT 5", [month]);
    const medicineStats = await all(`SELECT m.medicine_name AS label,COUNT(*) AS count
      FROM dispensing_logs d
      JOIN medicines m ON m.id=d.medicine_id
      WHERE substr(datetime(d.date_dispensed,'+8 hours'),1,7)=?
      GROUP BY m.id,m.medicine_name
      ORDER BY count DESC LIMIT 5`, [month]);
    res.render("reports/index", {
      title: "Monthly Reports", user: req.session.user, month,
      stats: { appointments: appointments.count, walkIns: walkIns.count, consultations: consultations.count, dispensing: dispensing.count },
      reasons, medicineStats
    });
  } catch (error) { next(error); }
});

app.get("/api/queue", async (req, res, next) => {
  try {
    const queue = await all(`SELECT q.*,u.name FROM queue q JOIN students s ON s.id=q.student_id JOIN users u ON u.id=s.user_id WHERE q.queue_date=? ORDER BY q.id`, [getClinicDate()]);
    res.json(queue);
  } catch (error) { next(error); }
});

app.use((req, res) => res.status(404).render("error", { title: "Page not found", message: "The requested page could not be found.", user: req.session.user || null }));

app.use((error, req, res, next) => {
  console.error(error);
  if (res.headersSent) return next(error);
  res.status(500).render("error", { title: "Something went wrong", message: "An unexpected error occurred. Please try again.", user: req.session.user || null });
});

module.exports = app;
