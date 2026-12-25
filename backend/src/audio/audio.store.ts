import type { WebSocket } from "ws";

export interface AudioMembership {
  roomId: string;
  userId: string;
  activeRecordingId?: string;
}

export const audioMembership = new Map<WebSocket, AudioMembership>();

export function removeAudioMembership(
  roomId: string,
  userId: string
): void {
  for (const [socket, membership] of audioMembership) {
    if (
      membership.roomId === roomId &&
      membership.userId === userId
    ) {
      audioMembership.delete(socket);
    }
  }
}

export function closeAudioConnections(
  roomId: string,
  userId: string
): void {
  for (const [socket, membership] of audioMembership) {
    if (
      membership.roomId !== roomId ||
      membership.userId !== userId
    ) {
      continue;
    }

    audioMembership.delete(socket);

    if (socket.readyState === socket.OPEN) {
      socket.close(1000, "Room connection closed");
    }
  }
}