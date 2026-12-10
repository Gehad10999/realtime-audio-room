import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";

import { rooms, socketMembership, reconnectionTimers } from "./room.store.js";
import type { Room, RoomParticipant } from "./room.types.js";

const RECONNECTION_GRACE_PERIOD = 30_000;

function getParticipantKey(roomId: string, userId: string): string {
  return `${roomId}:${userId}`;
} 

function sendEvent(socket: WebSocket, event: object) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(event));
}

function getParticipants(room: Room) {
  return Array.from(room.participants.values()).map((participant) => ({
    userId: participant.userId,
    username: participant.username,
    joinedAt: participant.joinedAt,
    status: participant.status
  }));
}

export function logRoomsState(): void {
  console.log("\n========== ROOMS STATE ==========");

  if (rooms.size === 0) {
    console.log("No active rooms");
    return;
  }

  for (const [roomId, room] of rooms) {
    console.log(`\nRoom ID: ${roomId}`);
    console.log(`Participants count: ${room.participants.size}`);

    for (const [userId, participant] of room.participants) {
      console.log({
        userId,
        username: participant.username,
        status: participant.status,
        socketConnected: participant.socket !== null
      });
    }
  }

  console.log("\n=================================\n");
}

function broadcastToRoom(
  room: Room,
  event: object,
  excludedSocket?: WebSocket
) {
  for (const participant of room.participants.values()) {
    if (
      !participant.socket ||
      participant.socket === excludedSocket
    ) {
      continue;
    }

    sendEvent(participant.socket, event);
  }
}

export function createRoom(
  socket: WebSocket,
  userId: string,
  username: string
) {
  if (socketMembership.has(socket)) {
    sendEvent(socket, {
      type: "error",
      code: "ALREADY_IN_ROOM",
      message: "Leave your current room before creating another one"
    });

    return;
  }
  const roomId = randomUUID();

  const room: Room = {
    id: roomId,
    participants: new Map(),
    createdAt: new Date().toISOString()
  };

  rooms.set(roomId, room);

  joinRoom(socket, roomId, userId, username);

  sendEvent(socket, {
    type: "room.created",
    roomId
  });
}


function reconnectParticipant(
  socket: WebSocket,
  room: Room,
  participant: RoomParticipant
): void {
  const timerKey = getParticipantKey(room.id, participant.userId);

  // Cancel the pending removal timer.
  const timer = reconnectionTimers.get(timerKey);

  if (timer) {
    clearTimeout(timer);
    reconnectionTimers.delete(timerKey);
  }

  // Attach the new socket to the existing participant.
  participant.socket = socket;
  participant.status = "connected";
  delete participant.disconnectedAt;

  // Associate the new socket with the existing membership.
  socketMembership.set(socket, {
    roomId: room.id,
    userId: participant.userId
  });

  // Send the current room state to the reconnected user.
  sendEvent(socket, {
    type: "room.joined",
    roomId: room.id,
    participants: getParticipants(room)
  });

  // Notify the other participants.
  broadcastToRoom(
    room,
    {
      type: "room.participant_reconnected",
      userId: participant.userId,
      username: participant.username
    },
    socket
  );
}

export function joinRoom(
  socket: WebSocket,
  roomId: string,
  userId: string,
  username: string
) {
  const room = rooms.get(roomId);

  if (!room) {
    sendEvent(socket, {
      type: "error",
      code: "ROOM_NOT_FOUND",
      message: "Room does not exist"
    });

    return;
  }

  if (socketMembership.has(socket)) {
    sendEvent(socket, {
      type: "error",
      code: "ALREADY_IN_ROOM",
      message: "Leave your current room before joining another one"
    });

    return;
  }

  const existingParticipant = room.participants.get(userId);

  if (existingParticipant) {
    if (existingParticipant.status === "disconnected") {
      reconnectParticipant(socket, room, existingParticipant);
      return;
    }

    sendEvent(socket, {
      type: "error",
      code: "USER_ALREADY_IN_ROOM",
      message: "User is already in this room"
    } );
    return;
  }

  const participant: RoomParticipant = {
    userId,
    username,
    socket,
    status: "connected",
    joinedAt: new Date().toISOString()
  };

  room.participants.set(userId, participant);

  socketMembership.set(socket, {
    roomId,
    userId
  });

  sendEvent(socket, {
    type: "room.joined",
    roomId,
    participants: getParticipants(room)
  });
  logRoomsState();

  broadcastToRoom(
    room,
    {
      type: "room.participant_joined",
      participant: {
        userId,
        username,
        joinedAt: participant.joinedAt
      }
    },
    socket
  );
}

export function leaveRoom(socket: WebSocket) {
  const membership = socketMembership.get(socket);

  if (!membership) {
    return;
  }

  const { roomId, userId } = membership;

  const room = rooms.get(roomId);

  socketMembership.delete(socket);

  if (!room) {
    return;
  }

  const participant = room.participants.get(userId);

  if (!participant || participant.socket !== socket) {
    return;
  }

  room.participants.delete(userId);
  logRoomsState();

  broadcastToRoom(room, {
    type: "room.participant_left",
    userId
  });

  if (room.participants.size === 0) {
    rooms.delete(roomId);
  }
}

export function sendRoomMessage(
  socket: WebSocket,
  message: string
) {
  const membership = socketMembership.get(socket);

  if (!membership) {
    sendEvent(socket, {
      type: "error",
      code: "NOT_IN_ROOM",
      message: "Join a room before sending messages"
    });

    return;
  }

  const room = rooms.get(membership.roomId);

  if (!room) {
    return;
  }

  broadcastToRoom(room, {
    type: "room.message",
    userId: membership.userId,
    message,
    sentAt: new Date().toISOString()
  });
}


export function handleUnexpectedDisconnect(socket: WebSocket): void {
  const membership = socketMembership.get(socket);

  if (!membership) {
    return;
  }

  const { roomId, userId } = membership;

  socketMembership.delete(socket);

  const room = rooms.get(roomId);

  if (!room) {
    return;
  }

  const participant = room.participants.get(userId);

  if (!participant || participant.socket !== socket) {
    return;
  }

  const timerKey = getParticipantKey(roomId, userId);

  // Clear any previous removal timer.
  const previousTimer = reconnectionTimers.get(timerKey);

  if (previousTimer) {
    clearTimeout(previousTimer);
    reconnectionTimers.delete(timerKey);
  }

  // Mark the participant as disconnected.
  participant.socket = null;
  participant.status = "disconnected";
  participant.disconnectedAt = new Date().toISOString();

  broadcastToRoom(room, {
    type: "room.participant_disconnected",
    userId,
    username: participant.username
  });

  // Start a new reconnection grace period.
  const timer = setTimeout(() => {
    // Ignore this callback if a newer timer replaced it.
    if (reconnectionTimers.get(timerKey) !== timer) {
      return;
    }

    reconnectionTimers.delete(timerKey);

    const currentRoom = rooms.get(roomId);

    if (!currentRoom) {
      return;
    }

    const currentParticipant = currentRoom.participants.get(userId);

    // Remove only participants who are still disconnected.
    if (
      !currentParticipant ||
      currentParticipant.status !== "disconnected" ||
      currentParticipant.socket !== null
    ) {
      return;
    }

    currentRoom.participants.delete(userId);

    broadcastToRoom(currentRoom, {
      type: "room.participant_left",
      userId
    });

    // Remove empty rooms.
    if (currentRoom.participants.size === 0) {
      rooms.delete(roomId);
    }
  }, RECONNECTION_GRACE_PERIOD);

  reconnectionTimers.set(timerKey, timer);
  logRoomsState();
}