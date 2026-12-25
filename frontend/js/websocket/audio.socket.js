import { AUDIO_SOCKET_URL } from "../config/backend.config.js";

const INITIAL_RECONNECT_DELAY = 1000;
const MAX_RECONNECT_DELAY = 10000;

let audioSocket = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let shouldReconnect = false;

let currentRoomId = null;
let currentUserId = null;

let onMessageCallback = null;
let onStatusChangeCallback = null;

function getReconnectDelay() {
  const delay = Math.min(
    INITIAL_RECONNECT_DELAY * 2 ** reconnectAttempts,
    MAX_RECONNECT_DELAY
  );

  return delay + Math.random() * 500;
}

function scheduleReconnect() {
  if (!shouldReconnect || reconnectTimer) {
    return;
  }

  const delay = getReconnectDelay();
  reconnectAttempts++;

  console.log(
    `Audio Socket reconnecting in ${Math.round(delay)}ms`
  );

  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;

    if (shouldReconnect) {
      openAudioSocket();
    }
  }, delay);
}

function joinAudioRoom(socket) {
  if (socket.readyState !== WebSocket.OPEN) {
    return false;
  }

  socket.send(
    JSON.stringify({
      type: "audio.join",
      roomId: currentRoomId,
      userId: currentUserId
    })
  );

  return true;
}

function openAudioSocket() {
  if (
    audioSocket &&
    (
      audioSocket.readyState === WebSocket.OPEN ||
      audioSocket.readyState === WebSocket.CONNECTING
    )
  ) {
    return;
  }

  onStatusChangeCallback?.("connecting");

  const socket = new WebSocket(AUDIO_SOCKET_URL);

  socket.binaryType = "arraybuffer";

  audioSocket = socket;

  socket.addEventListener("open", () => {
    if (audioSocket !== socket) return;

    reconnectAttempts = 0;

    onStatusChangeCallback?.("connected");

    joinAudioRoom(socket);
  });

  socket.addEventListener("message", (event) => {
    if (audioSocket !== socket) return;

    onMessageCallback?.(event.data);
  });

  socket.addEventListener("close", (event) => {
    if (audioSocket !== socket) return;

    console.log("Audio Socket closed:", {
      code: event.code,
      reason: event.reason,
      wasClean: event.wasClean
    });

    audioSocket = null;

    onStatusChangeCallback?.("disconnected");

    scheduleReconnect();
  });

  socket.addEventListener("error", (error) => {
    console.error("Audio Socket error:", error);

    if (audioSocket === socket) {
      onStatusChangeCallback?.("error");
    }
  });
}

export function connectAudioSocket(
  roomId,
  userId,
  onMessage,
  onStatusChange
) {
  currentRoomId = roomId;
  currentUserId = userId;

  onMessageCallback = onMessage;
  onStatusChangeCallback = onStatusChange;

  shouldReconnect = true;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  console.log(
    "Connecting to Audio Socket:",
    AUDIO_SOCKET_URL
  );

  openAudioSocket();
}

export function sendAudioEvent(event) {
  if (
    !audioSocket ||
    audioSocket.readyState !== WebSocket.OPEN
  ) {
    console.error("Audio Socket is not connected");
    return false;
  }

  audioSocket.send(JSON.stringify(event));

  return true;
}

export function sendAudioChunk(chunk) {
  if (
    !audioSocket ||
    audioSocket.readyState !== WebSocket.OPEN
  ) {
    console.error("Audio Socket is not connected");
    return false;
  }

  audioSocket.send(chunk);

  return true;
}

export function sendAudioTestChunk() {
  if (
    !audioSocket ||
    audioSocket.readyState !== WebSocket.OPEN
  ) {
    console.error("Audio Socket is not connected");
    return false;
  }

  const audioChunk = new Uint8Array([
    1, 2, 3, 4, 5, 6, 7, 8
  ]);

  audioSocket.send(audioChunk);

  return true;
}

export function disconnectAudioSocket() {
  shouldReconnect = false;
  reconnectAttempts = 0;

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (audioSocket) {
    const socket = audioSocket;

    audioSocket = null;

    socket.close();
  }
}

export function audioSocketIsConnected() {
  return (
    audioSocket !== null &&
    audioSocket.readyState === WebSocket.OPEN
  );
}