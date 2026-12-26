const params = new URLSearchParams(window.location.search);

const backendTarget = params.get("backend") ?? "8000";
const requestedHost = params.get("host");

const isAws = backendTarget === "aws";
const isDirectTask = Boolean(requestedHost);

const requestedPort = Number(backendTarget);

const backendPort =
  Number.isInteger(requestedPort) &&
  requestedPort >= 1 &&
  requestedPort <= 65535
    ? requestedPort
    : 8000;

const backendHost = isDirectTask
  ? requestedHost
  : isAws
    ? "realtime-audio-room-test-alb-144434455.us-east-1.elb.amazonaws.com"
    : window.location.hostname || "localhost";

const websocketProtocol =
  window.location.protocol === "https:" ? "wss" : "ws";

export const BACKEND_BASE_URL =
  isAws
    ? `${websocketProtocol}://${backendHost}`
    : `${websocketProtocol}://${backendHost}:${isDirectTask ? 8000 : backendPort}`;

export const ROOM_SOCKET_URL = `${BACKEND_BASE_URL}/ws/room`;
export const AUDIO_SOCKET_URL = `${BACKEND_BASE_URL}/ws/audio`;

export const BACKEND_PORT = isDirectTask ? 8000 : backendPort;
