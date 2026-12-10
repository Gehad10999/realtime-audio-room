import type { WebSocketServer, WebSocket } from "ws";
import {
  createRoom,
  joinRoom,
  leaveRoom,
  sendRoomMessage,
  handleUnexpectedDisconnect
} from "../../rooms/room.service.js";

function sendError(
  socket: WebSocket,
  code: string,
  message: string
) {
  if (socket.readyState !== 1) {
    return;
  }

  socket.send(
    JSON.stringify({
      type: "error",
      code,
      message
    })
  );
}

function getString(
  value: unknown
): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

export function registerRoomSocket(wss: WebSocketServer) {
  wss.on("connection", (ws) => {
    console.log("Room Socket: New connection");

    ws.send(
      JSON.stringify({
        type: "room.connection.ready",
        message: "Room socket connected successfully"
      })
    );

    ws.on("message", (data, isBinary) => {
      if (isBinary) {
        sendError(
          ws,
          "UNEXPECTED_BINARY_MESSAGE",
          "Room socket only accepts JSON messages"
        );
        return;
      }

      let message: Record<string, unknown>;

      try {
        const parsed: unknown = JSON.parse(data.toString());

        if (
          typeof parsed !== "object" ||
          parsed === null ||
          Array.isArray(parsed)
        ) {
          throw new Error("Invalid message format");
        }

        message = parsed as Record<string, unknown>;
      } catch {
        sendError(ws, "INVALID_JSON", "Invalid JSON message");
        return;
      }

      const type = getString(message.type);

      if (!type) {
        sendError(ws, "MISSING_EVENT_TYPE", "Event type is required");
        return;
      }

      console.log("Room Socket received:", JSON.stringify(message));

      switch (type) {
        case "create_room": {
          const userId = getString(message.userId);
          const username = getString(message.username);

          if (!userId || !username) {
            sendError(
              ws,
              "INVALID_USER_DATA",
              "userId and username are required"
            );
            return;
          }

          createRoom(ws, userId, username);
          break;
        }

        case "join_room": {
          const roomId = getString(message.roomId);
          const userId = getString(message.userId);
          const username = getString(message.username);

          if (!roomId || !userId || !username) {
            sendError(
              ws,
              "INVALID_JOIN_DATA",
              "roomId, userId and username are required"
            );
            return;
          }

          joinRoom(ws, roomId, userId, username);
          break;
        }

        case "leave_room": {
          leaveRoom(ws);

          ws.send(
            JSON.stringify({
              type: "room.left"
            })
          );
          break;
        }

        case "room.message": {
          const text = getString(message.message);

          if (!text) {
            sendError(
              ws,
              "INVALID_MESSAGE",
              "Message text is required"
            );
            return;
          }

          sendRoomMessage(ws, text);
          break;
        }

        default: {
          sendError(
            ws,
            "UNKNOWN_EVENT",
            `Unknown event type: ${type}`
          );
        }
      }
    });

    ws.on("close", () => {
      console.log("Room Socket: Connection closed");

      handleUnexpectedDisconnect(ws);
    });

    ws.on("error", (error) => {
      console.error("Room Socket error:", error);
    });
  });
}