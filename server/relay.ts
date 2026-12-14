import os from 'node:os';
import { WebSocket, WebSocketServer } from 'ws';

interface RelayFrame {
  kind: 'join' | 'envelope';
  roomId?: string;
  clientId?: string;
  role?: 'host' | 'client';
  envelope?: unknown;
}

const PORT = Number(process.env.PORT || 8787);
const rooms = new Map<string, Set<WebSocket>>();
const socketRoom = new WeakMap<WebSocket, string>();

const wss = new WebSocketServer({ host: '0.0.0.0', port: PORT });

function leaveCurrentRoom(ws: WebSocket): void {
  const prevRoom = socketRoom.get(ws);
  if (!prevRoom) {
    return;
  }
  const members = rooms.get(prevRoom);
  if (members) {
    members.delete(ws);
    if (members.size === 0) {
      rooms.delete(prevRoom);
    }
  }
  socketRoom.delete(ws);
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let frame: RelayFrame;
    try {
      frame = JSON.parse(String(raw)) as RelayFrame;
    } catch {
      return;
    }

    const roomId = (frame.roomId ?? '').trim().toUpperCase();
    if (!roomId) {
      return;
    }

    if (frame.kind === 'join') {
      leaveCurrentRoom(ws);
      let members = rooms.get(roomId);
      if (!members) {
        members = new Set<WebSocket>();
        rooms.set(roomId, members);
      }
      members.add(ws);
      socketRoom.set(ws, roomId);
      return;
    }

    if (frame.kind === 'envelope' && frame.envelope !== undefined) {
      const members = rooms.get(roomId);
      if (!members) {
        return;
      }
      const serialized = JSON.stringify({
        kind: 'envelope',
        roomId,
        envelope: frame.envelope,
      });
      for (const peer of members) {
        if (peer !== ws && peer.readyState === WebSocket.OPEN) {
          peer.send(serialized);
        }
      }
    }
  });

  ws.on('close', () => {
    leaveCurrentRoom(ws);
  });
});

function getLanAddresses(): string[] {
  const addresses: string[] = [];
  const interfaces = os.networkInterfaces();
  for (const entries of Object.values(interfaces)) {
    for (const info of entries ?? []) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push(info.address);
      }
    }
  }
  return addresses;
}

wss.on('listening', () => {
  const lanIps = getLanAddresses();
  console.log(`KaraokeFlow LAN relay listening on ws://0.0.0.0:${PORT}`);
  for (const ip of lanIps) {
    console.log(`  LAN endpoint: ws://${ip}:${PORT}`);
  }
});
