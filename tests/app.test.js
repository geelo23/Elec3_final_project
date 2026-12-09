const path = require("path");

const testDb = path.join(__dirname, "test.sqlite");
process.env.DB_PATH = testDb;
process.env.SESSION_SECRET = "test-secret";

const request = require("supertest");
const app = require("../app");
const { initializeDatabase, db, run, get } = require("../config/database");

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
  const response = await agent.post("/appointments").type("form").send({
    appointmentDate: "2027-01-15",
    appointmentTime: "09:00",
    reason: "Routine health check"
  });
  expect(response.status).toBe(302);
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

  const user = await run(
    "INSERT INTO users (name,email,password,role) VALUES (?,?,?,?)",
    ["Dispensing Test Student", "dispensing@test.edu", "unused-hash", "student"]
  );
  const student = await run(
    "INSERT INTO students (user_id,student_number,course,year_level) VALUES (?,?,?,?)",
    [user.id, "DISP-001", "BSIT", "1"]
  );
  const queue = await run(
    "INSERT INTO queue (student_id,queue_number,queue_type,status,queue_date,reason) VALUES (?,?,?,?,CURRENT_DATE,?)",
    [student.id, "Q-DISP", "walk-in", "waiting", "Test symptoms"]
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
