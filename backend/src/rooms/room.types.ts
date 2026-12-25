export type ParticipantStatus = "connected" | "disconnected";

export interface StoredParticipant {
  userId: string;
  username: string;
  status: ParticipantStatus;
  joinedAt: string;
  disconnectedAt?: string;
}

export interface Room {
  id: string;
  participants: Map<string, StoredParticipant>;
  createdAt: string;
}

export interface SocketMembership {
  roomId: string;
  userId: string;
}
