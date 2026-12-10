const AUDIO_SOCKET_URL = "ws://localhost:8000/ws/audio";

let audioSocket = null;

export function connectAudioSocket(
  roomId,
  userId,
  onMessage,
  onStatusChange
) {
  console.log("Connecting to Audio Socket:", AUDIO_SOCKET_URL);

  if (
    audioSocket &&
    (audioSocket.readyState === WebSocket.OPEN ||
      audioSocket.readyState === WebSocket.CONNECTING)
  ) {
    console.log("Audio Socket is already connected or connecting");
    return;
  }

  onStatusChange("connecting");

  audioSocket = new WebSocket(AUDIO_SOCKET_URL);
  audioSocket.binaryType = "arraybuffer";

  audioSocket.addEventListener("open", () => {
    console.log("Audio Socket connected");

    onStatusChange("connected");

    joinAudioRoom(roomId, userId);
  });

  audioSocket.addEventListener("message", (event) => {
    console.log("Audio Socket message:", event.data);

    onMessage(event.data);
  });

  audioSocket.addEventListener("close", (event) => {
    console.log("Audio Socket closed:", {
      code: event.code,
      reason: event.reason,
      wasClean: event.wasClean
    });

    onStatusChange("disconnected");
    audioSocket = null;
  });

  audioSocket.addEventListener("error", (error) => {
    console.error("Audio Socket error:", error);
    onStatusChange("error");
  });
}

function joinAudioRoom(roomId, userId) {
  if (!audioSocket || audioSocket.readyState !== WebSocket.OPEN) {
    return false;
  }

  audioSocket.send(
    JSON.stringify({
      type: "audio.join",
      roomId,
      userId
    })
  );

  return true;
}

export function sendAudioEvent(event) {
  if (!audioSocket || audioSocket.readyState !== WebSocket.OPEN) {
    console.error("Audio Socket is not connected");
    return false;
  }

  audioSocket.send(JSON.stringify(event));

  return true;
}

export function sendAudioChunk(chunk) {
  if (!audioSocket || audioSocket.readyState !== WebSocket.OPEN) {
    console.error("Audio Socket is not connected");
    return false;
  }

  audioSocket.send(chunk);

  return true;
}

export function sendAudioTestChunk() {
  if (!audioSocket || audioSocket.readyState !== WebSocket.OPEN) {
    console.error("Audio Socket is not connected");
    return false;
  }

  const audioChunk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);

  audioSocket.send(audioChunk);

  return true;
}

export function disconnectAudioSocket() {
  if (audioSocket) {
    audioSocket.close();
    audioSocket = null;
  }
}
