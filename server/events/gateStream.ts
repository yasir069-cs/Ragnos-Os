import type { Response } from 'express';

export interface GateStreamPayload {
  type: 'gate_event' | 'attendance_updated' | 'heartbeat';
  timestamp: string;
  data: unknown;
}

const clients = new Set<Response>();

export function registerSseClient(res: Response): void {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  clients.add(res);

  res.write(
    `data: ${JSON.stringify({
      type: 'heartbeat',
      timestamp: new Date().toISOString(),
      data: { connected: true },
    })}\n\n`
  );

  res.on('close', () => {
    clients.delete(res);
  });
}

export function broadcastGateEvent(payload: GateStreamPayload): void {
  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(serialized);
    } catch {
      clients.delete(client);
    }
  }
}
