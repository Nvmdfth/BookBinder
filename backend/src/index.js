const { createApp } = require('./app');
const { initDb } = require('./db/db');
const { startBackups } = require('./services/backupStore');
const { startFacts } = require('./services/bookFacts');

const PORT = process.env.PORT || 5000;

// The development fallback secret is public, so anyone could forge a session with it
if (!process.env.JWT_SECRET) {
  console.error('Set JWT_SECRET before starting BookBinder.');
  process.exit(1);
}

const app = createApp();

// Boot Initializations
async function startServer() {
  try {
    // 1. Initial migration checks & seeding
    await initDb();
    startBackups();
    startFacts();

    // 2. Start Listener
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 BookBinder Backend listening on HTTP port: ${PORT}`);
    });
  } catch (error) {
    console.error('❌ Server startup failed due to database errors:', error);
    process.exit(1);
  }
}

startServer();
