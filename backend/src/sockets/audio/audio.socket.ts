import type { WebSocket, WebSocketServer, RawData } from "ws";

import { rooms } from "../../rooms/room.store.js";

interface AudioMembership {
  roomId: string;
  userId: string;
}

const audioMembership = new Map<WebSocket, AudioMembership>();

function sendEvent(socket: WebSocket, event: object) {
  if (socket.readyState !== socket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(event));
}

function joinAudioRoom(
  socket: WebSocket,
  roomId: string,
  userId: string
) {
  const room = rooms.get(roomId);
  const participant = room?.participants.get(userId);

  if (!participant) {
    sendEvent(socket, {
      type: "error",
      code: "NOT_IN_ROOM",
      message: "Join the room through Room Socket first"
    });

    return;
  }

  if (audioMembership.has(socket)) {
    sendEvent(socket, {
      type: "error",
      code: "ALREADY_IN_AUDIO_ROOM",
      message: "Audio socket already joined a room"
    });

    return;
  }

  audioMembership.set(socket, { roomId, userId });

  sendEvent(socket, {
    type: "audio.room.joined",
    roomId,
    userId
  });

  console.log(`Audio user ${userId} joined room ${roomId}`);
}

function broadcastEvent(sender: WebSocket, event: object) {
  const membership = audioMembership.get(sender);

  if (!membership) {
    return;
  }

  for (const [socket, recipient] of audioMembership) {
    if (
      socket === sender ||
      recipient.roomId !== membership.roomId ||
      socket.readyState !== socket.OPEN
    ) {
      continue;
    }

    sendEvent(socket, event);
  }
}

function broadcastAudio(sender: WebSocket, data: RawData) {
  const membership = audioMembership.get(sender);

  if (!membership) {
    sendEvent(sender, {
      type: "error",
      code: "NOT_IN_AUDIO_ROOM",
      message: "Join an audio room before sending audio"
    });

    return;
  }

  for (const [socket, recipient] of audioMembership) {
    if (
      socket === sender ||
      recipient.roomId !== membership.roomId ||
      socket.readyState !== socket.OPEN
    ) {
      continue;
    }

    socket.send(data, { binary: true });
  }
}

export function registerAudioSocket(wss: WebSocketServer) {
  wss.on("connection", (ws) => {
    console.log("Audio Socket: New connection");

    sendEvent(ws, {
      type: "audio.connection.ready",
      message: "Audio socket connected successfully"
    });

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        broadcastAudio(ws, data);
        return;
      }

      try {
        const event = JSON.parse(data.toString());

        if (event.type === "audio.join") {
          joinAudioRoom(ws, event.roomId, event.userId);
          return;
        }

        if (
          event.type === "audio.recording.started" ||
          event.type === "audio.recording.ended"
        ) {
          const membership = audioMembership.get(ws);

          if (!membership) {
            sendEvent(ws, {
              type: "error",
              code: "NOT_IN_AUDIO_ROOM",
              message: "Join an audio room first"
            });

            return;
          }

          broadcastEvent(ws, {
            type: event.type,
            userId: membership.userId,
            ...(event.type === "audio.recording.started" &&
            typeof event.mimeType === "string"
              ? { mimeType: event.mimeType }
              : {})
          });

          return;
        }

        sendEvent(ws, {
          type: "error",
          code: "UNKNOWN_EVENT",
          message: "Unknown audio event"
        });
      } catch {
        sendEvent(ws, {
          type: "error",
          code: "INVALID_MESSAGE",
          message: "Invalid audio socket message"
        });
      }
    });

    ws.on("close", () => {
      audioMembership.delete(ws);
      console.log("Audio Socket: Connection closed");
    });

    ws.on("error", (error) => {
      console.error("Audio Socket error:", error);
    });
  });
}
