import { randomUUID } from "node:crypto";
import type { WebSocket } from "ws";
import {
  localConnections,
  socketMembership,
  reconnectionTimers,
  addLocalConnection,
  removeLocalConnection
} from "./room.store.js";
import type { StoredParticipant } from "./room.types.js";
import type { RoomEventMessage } from "../redis/redis.pubsub.js";
import {
  createRoom as createRoomInRedis,
  getRoom,
  joinParticipant,
  updateParticipant,
  removeParticipant,
  removeDisconnectedParticipant
} from "./room.repository.js";
import { publishRoomEvent } from "../redis/redis.pubsub.js";
import { closeAudioConnections } from "../audio/audio.store.js";

const RECONNECTION_GRACE_PERIOD = 30_000;

function getParticipantKey(roomId: string, userId: string): string {
  return `${roomId}:${userId}`;
}

function sendEvent(socket: WebSocket, event: object): void {
  if (socket.readyState !== socket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(event));
}

function getParticipants(room: Awaited<ReturnType<typeof getRoom>>) {
  if (!room) {
    return [];
  }

  return Array.from(room.participants.values()).map((participant) => ({
    userId: participant.userId,
    username: participant.username,
    joinedAt: participant.joinedAt,
    status: participant.status
  }));
}

export function broadcastRoomEventLocally(
  message: RoomEventMessage
): void {
  const connections = localConnections.get(message.roomId);

  if (!connections) {
    return;
  }

  for (const [userId, socket] of connections) {
    if (userId === message.excludedUserId) {
      continue;
    }

    sendEvent(socket, message.event);
  }
}

export async function logRoomsState(): Promise<void> {
  console.log("\n========== ROOMS STATE ==========");

  // This logger only knows about connections on this instance.
  for (const [roomId, connections] of localConnections) {
    const room = await getRoom(roomId);

    if (!room) {
      continue;
    }

    console.log(`\nRoom ID: ${roomId}`);
    console.log(`Participants count: ${room.participants.size}`);

    for (const [userId, participant] of room.participants) {
      console.log({
        userId,
        username: participant.username,
        status: participant.status,
        socketConnected: connections.has(userId)
      });
    }
  }

  console.log("\n=================================\n");
}

export async function createRoom(
  socket: WebSocket,
  userId: string,
  username: string
): Promise<void> {
  if (socketMembership.has(socket)) {
    sendEvent(socket, {
      type: "error",
      code: "ALREADY_IN_ROOM",
      message: "Leave your current room before creating another one"
    });
    return;
  }

  const roomId = randomUUID();

  const participant: StoredParticipant = {
    userId,
    username,
    status: "connected",
    joinedAt: new Date().toISOString()
  };

  await createRoomInRedis(roomId, participant);

  socketMembership.set(socket, { roomId, userId });
  addLocalConnection(roomId, userId, socket);

  const room = await getRoom(roomId);

  sendEvent(socket, {
    type: "room.joined",
    roomId,
    participants: getParticipants(room)
  });

  sendEvent(socket, {
    type: "room.created",
    roomId
  });

  await logRoomsState();
}

