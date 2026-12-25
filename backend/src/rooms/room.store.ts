
import type { WebSocket } from "ws";
import type { SocketMembership } from "./room.types.js";

export const localConnections = new Map<
  string,
  Map<string, WebSocket>
>();

export const socketMembership = new WeakMap<
  WebSocket,
  SocketMembership
>();

export const reconnectionTimers = new Map<
  string,
  NodeJS.Timeout
>();

export function addLocalConnection(
  roomId: string,
  userId: string,
  socket: WebSocket
): void {
  let roomConnections = localConnections.get(roomId);

  if (!roomConnections) {
    roomConnections = new Map();
    localConnections.set(roomId, roomConnections);
  }

  roomConnections.set(userId, socket);
}

export function removeLocalConnection(
  roomId: string,
  userId: string
): void {
  const roomConnections = localConnections.get(roomId);

  if (!roomConnections) {
    return;
  }

  roomConnections.delete(userId);

  if (roomConnections.size === 0) {
    localConnections.delete(roomId);
  }
}
