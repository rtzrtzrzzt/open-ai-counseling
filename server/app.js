/**
 * Open AI Counseling — Express 入口
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });

const fs = require('fs');
const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const { connectDB, closeDB } = require('./config/db');
const { success } = require('./utils/response');

const app = express();
const PORT = process.env.PORT || 3000;

app.set('etag', false);

app.use(cors());
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (req, res) => {
  success(res, { status: 'running', timestamp: Date.now() });
});

app.use('/api/auth', require('./routes/auth'));
app.use('/api/psych-consultation', require('./routes/psych-consultation'));
app.use('/api/ai-psych', require('./routes/psych-stream'));

if (process.env.NODE_ENV === 'production') {
  const webDist = path.join(__dirname, '..', 'web', 'dist');
  if (fs.existsSync(webDist)) {
    app.use(express.static(webDist, { index: false }));
    app.get(/^(?!\/api).*/, (req, res) => {
      res.sendFile(path.join(webDist, 'index.html'));
    });
  }
}

app.use((req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    message: `Not found: ${req.method} ${req.originalUrl}`
  });
});

app.use((err, req, res, _next) => {
  console.error('[GlobalError]', err);
  res.status(500).json({ success: false, data: null, message: '服务器内部错误' });
});

async function start() {
  try {
    await connectDB();
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`[Server] http://0.0.0.0:${PORT}`);
      console.log(`[Server] health: http://127.0.0.1:${PORT}/health`);
    });
  } catch (e) {
    console.error('[Server] 启动失败', e);
    process.exit(1);
  }
}

process.on('SIGINT', async () => {
  await closeDB();
  process.exit(0);
});
process.on('SIGTERM', async () => {
  await closeDB();
  process.exit(0);
});

start();
