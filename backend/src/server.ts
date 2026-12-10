import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { registerRoomSocket } from "./sockets/room/room.sockets.js";
import { registerAudioSocket } from "./sockets/audio/audio.socket.js";

const app = express();

app.use(helmet());
app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "success",
    message: "Server is healthy"
  });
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

server.listen(PORT, () => {
  console.log(`HTTP Server running on port ${PORT}`);
  console.log(`Room WebSocket: ws://localhost:${PORT}/ws/room`);
  console.log(`Audio WebSocket: ws://localhost:${PORT}/ws/audio`);
});
