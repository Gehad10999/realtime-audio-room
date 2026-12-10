import type { WebSocket } from "ws";

export type ParticipantStatus = "connected" | "disconnected";

export interface RoomParticipant {
  userId: string;
  username: string;
  socket: WebSocket | null;
  status: ParticipantStatus;
  joinedAt: string;
  disconnectedAt?: string;
}

export interface Room {
  id: string;
  participants: Map<string, RoomParticipant>;
  createdAt: string;
}

export interface SocketMembership {
  roomId: string;
  userId: string;
}
