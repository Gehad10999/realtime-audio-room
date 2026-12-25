import type {
  WebSocket,
  WebSocketServer,
  RawData
} from "ws";

import { getParticipant } from "../../rooms/room.repository.js";

import {
  audioMembership,
  removeAudioMembership,
  type AudioMembership
} from "../../audio/audio.store.js";

import {
  publishAudioMessage,
  subscribeAudioMessages,
  type AudioPubSubMessage
} from "../../audio/audio.pubsub.js";

function sendEvent(
  socket: WebSocket,
  event: object
): void {
  if (socket.readyState !== socket.OPEN) {
    return;
  }

  socket.send(JSON.stringify(event));
}

function rawDataToBuffer(data: RawData): Buffer {
  if (Buffer.isBuffer(data)) {
    return data;
  }

  if (Array.isArray(data)) {
    return Buffer.concat(data);
  }

  return Buffer.from(data);
}

async function isParticipantConnected(
  membership: AudioMembership
): Promise<boolean> {
  const participant = await getParticipant(
    membership.roomId,
    membership.userId
  );

  return participant?.status === "connected";
}

async function joinAudioRoom(
  socket: WebSocket,
  roomId: string,
  userId: string
): Promise<void> {
  const participant = await getParticipant(roomId, userId);

  if (!participant || participant.status !== "connected") {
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

  audioMembership.set(socket, {
    roomId,
    userId
  });

  sendEvent(socket, {
    type: "audio.room.joined",
    roomId,
    userId
  });

  console.log(`Audio user ${userId} joined room ${roomId}`);
}

async function deliverToLocalParticipants(
  message: AudioPubSubMessage
): Promise<void> {
  const recipients = [...audioMembership.entries()];

  for (const [socket, membership] of recipients) {
    if (
      membership.roomId !== message.roomId ||
      membership.userId === message.userId ||
      socket.readyState !== socket.OPEN
    ) {
      continue;
    }

    const participant = await getParticipant(
      membership.roomId,
      membership.userId
    );

    if (participant?.status !== "connected") {
      audioMembership.delete(socket);
      continue;
    }

    if (message.kind === "event") {
      sendEvent(socket, {
        type: message.eventType,
        userId: message.userId,
        recordingId: message.recordingId,
        ...(message.mimeType
          ? { mimeType: message.mimeType }
          : {})
      });

      continue;
    }

    if (message.kind === "chunk" && message.data) {
      sendEvent(socket, {
        type: "audio.chunk",
        userId: message.userId,
        recordingId: message.recordingId,
        data: message.data
      });
    }
  }
}

async function handleAudioPubSubMessage(
  message: AudioPubSubMessage
): Promise<void> {
  await deliverToLocalParticipants(message);
}

export async function initializeAudioSocket(): Promise<void> {
  await subscribeAudioMessages(handleAudioPubSubMessage);
}

async function publishAndDeliver(
  message: Omit<AudioPubSubMessage, "instanceId">
): Promise<void> {
  // Deliver to users connected to this instance.
  await deliverToLocalParticipants({
    ...message,
    instanceId: ""
  });

  // Deliver to users connected to other instances.
  await publishAudioMessage(message);
}

async function validateSender(
  socket: WebSocket
): Promise<AudioMembership | null> {
  const membership = audioMembership.get(socket);

  if (!membership) {
    sendEvent(socket, {
      type: "error",
      code: "NOT_IN_AUDIO_ROOM",
      message: "Join an audio room first"
    });

    return null;
  }

  const connected = await isParticipantConnected(membership);

  if (!connected) {
    removeAudioMembership(
      membership.roomId,
      membership.userId
    );

    sendEvent(socket, {
      type: "error",
      code: "NOT_IN_ROOM",
      message: "Your room connection is no longer active"
    });

    return null;
  }

  return membership;
}

async function handleRecordingStarted(
  socket: WebSocket,
  event: Record<string, unknown>
): Promise<void> {
  const membership = await validateSender(socket);

  if (!membership) {
    return;
  }

  const recordingId =
    typeof event.recordingId === "string"
      ? event.recordingId.trim()
      : "";

  const mimeType =
    typeof event.mimeType === "string"
      ? event.mimeType
      : "audio/webm";

  if (!recordingId) {
    sendEvent(socket, {
      type: "error",
      code: "INVALID_RECORDING_ID",
      message: "recordingId is required"
    });

    return;
  }

  if (membership.activeRecordingId) {
    sendEvent(socket, {
      type: "error",
      code: "RECORDING_ALREADY_ACTIVE",
      message: "A recording is already active"
    });

    return;
  }

  membership.activeRecordingId = recordingId;

  await publishAndDeliver({
    kind: "event",
    roomId: membership.roomId,
    userId: membership.userId,
    recordingId,
    eventType: "audio.recording.started",
    mimeType
  });

  sendEvent(socket, {
    type: "audio.recording.accepted",
    recordingId
  });

  console.log(
    `Audio recording started: ${recordingId} by ${membership.userId}`
  );
}

async function handleRecordingEnded(
  socket: WebSocket,
  event: Record<string, unknown>
): Promise<void> {
  const membership = await validateSender(socket);

  if (!membership) {
    return;
  }

  const recordingId =
    typeof event.recordingId === "string"
      ? event.recordingId.trim()
      : "";

  if (
    !recordingId ||
    membership.activeRecordingId !== recordingId
  ) {
    sendEvent(socket, {
      type: "error",
      code: "INVALID_RECORDING",
      message: "No matching active recording"
    });

    return;
  }

  await publishAndDeliver({
    kind: "event",
    roomId: membership.roomId,
    userId: membership.userId,
    recordingId,
    eventType: "audio.recording.ended"
  });

  delete membership.activeRecordingId;

  console.log(
    `Audio recording ended: ${recordingId} by ${membership.userId}`
  );
}

async function broadcastAudio(
  socket: WebSocket,
  rawData: RawData
): Promise<void> {
  const membership = await validateSender(socket);

  if (!membership) {
    return;
  }

  const recordingId = membership.activeRecordingId;

  if (!recordingId) {
    sendEvent(socket, {
      type: "error",
      code: "NO_ACTIVE_RECORDING",
      message: "Start recording before sending audio chunks"
    });

    return;
  }

  const buffer = rawDataToBuffer(rawData);

  if (buffer.length === 0) {
    return;
  }

  await publishAndDeliver({
    kind: "chunk",
    roomId: membership.roomId,
    userId: membership.userId,
    recordingId,
    data: buffer.toString("base64")
  });
}

async function processMessage(
  socket: WebSocket,
  data: RawData,
  isBinary: boolean
): Promise<void> {
  if (isBinary) {
    await broadcastAudio(socket, data);
    return;
  }

  const parsed: unknown = JSON.parse(data.toString());

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    sendEvent(socket, {
      type: "error",
      code: "INVALID_MESSAGE",
      message: "Invalid audio socket message"
    });

    return;
  }

  const event = parsed as Record<string, unknown>;

  if (event.type === "audio.join") {
    const roomId =
      typeof event.roomId === "string"
        ? event.roomId.trim()
        : "";

    const userId =
      typeof event.userId === "string"
        ? event.userId.trim()
        : "";

    if (!roomId || !userId) {
      sendEvent(socket, {
        type: "error",
        code: "INVALID_JOIN_DATA",
        message: "roomId and userId are required"
      });

      return;
    }

    await joinAudioRoom(socket, roomId, userId);
    return;
  }

  if (event.type === "audio.recording.started") {
    await handleRecordingStarted(socket, event);
    return;
  }

  if (event.type === "audio.recording.ended") {
    await handleRecordingEnded(socket, event);
    return;
  }

  sendEvent(socket, {
    type: "error",
    code: "UNKNOWN_EVENT",
    message: "Unknown audio event"
  });
}

export function registerAudioSocket(
  wss: WebSocketServer
): void {
  wss.on("connection", (ws) => {
    console.log("Audio Socket: New connection");

    sendEvent(ws, {
      type: "audio.connection.ready",
      message: "Audio socket connected successfully"
    });

    // Process messages sequentially to preserve chunk ordering.
    let messageQueue = Promise.resolve();

    ws.on("message", (data, isBinary) => {
      messageQueue = messageQueue
        .then(() => processMessage(ws, data, isBinary))
        .catch((error) => {
          console.error("Audio Socket message failed:", error);

          sendEvent(ws, {
            type: "error",
            code: "INTERNAL_ERROR",
            message: "Failed to process audio event"
          });
        });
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