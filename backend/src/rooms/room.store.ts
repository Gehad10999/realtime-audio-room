import type { WebSocket } from "ws";
import type { Room, SocketMembership } from "./room.types.js";

export const rooms = new Map<
  string,
  Room
>();

export const socketMembership = new WeakMap<
  WebSocket,
  SocketMembership
>();

export const reconnectionTimers = new Map<
  string,
  NodeJS.Timeout
>();