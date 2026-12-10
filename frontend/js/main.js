
import {
  connectRoomSocket,
  sendRoomEvent,
  sendRoomMessage,
  disconnectRoomSocket
} from "./websocket/room.socket.js";

import {
  connectAudioSocket,
  sendAudioTestChunk,
  sendAudioChunk,
  sendAudioEvent,
  disconnectAudioSocket
} from "./websocket/audio.socket.js";

let mediaRecorder = null;
let microphoneStream = null;

let receivedAudioChunks = [];
let receivedAudioType = "audio/webm";
let receivedAudioUrl = null;
let isReceivingAudio = false;

const roomStatus = document.getElementById("room-status");
const audioStatus = document.getElementById("audio-status");

const usernameInput = document.getElementById("username");
const roomIdInput = document.getElementById("room-id");
const currentRoom = document.getElementById("current-room");

const participantsList = document.getElementById("participants");
const chatMessages = document.getElementById("chat-messages");
const logs = document.getElementById("logs");

const roomMessageInput = document.getElementById("room-message");

const audioPlayer = document.getElementById("received-audio");

let currentRoomId = null;
let currentUserId = null;

// Frontend participants state.
let participants = [];

function addLog(message) {
  const entry = document.createElement("p");
  entry.textContent = `${new Date().toLocaleTimeString()} - ${message}`;
  logs.prepend(entry);
}

function updateStatus(element, status) {
  element.textContent = status;
  addLog(`${element.id.replace("-status", "")} socket: ${status}`);
}

function getUsername() {
  return usernameInput.value.trim();
}

function renderParticipants() {
  participantsList.replaceChildren();

  if (!participants.length) {
    const item = document.createElement("li");
    item.textContent = "No participants";
    participantsList.appendChild(item);
    return;
  }

  participants.forEach((participant) => {
    const item = document.createElement("li");

    const status = participant.status ?? "connected";

    item.textContent =
      `${participant.username} (${participant.userId}) - ${status}`;

    participantsList.appendChild(item);
  });
}

function upsertParticipant(participant) {
  const existingIndex = participants.findIndex(
    (item) => item.userId === participant.userId
  );

  if (existingIndex !== -1) {
    participants[existingIndex] = {
      ...participants[existingIndex],
      ...participant
    };
  } else {
    participants.push({
      ...participant,
      status: participant.status ?? "connected"
    });
  }

  renderParticipants();
}

function updateParticipantStatus(userId, status) {
  participants = participants.map((participant) =>
    participant.userId === userId
      ? { ...participant, status }
      : participant
  );

  renderParticipants();
}

function removeParticipant(userId) {
  participants = participants.filter(
    (participant) => participant.userId !== userId
  );

  renderParticipants();
}

function addChatMessage(username, message) {
  const item = document.createElement("p");
  item.textContent = `${username}: ${message}`;
  chatMessages.appendChild(item);
}

function handleRoomMessage(rawMessage) {
  let event;

  try {
    event = JSON.parse(rawMessage);
  } catch {
    addLog(`Invalid server message: ${rawMessage}`);
    return;
  }

  addLog(`Room received: ${rawMessage}`);

  switch (event.type) {
    case "room.connection.ready":
      addLog("Room connection is ready");
      break;

    case "room.created":
      currentRoomId = event.roomId;
      currentRoom.textContent = currentRoomId;
      roomIdInput.value = currentRoomId;
      addLog(`Room created: ${currentRoomId}`);
      break;

    case "room.joined":
      currentRoomId = event.roomId;
      currentRoom.textContent = currentRoomId;

      participants = event.participants;
      renderParticipants();

      addLog("Successfully joined room");
      break;

    case "room.participant_joined": {
      const participant = event.participant;

      upsertParticipant({
        ...participant,
        status: "connected"
      });

      addLog(`${participant.username} joined the room`);
      break;
    }

    case "room.participant_disconnected":
      updateParticipantStatus(event.userId, "disconnected");
      addLog(`${event.username} disconnected`);
      break;

    case "room.participant_reconnected":
      updateParticipantStatus(event.userId, "connected");
      addLog(`${event.username} reconnected`);
      break;

    case "room.participant_left":
      removeParticipant(event.userId);
      addLog(`${event.userId} left the room`);
      break;

    case "room.message":
      addChatMessage(event.userId, event.message);
      break;

    case "room.left":
      currentRoomId = null;
      currentRoom.textContent = "None";
      participants = [];
      renderParticipants();
      addLog("You left the room");
      break;

    case "error":
      addLog(`Server error: ${event.code} - ${event.message}`);
      break;

    default:
      addLog(`Unhandled event: ${event.type}`);
  }
}