export async function joinRoom(
  socket: WebSocket,
  roomId: string,
  userId: string,
  username: string
): Promise<void> {
  if (socketMembership.has(socket)) {
    sendEvent(socket, {
      type: "error",
      code: "ALREADY_IN_ROOM",
      message: "Leave your current room before joining another one"
    });
    return;
  }

  const participant: StoredParticipant = {
    userId,
    username,
    status: "connected",
    joinedAt: new Date().toISOString()
  };

  const result = await joinParticipant(roomId, participant);

  if (result === "room_not_found") {
    sendEvent(socket, {
      type: "error",
      code: "ROOM_NOT_FOUND",
      message: "Room does not exist"
    });
    return;
  }

  if (result === "already_connected") {
    sendEvent(socket, {
      type: "error",
      code: "USER_ALREADY_IN_ROOM",
      message: "User is already in this room"
    });
    return;
  }

  const timerKey = getParticipantKey(roomId, userId);

  // Cancel the pending removal timer after a successful reconnect.
  const timer = reconnectionTimers.get(timerKey);

  if (timer) {
    clearTimeout(timer);
    reconnectionTimers.delete(timerKey);
  }

  socketMembership.set(socket, { roomId, userId });
  addLocalConnection(roomId, userId, socket);

  const room = await getRoom(roomId);

  if (!room) {
    socketMembership.delete(socket);
    removeLocalConnection(roomId, userId);
    return;
  }

  sendEvent(socket, {
    type: "room.joined",
    roomId,
    participants: getParticipants(room)
  });

  if (result === "joined") {
    await publishRoomEvent(
      roomId,
      {
        type: "room.participant_joined",
        participant: {
          userId,
          username,
          joinedAt: room.participants.get(userId)?.joinedAt
        }
      },
      userId
    );
  } else {
    await publishRoomEvent(
      roomId,
      {
        type: "room.participant_reconnected",
        userId,
        username: room.participants.get(userId)?.username ?? username
      },
      userId
    );
  }

  await logRoomsState();
}

export async function leaveRoom(socket: WebSocket): Promise<void> {
  const membership = socketMembership.get(socket);

  if (!membership) {
    return;
  }

  const { roomId, userId } = membership;

  socketMembership.delete(socket);
  removeLocalConnection(roomId, userId);

  const timerKey = getParticipantKey(roomId, userId);
  const timer = reconnectionTimers.get(timerKey);

  if (timer) {
    clearTimeout(timer);
    reconnectionTimers.delete(timerKey);
  }

  closeAudioConnections(roomId, userId);

  await removeParticipant(roomId, userId);

  await publishRoomEvent(roomId, {
    type: "room.participant_left",
    userId
  });

  await logRoomsState();
}

export async function sendRoomMessage(
  socket: WebSocket,
  message: string
): Promise<void> {
  const membership = socketMembership.get(socket);

  if (!membership) {
    sendEvent(socket, {
      type: "error",
      code: "NOT_IN_ROOM",
      message: "Join a room before sending messages"
    });
    return;
  }

  const room = await getRoom(membership.roomId);

  if (!room) {
    return;
  }

  await publishRoomEvent(membership.roomId, {
    type: "room.message",
    userId: membership.userId,
    message,
    sentAt: new Date().toISOString()
  });
}

export async function handleUnexpectedDisconnect(
  socket: WebSocket
): Promise<void> {
  const membership = socketMembership.get(socket);

  if (!membership) {
    return;
  }

  const { roomId, userId } = membership;

  // Ignore stale socket close events after a newer socket has reconnected.
  const currentSocket = localConnections.get(roomId)?.get(userId);

  if (currentSocket !== socket) {
    socketMembership.delete(socket);
    return;
  }

  socketMembership.delete(socket);
  removeLocalConnection(roomId, userId);

  const participant = await getRoom(roomId).then(
    (room) => room?.participants.get(userId)
  );

  if (!participant) {
    return;
  }

  closeAudioConnections(roomId, userId);

  const disconnectedParticipant: StoredParticipant = {
    ...participant,
    status: "disconnected",
    disconnectedAt: new Date().toISOString()
  };

  await updateParticipant(roomId, disconnectedParticipant);

  await publishRoomEvent(roomId, {
    type: "room.participant_disconnected",
    userId,
    username: participant.username
  });

  const timerKey = getParticipantKey(roomId, userId);

  const previousTimer = reconnectionTimers.get(timerKey);

  if (previousTimer) {
    clearTimeout(previousTimer);
  }

  const timer = setTimeout(async () => {
    if (reconnectionTimers.get(timerKey) !== timer) {
      return;
    }

    reconnectionTimers.delete(timerKey);

    const removed = await removeDisconnectedParticipant(roomId, userId);

    if (!removed) {
      return;
    }

    await publishRoomEvent(roomId, {
      type: "room.participant_left",
      userId
    });

    await logRoomsState();
  }, RECONNECTION_GRACE_PERIOD);

  reconnectionTimers.set(timerKey, timer);

  await logRoomsState();
}
