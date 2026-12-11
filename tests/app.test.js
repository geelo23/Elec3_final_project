const path = require("path");

const testDb = path.join(__dirname, "test.sqlite");
process.env.DB_PATH = testDb;
process.env.SESSION_SECRET = "test-secret";

const request = require("supertest");
const app = require("../app");
const { initializeDatabase, db, run, get } = require("../config/database");
const { getClinicDate } = require("../utils/clinic-date");
const { parseHolidayIcs } = require("../utils/philippines-holidays");

function nextClinicDate() {
  const [year, month, day] = getClinicDate().split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day + 1, 12)).toISOString().slice(0, 10);
}

beforeAll(async () => {
  await initializeDatabase();
  await run("PRAGMA foreign_keys = OFF");
  await run("DELETE FROM dispensing_logs");
  await run("DELETE FROM consultations");
  await run("DELETE FROM queue");
  await run("DELETE FROM appointments");
  await run("DELETE FROM students");
  await run("DELETE FROM users WHERE email LIKE '%@test.edu'");
  await run("PRAGMA foreign_keys = ON");
});

afterAll((done) => {
  db.close(done);
});

test("login page is accessible", async () => {
  const response = await request(app).get("/login");
  expect(response.status).toBe(200);
  expect(response.text).toContain("School Clinic Login");
});