// Room Socket

document.getElementById("room-connect").addEventListener("click", () => {
  const username = getUsername();

  if (!username) {
    addLog("Enter a username first");
    return;
  }

  if (!currentUserId) {
    currentUserId = crypto.randomUUID();
  }

  connectRoomSocket(
    handleRoomMessage,
    (status) => updateStatus(roomStatus, status)
  );
});

document.getElementById("room-disconnect").addEventListener("click", () => {
  disconnectRoomSocket();
});

document.getElementById("create-room").addEventListener("click", () => {
  const username = getUsername();

  if (!username || !currentUserId) {
    addLog("Connect the Room Socket first and enter a username");
    return;
  }

  const sent = sendRoomEvent({
    type: "create_room",
    userId: currentUserId,
    username
  });

  if (sent) {
    addLog("Create Room request sent");
  }
});

document.getElementById("join-room").addEventListener("click", () => {
  const username = getUsername();
  const roomId = roomIdInput.value.trim();

  if (!username || !currentUserId || !roomId) {
    addLog("Username, connection and Room ID are required");
    return;
  }

  const sent = sendRoomEvent({
    type: "join_room",
    roomId,
    userId: currentUserId,
    username
  });

  if (sent) {
    addLog("Join Room request sent");
  }
});

document.getElementById("leave-room").addEventListener("click", () => {
  const sent = sendRoomEvent({
    type: "leave_room"
  });

  if (sent) {
    addLog("Leave Room request sent");
  }
});

document.getElementById("room-send").addEventListener("click", () => {
  const message = roomMessageInput.value.trim();

  if (!message) return;

  const sent = sendRoomMessage(message);

  if (sent) {
    roomMessageInput.value = "";
  }
});

roomMessageInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    document.getElementById("room-send").click();
  }
});

// Audio Socket

function handleAudioMessage(message) {
  if (typeof message !== "string") {
    if (message instanceof ArrayBuffer && isReceivingAudio) {
      receivedAudioChunks.push(message);

      console.log("Audio chunk received:", message.byteLength, "bytes");
      addLog(`Audio chunk received: ${message.byteLength} bytes`);
    }

    return;
  }

  let event;

  try {
    event = JSON.parse(message);
  } catch {
    addLog(`Invalid audio event: ${message}`);
    return;
  }

  switch (event.type) {
    case "audio.connection.ready":
      addLog("Audio connection is ready");
      break;

    case "audio.room.joined":
      addLog(`Joined audio room: ${event.roomId}`);
      break;

    case "audio.recording.started":
      receivedAudioChunks = [];
      receivedAudioType = event.mimeType || "audio/webm";
      isReceivingAudio = true;

      console.log("Recording started:", {
        userId: event.userId,
        mimeType: receivedAudioType
      });

      addLog(`${event.userId} started recording`);
      break;

    case "audio.recording.ended": {
      isReceivingAudio = false;

      addLog(`${event.userId} finished recording`);

      // Check received chunks before creating the audio Blob.
      console.log("Received chunks count:", receivedAudioChunks.length);

      const totalSize = receivedAudioChunks.reduce(
        (total, chunk) => total + chunk.byteLength,
        0
      );

      console.log("Total received audio size:", totalSize);
      console.log("Received audio MIME type:", receivedAudioType);

      if (!receivedAudioChunks.length) {
        addLog("No audio chunks received");
        break;
      }

      const audioBlob = new Blob(receivedAudioChunks, {
        type: receivedAudioType
      });

      console.log("Audio Blob:", {
        size: audioBlob.size,
        type: audioBlob.type
      });

      if (receivedAudioUrl) {
        URL.revokeObjectURL(receivedAudioUrl);
      }

      receivedAudioUrl = URL.createObjectURL(audioBlob);

      // Listen for audio loading and playback errors.
      audioPlayer.onloadedmetadata = () => {
        console.log("Audio duration:", audioPlayer.duration);

        addLog(
          `Audio metadata loaded. Duration: ${audioPlayer.duration} seconds`
        );
      };

      audioPlayer.onerror = () => {
        console.error("Audio playback error:", audioPlayer.error);

        addLog(
          `Audio playback error: ${audioPlayer.error?.message || "Unknown error"}`
        );
      };

      audioPlayer.oncanplay = () => {
        console.log("Audio is ready to play");
      };

      audioPlayer.src = receivedAudioUrl;
      audioPlayer.load();

      audioPlayer.play().catch((error) => {
        console.warn("Automatic playback was blocked:", error);
        addLog("Press Play to listen to the received audio");
      });

      addLog(`Received audio ready: ${audioBlob.size} bytes`);

      receivedAudioChunks = [];
      break;
    }

    case "error":
      addLog(`Audio error: ${event.code} - ${event.message}`);
      break;

    default:
      addLog(`Unhandled audio event: ${event.type}`);
  }
}

