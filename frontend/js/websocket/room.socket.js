const ROOM_SOCKET_URL = "ws://localhost:8000/ws/room";

let roomSocket = null;

export function connectRoomSocket(onMessage, onStatusChange) {
  if (
    roomSocket &&
    (roomSocket.readyState === WebSocket.OPEN ||
      roomSocket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  onStatusChange("connecting");

  roomSocket = new WebSocket(ROOM_SOCKET_URL);

  roomSocket.addEventListener("open", () => {
    onStatusChange("connected");
  });

  roomSocket.addEventListener("message", (event) => {
    onMessage(event.data);
  });

  roomSocket.addEventListener("close", () => {
    onStatusChange("disconnected");
    roomSocket = null;
  });

  roomSocket.addEventListener("error", (error) => {
    console.error("Room Socket error:", error);
    onStatusChange("error");
  });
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
  if (roomSocket) {
    roomSocket.close();
  }
}