test("Google holiday feed parser reads Philippine holidays", () => {
  const holidays = parseHolidayIcs([
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "DTSTART;VALUE=DATE:20261225",
    "SUMMARY:Christmas Day",
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n"));
  expect(holidays).toEqual([{ date: "2026-12-25", name: "Christmas Day" }]);
});

test("architecture and UI/UX comparison pages are available", async () => {
  const architecture = await request(app).get("/architecture");
  expect(architecture.status).toBe(200);
  expect(architecture.text).toContain("School Clinic System Architecture");

  const comparison = await request(app).get("/compare");
  expect(comparison.status).toBe(200);
  expect(comparison.text).toContain("AI Slop vs. Engineered UI/UX");
});

test("student can register and access dashboard", async () => {
  const agent = request.agent(app);
  const register = await agent.post("/register").type("form").send({
    name: "Test Student",
    email: "student@test.edu",
    password: "Password123!",
    studentNumber: "2026-0001",
    course: "BSIT",
    yearLevel: "1"
  });
  expect(register.status).toBe(302);

  const dashboard = await agent.get("/dashboard");
  expect(dashboard.status).toBe(200);
  expect(dashboard.text).toContain("Welcome, Test Student");

  const student = await get(`SELECT s.id FROM students s
    JOIN users u ON u.id=s.user_id WHERE u.email=?`, ["student@test.edu"]);
  await run(`INSERT INTO consultations
    (student_id,staff_id,symptoms,observations,assessment,medicine)
    VALUES (?,?,?,?,?,?)`,
    [student.id, 1, "Headache", "Alert", "Mild headache", "Paracetamol"]);
  const consultationDashboard = await agent.get("/dashboard");
  expect(consultationDashboard.text).toContain("medical-record");
  expect(consultationDashboard.text).toContain("Consultation record");
  expect(consultationDashboard.text).toContain("Paracetamol");
});

test("student can book an appointment", async () => {
  const agent = request.agent(app);
  await agent.post("/register").type("form").send({
    name: "Booking Student",
    email: "booking@test.edu",
    password: "Password123!",
    studentNumber: "2026-0002",
    course: "BSCS",
    yearLevel: "2"
  });
  const bookingPage = await agent.get("/appointments/book");
  expect(bookingPage.status).toBe(200);
  expect(bookingPage.text).toContain("google-calendar-layout");
  expect(bookingPage.text).toContain("Philippine holidays");
  expect(bookingPage.text).toContain("data-open-dialog");
  expect(bookingPage.text).toContain('class="booking-add"');
  expect(bookingPage.text).toContain('id="appointmentDialog"');
  expect(bookingPage.text).toContain("draggable-booking");
  expect(bookingPage.text).toContain('aria-label="Previous week"');
  expect(bookingPage.text).toContain('aria-label="Next week"');

  const appointmentDate = nextClinicDate();
  const response = await agent.post("/appointments").type("form").send({
    appointmentDate,
    appointmentTime: "09:00",
    reason: "Routine health check"
  });
  expect(response.status).toBe(302);
  const sameDayResponse = await agent.post("/appointments").type("form").send({
    appointmentDate: getClinicDate(),
    appointmentTime: "10:00",
    reason: "Same-day appointment symptoms"
  });
  expect(sameDayResponse.status).toBe(302);

  const appointment = await get(`SELECT a.* FROM appointments a
    JOIN students s ON s.id=a.student_id
    WHERE s.student_number=? AND a.appointment_date=?`, ["2026-0002", appointmentDate]);
  const sameDayAppointment = await get(`SELECT a.* FROM appointments a
    JOIN students s ON s.id=a.student_id
    WHERE s.student_number=? AND a.appointment_date=?`, ["2026-0002", getClinicDate()]);
  const reschedule = await agent.post(`/appointments/${appointment.id}/reschedule`).send({
    appointmentDate: nextClinicDate(),
    appointmentTime: "10:00"
  });
  expect(reschedule.status).toBe(200);
  expect(reschedule.body.ok).toBe(true);
  const movedAppointment = await get("SELECT * FROM appointments WHERE id=?", [appointment.id]);
  expect(movedAppointment.appointment_time).toBe("10:00");
  const conflict = await agent.post(`/appointments/${appointment.id}/reschedule`).send({
    appointmentDate: getClinicDate(),
    appointmentTime: "10:00"
  });
  expect(conflict.status).toBe(409);
  const nurse = request.agent(app);
  await nurse.post("/login").type("form").send({
    email: "nurse@school.edu",
    password: "Password123!"
  });

  const dashboard = await nurse.get("/dashboard");
  expect(dashboard.status).toBe(200);
  expect(dashboard.text).toContain("Booking Student");

  const pendingQueuePage = await nurse.get("/queue");
  expect(pendingQueuePage.text).toContain("Appointments awaiting approval");
  expect(pendingQueuePage.text).toContain("Booking Student");
  const pendingMedicinePage = await nurse.get("/dispensing");
  expect(pendingMedicinePage.text).toContain("Booking Student");
  expect(pendingMedicinePage.text).toContain("pending");

  await nurse.post(`/appointments/${appointment.id}/status`).type("form").send({ status: "approved" });
  await nurse.post(`/appointments/${sameDayAppointment.id}/status`).type("form").send({ status: "approved" });
  const queueEntry = await get("SELECT * FROM queue WHERE appointment_id=?", [appointment.id]);
  const queuePage = await nurse.get("/queue");
  expect(queuePage.status).toBe(200);
  expect(queuePage.text).toContain("Booking Student");
  expect(queuePage.text).toContain(appointmentDate);

  const medicinePage = await nurse.get("/dispensing");
  expect(medicinePage.status).toBe(200);
  expect(medicinePage.text).toContain("Upcoming appointment requests");
  expect(medicinePage.text).toContain("Booking Student");
  expect(medicinePage.text).toContain(queueEntry.queue_number);
  expect(medicinePage.text).toContain('data-symptoms="Same-day appointment symptoms"');
});

test("nurse can access appointment management and record dispensing", async () => {
  const agent = request.agent(app);
  await agent.post("/login").type("form").send({
    email: "nurse@school.edu",
    password: "Password123!"
  });
  const response = await agent.get("/appointment-management");
  expect(response.status).toBe(200);
  expect(response.text).toContain("Appointment Management");

  const walkIn = await agent.post("/queue").type("form").send({
    name: "Walk-in Test Student",
    email: "walkin@test.edu",
    password: "Password123!",
    studentNumber: "WALK-001",
    course: "BSIT",
    yearLevel: "1",
    queueDate: getClinicDate(),
    queueTime: "08:00",
    reason: "Walk-in symptoms"
  });
  expect(walkIn.status).toBe(302);

  const dashboard = await agent.get("/dashboard");
  expect(dashboard.text).toContain("Walk-in Test Student");
  const queuePage = await agent.get("/queue");
  expect(queuePage.text).toContain("Walk-in Test Student");
  const dispensingPage = await agent.get("/dispensing");
  expect(dispensingPage.text).toContain("Walk-in Test Student");
  expect(dispensingPage.text).toContain('data-symptoms="Walk-in symptoms"');

  const user = await run(
    "INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)",
    ["Dispensing Test Student", "dispensing@test.edu", "unused-hash", "student"]
  );
  const student = await run(
    "INSERT INTO students (user_id,student_number,course,year_level) VALUES (?,?,?,?)",
    [user.id, "DISP-001", "BSIT", "1"]
  );
  await run(
    "INSERT INTO appointments (student_id,appointment_date,appointment_time,reason) VALUES (?,?,?,?)",
    [student.id, getClinicDate(), "11:00", "Headache"]
  );
  const queue = await run(
    "INSERT INTO queue (student_id,queue_number,queue_type,status,queue_date,reason) VALUES (?,?,?,?,?,?)",
    [student.id, "Q-DISP", "walk-in", "waiting", getClinicDate(), "Test symptoms"]
  );

  const page = await agent.get("/dispensing");
  expect(page.status).toBe(200);
  expect(page.text).toContain("Medicine Dispensing Log");
  expect(page.text).toContain("Q-DISP");

  const saved = await agent.post("/dispensing").type("form").send({
    queueId: queue.id,
    symptoms: "Headache",
    observations: "Alert and responsive",
    assessment: "Mild headache",
    medicineName: "Test medicine",
    quantity: "2"
  });
  expect(saved.status).toBe(302);

  const reports = await agent.get("/reports");
  expect(reports.status).toBe(200);
  expect(reports.text).toContain("analytics-chart");
  expect(reports.text).toContain("Frequently reported reasons");
  expect(reports.text).toContain("Medicine dispensing records");
  expect(reports.text).toContain("Headache");
  expect(reports.text).toContain("Test medicine");
  expect(reports.text).not.toContain("Open dispensing log");

  const history = await agent.get("/dispensing");
  expect(history.text).toContain("Test medicine");
  expect(history.text).toContain("Dispensing Test Student");
  expect(history.text).toContain("Alert and responsive");

  const completedQueue = await get("SELECT status FROM queue WHERE id=?", [queue.id]);
  expect(completedQueue.status).toBe("completed");
  const consultation = await get("SELECT * FROM consultations WHERE queue_id=?", [queue.id]);
  expect(consultation.symptoms).toBe("Headache");
  expect(consultation.assessment).toBe("Mild headache");
});
