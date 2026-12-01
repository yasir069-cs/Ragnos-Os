import type { Response } from 'express';

type GateEventType = 'gate_event' | 'attendance_updated';

const clients = new Map<Response, string>();
const MAX_STREAMS = 100;
const MAX_STREAMS_PER_USER = 3;

function send(client: Response, type: GateEventType | 'heartbeat'): void {
  if (!client.write(`data: ${JSON.stringify({ type })}\n\n`)) {
    client.end();
  }
}

export function registerSseClient(
  res: Response,
  userId: string,
  canStillRead: () => Promise<boolean>
): void {
  const userStreams = [...clients.values()].filter((id) => id === userId).length;
  if (clients.size >= MAX_STREAMS || userStreams >= MAX_STREAMS_PER_USER) {
    res.status(429).json({ ok: false, error: 'STREAM_LIMIT_REACHED' });
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders();
  clients.set(res, userId);

  let timer: ReturnType<typeof setTimeout>;
  const scheduleHeartbeat = () => {
    timer = setTimeout(() => {
      void canStillRead().then((allowed) => {
        if (!clients.has(res)) return;
        if (!allowed) {
          res.end();
          return;
        }
        send(res, 'heartbeat');
        scheduleHeartbeat();
      }).catch(() => res.end());
    }, 25_000);
    timer.unref();
  };
  res.on('close', () => {
    clients.delete(res);
    clearTimeout(timer);
  });

  send(res, 'heartbeat');
  scheduleHeartbeat();
}

export function broadcastGateEvent(type: GateEventType): void {
  for (const client of clients.keys()) {
    try {
      send(client, type);
    } catch {
      client.destroy();
    }
  }
}
