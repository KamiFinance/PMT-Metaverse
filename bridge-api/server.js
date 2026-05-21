import 'dotenv/config';
import express from 'express';
import cors    from 'cors';
import { WebSocketServer } from 'ws';
import { JsonRpcProvider, Contract, ethers } from 'ethers';
import worldRouter      from './routes/world.js';
import transactRouter   from './routes/transactions.js';
import eventsRouter     from './routes/events.js';
import { startChainWatcher } from './chain-watcher.js';

const app = express();
app.use(cors());
app.use(express.json());

// Auth middleware for UE5 server calls
app.use((req, res, next) => {
  const key = req.headers['x-api-key'];
  if (key !== process.env.UE5_API_KEY && process.env.NODE_ENV !== 'development') {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
});

app.use('/world',        worldRouter);
app.use('/transactions', transactRouter);
app.use('/events',       eventsRouter);

app.get('/health', (_, res) => res.json({
  status: 'ok',
  chain:  process.env.PMT_CHAIN_ID,
  rpc:    process.env.PMT_RPC_URL,
}));

const PORT = process.env.PORT || 4000;
const server = app.listen(PORT, () => {
  console.log(`PMT Bridge API running on http://localhost:${PORT}`);
});

// WebSocket — pushes real-time chain events to UE5 (and browser overlay)
const wss = new WebSocketServer({ server, path: '/ws' });
export const broadcast = (data) => {
  const msg = JSON.stringify(data);
  wss.clients.forEach(c => {
    if (c.readyState === 1) c.send(msg);
  });
};

wss.on('connection', (ws) => {
  console.log('WS client connected');
  ws.send(JSON.stringify({ type: 'connected', chain: process.env.PMT_CHAIN_ID }));
});

startChainWatcher(broadcast);
