const { openDatabase } = require('../db/schema');
const { seedDatabase } = require('../db/seed');
const { handleApi } = require('../routes/api');

let db;

function getDb() {
  if (!db) {
    db = openDatabase();
    seedDatabase(db);
  }
  return db;
}

module.exports = async (req, res) => {
  try {
    const database = getDb();
    await handleApi(req, res, database);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err.message || 'Serverless function error' }));
  }
};
