
const params = new URLSearchParams(window.location.search);

const DEFAULT_BACKEND_PORT = 8000;

const requestedPort = Number(
  params.get("backend") ?? DEFAULT_BACKEND_PORT
);

const backendPort =
  Number.isInteger(requestedPort) &&
  requestedPort >= 1 &&
  requestedPort <= 65535
    ? requestedPort
    : DEFAULT_BACKEND_PORT;

const backendHost = window.location.hostname || "localhost";

const websocketProtocol =
  window.location.protocol === "https:" ? "wss" : "ws";

export const BACKEND_BASE_URL =
  `${websocketProtocol}://${backendHost}:${backendPort}`;

export const ROOM_SOCKET_URL =
  `${BACKEND_BASE_URL}/ws/room`;

export const AUDIO_SOCKET_URL =
  `${BACKEND_BASE_URL}/ws/audio`;

export const BACKEND_PORT = backendPort;