document.getElementById("audio-connect").addEventListener("click", () => {
  if (!currentRoomId || !currentUserId) {
    addLog("Join a room before connecting the Audio Socket");
    return;
  }

  connectAudioSocket(
    currentRoomId,
    currentUserId,
    handleAudioMessage,
    (status) => updateStatus(audioStatus, status)
  );
});

document.getElementById("audio-disconnect").addEventListener("click", () => {
  disconnectAudioSocket();
});

document.getElementById("audio-send").addEventListener("click", () => {
  const sent = sendAudioTestChunk();

  if (sent) {
    addLog("Audio sent: 8-byte binary chunk");
  }
});

// Audio Recording

const startRecordingButton = document.getElementById(
  "audio-start-recording"
);

const stopRecordingButton = document.getElementById(
  "audio-stop-recording"
);

startRecordingButton.addEventListener("click", async () => {
  if (mediaRecorder && mediaRecorder.state !== "inactive") {
    addLog("Recording is already active");
    return;
  }

  if (!audioPlayer) {
    addLog("Received audio player was not found");
    return;
  }

  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      addLog("Microphone access is not supported in this browser");
      return;
    }

    microphoneStream = await navigator.mediaDevices.getUserMedia({
      audio: true
    });

    mediaRecorder = new MediaRecorder(microphoneStream);

    mediaRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size === 0) return;

      const sent = sendAudioChunk(event.data);

      if (sent) {
        console.log("Audio chunk sent:", {
          size: event.data.size,
          type: event.data.type
        });
      } else {
        addLog("Failed to send an audio chunk");
      }
    });

    const started = sendAudioEvent({
      type: "audio.recording.started",
      mimeType: mediaRecorder.mimeType || "audio/webm"
    });

    if (!started) {
      addLog("Connect the Audio Socket before recording");

      microphoneStream.getTracks().forEach((track) => {
        track.stop();
      });

      microphoneStream = null;
      mediaRecorder = null;
      return;
    }

    mediaRecorder.addEventListener("stop", () => {
      sendAudioEvent({
        type: "audio.recording.ended"
      });

      microphoneStream?.getTracks().forEach((track) => {
        track.stop();
      });

      microphoneStream = null;
      mediaRecorder = null;
    });

    mediaRecorder.start(250);

    startRecordingButton.disabled = true;
    stopRecordingButton.disabled = false;

    addLog("Recording started");
  } catch (error) {
    console.error("Recording error:", error);

    addLog(`Recording error: ${error.message}`);

    microphoneStream?.getTracks().forEach((track) => {
      track.stop();
    });

    microphoneStream = null;
    mediaRecorder = null;

    startRecordingButton.disabled = false;
    stopRecordingButton.disabled = true;
  }
});

stopRecordingButton.addEventListener("click", () => {
  if (!mediaRecorder || mediaRecorder.state === "inactive") {
    return;
  }

  mediaRecorder.stop();

  startRecordingButton.disabled = false;
  stopRecordingButton.disabled = true;

  addLog("Recording stopped");
});
