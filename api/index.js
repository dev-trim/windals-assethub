const { openDatabaseAsync } = require('../db/schema');
const { seedDatabase } = require('../db/seed');
const { handleApi } = require('../routes/api');

let dbPromise;

async function getDb() {
  if (!dbPromise) {
    dbPromise = openDatabaseAsync().then(database => {
      seedDatabase(database);
      return database;
    });
  }
  return dbPromise;
}

module.exports = async (req, res) => {
  try {
    const database = await getDb();
    await handleApi(req, res, database);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: err.message || 'Serverless function error' }));
  }
};
