const path = require("path");

const testDb = path.join(__dirname, "test.sqlite");
process.env.DB_PATH = testDb;
process.env.SESSION_SECRET = "test-secret";

const request = require("supertest");
const app = require("../app");
const { initializeDatabase, db, run } = require("../config/database");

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

test("nurse login can access appointment management", async () => {
  const agent = request.agent(app);
  await agent.post("/login").type("form").send({
    email: "nurse@school.edu",
    password: "Password123!"
  });
  const response = await agent.get("/appointment-management");
  expect(response.status).toBe(200);
  expect(response.text).toContain("Appointment Management");
});
