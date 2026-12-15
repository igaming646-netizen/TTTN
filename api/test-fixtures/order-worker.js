const express = require('express');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'multi-process-test-secret';

const app = express();
app.use(express.json());
app.use('/api/orders', require('../routes/orders'));
app.use((error, _req, res, _next) => res.status(error.status || 500).json({ error: error.message }));

const server = app.listen(0, '127.0.0.1', () => {
  process.stdout.write(`READY:${server.address().port}\n`);
});

function shutdown() {
  server.close(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
