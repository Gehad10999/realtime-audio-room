
import { ROOM_SOCKET_URL } from "../config/backend.config.js";
const INITIAL_RECONNECT_DELAY = 1000;
const MAX_RECONNECT_DELAY = 10000;

let roomSocket = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let shouldReconnect = false;

let onMessageCallback = null;
let onStatusChangeCallback = null;

// The session is kept so we can rejoin after an unexpected disconnect.
let roomSession = null;

function getReconnectDelay() {
  const delay = Math.min(
    INITIAL_RECONNECT_DELAY * 2 ** reconnectAttempts,
    MAX_RECONNECT_DELAY
  );

  // Add a small random delay to avoid synchronized reconnect attempts.
  return delay + Math.random() * 500;
}

function scheduleReconnect() {
  if (!shouldReconnect || reconnectTimer || !roomSession) {
    return;
  }

  const delay = getReconnectDelay();
  reconnectAttempts++;

  console.log(`Room Socket reconnecting in ${Math.round(delay)}ms`);

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;

    if (shouldReconnect) {
      openRoomSocket();
    }
  }, delay);
}

function openRoomSocket() {
  if (
    roomSocket &&
    (roomSocket.readyState === WebSocket.OPEN ||
      roomSocket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  onStatusChangeCallback?.("connecting");

  const socket = new WebSocket(ROOM_SOCKET_URL);
  roomSocket = socket;

  socket.addEventListener("open", () => {
    if (roomSocket !== socket) return;

    reconnectAttempts = 0;
    onStatusChangeCallback?.("connected");

    // Restore room membership after reconnecting.
    if (roomSession) {
      socket.send(
        JSON.stringify({
          type: "join_room",
          roomId: roomSession.roomId,
          userId: roomSession.userId,
          username: roomSession.username
        })
      );

      console.log("Room rejoin request sent");
    }
  });

  socket.addEventListener("message", (event) => {
    if (roomSocket !== socket) return;

    onMessageCallback?.(event.data);
  });

  socket.addEventListener("close", () => {
    if (roomSocket !== socket) return;

    roomSocket = null;
    onStatusChangeCallback?.("disconnected");

    scheduleReconnect();
  });

  socket.addEventListener("error", (error) => {
    console.error("Room Socket error:", error);

    if (roomSocket === socket) {
      onStatusChangeCallback?.("error");
    }
  });
}

export function connectRoomSocket(onMessage, onStatusChange) {
  onMessageCallback = onMessage;
  onStatusChangeCallback = onStatusChange;

  shouldReconnect = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  openRoomSocket();
}

export function setRoomSession(session) {
  roomSession = session;
}

export function clearRoomSession() {
  roomSession = null;
  reconnectAttempts = 0;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

export function sendRoomEvent(event) {
  if (!roomSocket || roomSocket.readyState !== WebSocket.OPEN) {
    console.error("Room Socket is not connected");
    return false;
  }

  roomSocket.send(JSON.stringify(event));
  return true;
}

export function sendRoomMessage(message) {
  return sendRoomEvent({
    type: "room.message",
    message
  });
}

export function disconnectRoomSocket() {
  // This is an intentional disconnect, so automatic retries stop.
  shouldReconnect = false;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (roomSocket) {
    const socket = roomSocket;
    roomSocket = null;
    socket.close();
  }
}
