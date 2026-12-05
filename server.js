const app = require("./app");
const { initializeDatabase } = require("./config/database");

const port = process.env.PORT || 3000;

initializeDatabase()
  .then(() => {
    app.listen(port, () => console.log(`School Clinic System running on http://localhost:${port}`));
  })
  .catch((error) => {
    console.error("Database initialization failed:", error);
    process.exit(1);
  });
