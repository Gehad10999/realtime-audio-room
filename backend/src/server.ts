import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

import { registerRoomSocket } from "./sockets/room/room.sockets.js";
import {
  registerAudioSocket,
  initializeAudioSocket
} from "./sockets/audio/audio.socket.js";

import { redis, connectRedis } from "./redis/redis.client.js";
import { subscribeRoomEvents } from "./redis/redis.pubsub.js";
import { broadcastRoomEventLocally } from "./rooms/room.service.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", async (_req, res) => {
  try {
    const redisStatus = await redis.ping();

    res.status(200).json({
      status: "success",
      message: "Server is healthy",
      services: {
        redis: redisStatus === "PONG" ? "connected" : "unhealthy"
      }
    });
  } catch {
    res.status(503).json({
      status: "error",
      message: "Redis is unavailable",
      services: {
        redis: "disconnected"
      }
    });
  }
});

const server = createServer(app);

const roomWss = new WebSocketServer({
  noServer: true
});

const audioWss = new WebSocketServer({
  noServer: true
});

registerRoomSocket(roomWss);
registerAudioSocket(audioWss);

server.on("upgrade", (request, socket, head) => {
  const pathname = new URL(
    request.url ?? "/",
    `http://${request.headers.host ?? "localhost"}`
  ).pathname;

  if (pathname === "/ws/room") {
    roomWss.handleUpgrade(request, socket, head, (ws) => {
      roomWss.emit("connection", ws, request);
    });

    return;
  }

  if (pathname === "/ws/audio") {
    audioWss.handleUpgrade(request, socket, head, (ws) => {
      audioWss.emit("connection", ws, request);
    });

    return;
  }

  socket.destroy();
});

const PORT = Number(process.env.PORT ?? 8000);

async function startServer(): Promise<void> {
  try {
    // Establish all Redis connections first.
    await connectRedis();

    // Initialize Redis Pub/Sub subscriptions.
    await subscribeRoomEvents(broadcastRoomEventLocally);
    await initializeAudioSocket();

    // Start accepting HTTP and WebSocket connections.
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`HTTP Server running on port ${PORT}`);
      console.log(`Room WebSocket: ws://localhost:${PORT}/ws/room`);
      console.log(`Audio WebSocket: ws://localhost:${PORT}/ws/audio`);
    });
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

startServer();
