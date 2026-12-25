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
): void {
  if (socket.readyState !== socket.OPEN) {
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

function getString(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }

  const trimmed = value.trim();

  return trimmed.length > 0 ? trimmed : null;
}

export function registerRoomSocket(wss: WebSocketServer): void {
  wss.on("connection", (ws) => {
    console.log("Room Socket: New connection");

    ws.send(
      JSON.stringify({
        type: "room.connection.ready",
        message: "Room socket connected successfully"
      })
    );

    ws.on("message", async (data, isBinary) => {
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

      try {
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

            await createRoom(ws, userId, username);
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

            await joinRoom(ws, roomId, userId, username);
            break;
          }

          case "leave_room": {
            await leaveRoom(ws);

            if (ws.readyState === ws.OPEN) {
              ws.send(
                JSON.stringify({
                  type: "room.left"
                })
              );
            }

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

            await sendRoomMessage(ws, text);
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
      } catch (error) {
        console.error(`Room Socket ${type} failed:`, error);

        sendError(
          ws,
          "INTERNAL_ERROR",
          "Failed to process room event"
        );
      }
    });

    ws.on("close", (code, reason) => {
      console.log("Room Socket: Connection closed");
      console.log("Close code:", code);
      console.log("Close reason:", reason.toString());

      void handleUnexpectedDisconnect(ws).catch((error) => {
        console.error("Failed to handle room disconnect:", error);
      });
    });

    ws.on("error", (error) => {
      console.error("Room Socket error:", error);
    });
  });
}