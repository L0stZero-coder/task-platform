const clients = new Set();
let eventId = 0;

function writeEvent(res, type, payload) {
  eventId += 1;
  res.write(`id: ${eventId}\n`);
  res.write(`event: ${type}\n`);
  res.write(`data: ${JSON.stringify({ ...payload, emittedAt: new Date().toISOString() })}\n\n`);
}

export function addEventClient(req, res) {
  res.status(200);
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  const client = { res, userId: Number(req.user.id) };
  clients.add(client);
  writeEvent(res, 'connected', { userId: client.userId });

  const heartbeat = setInterval(() => {
    if (!res.writableEnded) res.write(': keep-alive\n\n');
  }, 20_000);
  heartbeat.unref();

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
    if (!res.writableEnded) res.end();
  });
}

export function broadcastEvent(type, payload = {}) {
  for (const client of clients) {
    if (payload.userId && Number(payload.userId) !== client.userId) continue;
    if (!client.res.writableEnded) writeEvent(client.res, type, payload);
  }
}
