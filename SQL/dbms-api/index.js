const express = require('express');
const cors = require('cors');
const { spawn } = require('child_process');
const app = express();
const port = 3001;

// Persistent DBMS process with enhanced error handling
let dbmsProcess;
let commandQueue = [];
let isProcessing = false;
let isRestarting = false;

const origins = ['http://127.0.0.1:3000', 'http://localhost:3000'];
app.disable('x-powered-by');
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (!['127.0.0.1', 'localhost'].includes(req.hostname) ||
      (origin && !origins.includes(origin))) {
    return res.sendStatus(403);
  }
  next();
});
app.use(cors({ origin: origins }));
app.use(express.json({ limit: '16kb', inflate: false }));
app.use((err, req, res, next) => {
  res.status(err.status || 400).json({ error: true, output: 'Invalid request body' });
});

// Error-tolerant DBMS process management
function startDBMS() {
  if (isRestarting) return;
  
  try {
    dbmsProcess = spawn(
      `${__dirname}/../SQL/bin/dbms.exe`,
      [],
      { 
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true
      }
    );

    dbmsProcess.stdin.on('error', (err) => console.error('DBMS input:', err.message));
    dbmsProcess.on('error', (err) => {
      console.error('DBMS Process Error:', err.message);
      scheduleRestart();
    });

    dbmsProcess.stderr.on('data', (data) => {
      const errorMsg = data.toString().trim();
      if (errorMsg) console.error('DBMS Runtime Error:', errorMsg);
    });

    dbmsProcess.on('exit', (code, signal) => {
      if (code !== 0) {
        console.error(`DBMS process exited unexpectedly with code ${code} and signal ${signal}`);
      }
      scheduleRestart();
    });

    isRestarting = false;
    console.log('DBMS process started successfully');

  } catch (err) {
    console.error('Failed to start DBMS process:', err.message);
    scheduleRestart();
  }
}

function scheduleRestart() {
  if (isRestarting) return;
  
  isRestarting = true;
  console.log('Attempting to restart DBMS process in 1 second...');
  setTimeout(() => {
    isRestarting = false;
    startDBMS();
  }, 1000);
}

// Robust command processing
async function processCommand(command, res) {
  return new Promise((resolve) => {
    const child = dbmsProcess;
    if (!child || isRestarting || child.killed || !child.stdin.writable) {
      res.status(503).json({ 
        output: 'DBMS is temporarily unavailable. Please try again shortly.',
        error: true
      });
      return resolve();
    }

    let output = '';
    let timeoutId;
    const commandTimeout = 10000; // 10 seconds timeout

    const cleanup = () => {
      clearTimeout(timeoutId);
      child.stdout.off('data', dataHandler);
      child.off('exit', unavailable);
    };

    const dataHandler = (data) => {
      output += data.toString();
      
      if (output.length > 1024 * 1024) {
        abort(502, 'Response too large');
        return;
      }

      // Detect command completion
      if (/(\n|\r\n)[\w]+> $/.test(output)) {
        cleanup();
        
        const cleanOutput = output
          .replace(/(\n|\r\n)[\w]+> $/, '')
          .trim();

        res.json({ 
          output: cleanOutput,
          error: cleanOutput.toLowerCase().includes('error')
        });
        resolve();
      }
    };

    const abort = (status, message) => {
      cleanup();
      if (child.exitCode === null && !child.killed) child.kill();
      res.status(status).json({ output: message, error: true });
      resolve();
    };
    const unavailable = () => abort(503, 'DBMS unavailable');
    child.once('exit', unavailable);
    timeoutId = setTimeout(() => abort(504, 'Command timed out'), commandTimeout);

    child.stdout.on('data', dataHandler);
    
    try {
      child.stdin.write(`${command}\n`);
    } catch (err) {
      cleanup();
      res.status(500).json({
        output: 'Failed to send command to DBMS',
        error: true
      });
      resolve();
    }
  });
}

// Queue management with error handling
app.post('/execute', async (req, res) => {
  try {
    const command = req.body?.command;
    if (typeof command !== 'string' || !command.trim() ||
        /[\r\n\0\x1a]/.test(command) || /^exit$/i.test(command.trim())) {
      return res.status(400).json({
        output: 'Invalid command format',
        error: true
      });
    }

    if (commandQueue.length >= 32) {
      return res.status(429).json({ error: true, output: 'Command queue full' });
    }
    commandQueue.push({ command, res });
    
    if (!isProcessing) {
      isProcessing = true;
      while (commandQueue.length > 0) {
        const current = commandQueue.shift();
        try {
          await processCommand(current.command, current.res);
        } catch (err) {
          console.error('Command processing error:', err);
          current.res.status(500).json({
            output: 'Internal server error during command processing',
            error: true
          });
        }
      }
      isProcessing = false;
    }
  } catch (err) {
    console.error('API endpoint error:', err);
    res.status(500).json({
      output: 'Internal server error',
      error: true
    });
  }
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({
    status: !isRestarting && dbmsProcess && !dbmsProcess.killed ? 'healthy' : 'unhealthy',
    queueLength: commandQueue.length
  });
});

// Start the server with error handling
module.exports = app;
if (require.main === module) startServer();

function startServer() {
  const server = app.listen(port, '127.0.0.1', () => {
    console.log(`API server running on http://127.0.0.1:${port}`);
    startDBMS();
  });

  function shutdown() {
    server.close(() => {
      if (dbmsProcess) dbmsProcess.kill();
      process.exit(0);
    });
  }
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
