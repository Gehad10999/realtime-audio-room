import {
  connectRoomSocket,
  sendRoomEvent,
  sendRoomMessage,
  disconnectRoomSocket,
  setRoomSession,
  clearRoomSession
} from "./websocket/room.socket.js";

import {
  connectAudioSocket,
  sendAudioTestChunk,
  sendAudioChunk,
  sendAudioEvent,
  disconnectAudioSocket,
  audioSocketIsConnected
} from "./websocket/audio.socket.js";
import {
  BACKEND_PORT,
  BACKEND_BASE_URL
} from "./config/backend.config.js";

let mediaRecorder = null;
let microphoneStream = null;

// Each incoming recording has its own independent state.
const receivedRecordings = new Map();

const audioPlaybackQueue = [];

let isPlayingReceivedAudio = false;
let activeRecordingId = null;

let shouldRestoreAudio = false;

const roomStatus = document.getElementById("room-status");
const audioStatus = document.getElementById("audio-status");
const backendTarget = document.getElementById("backend-target");

backendTarget.textContent = `${BACKEND_BASE_URL} (Port ${BACKEND_PORT})`;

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

function saveRoomSession(roomId) {
  if (!roomId || !currentUserId) return;

  currentRoomId = roomId;

  setRoomSession({
    roomId,
    userId: currentUserId,
    username: getUsername()
  });
}

function restoreAudioConnection() {
  if (!shouldRestoreAudio || !currentRoomId || !currentUserId) {
    return;
  }

  addLog("Restoring Audio Socket connection");

  connectAudioSocket(
    currentRoomId,
    currentUserId,
    handleAudioMessage,
    (status) => updateStatus(audioStatus, status)
  );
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
      saveRoomSession(event.roomId);

      currentRoom.textContent = currentRoomId;
      roomIdInput.value = currentRoomId;

      addLog(`Room created: ${currentRoomId}`);
      break;

    case "room.joined":
      saveRoomSession(event.roomId);

      currentRoom.textContent = currentRoomId;
      roomIdInput.value = currentRoomId;

      participants = event.participants ?? [];
      renderParticipants();

      addLog("Successfully joined room");

      // Restore Audio Socket only after Room membership is confirmed.
      restoreAudioConnection();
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

      shouldRestoreAudio = false;

      disconnectAudioSocket();
      clearRoomSession();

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
    (status) => {
      updateStatus(roomStatus, status);

      if (status === "disconnected") {
        // Keep shouldRestoreAudio so it can be restored after room.joined.
        disconnectAudioSocket();
      }
    }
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

    case "audio.recording.accepted":
      addLog(
        `Recording accepted: ${event.recordingId}`
      );
      break;

    case "audio.recording.started": {
      const recordingId = event.recordingId;

      if (!recordingId) {
        addLog("Recording started without recordingId");
        break;
      }

      receivedRecordings.set(recordingId, {
        userId: event.userId,
        mimeType: event.mimeType || "audio/webm",
        chunks: []
      });

      addLog(`${event.userId} started recording`);

      console.log("Recording started:", {
        recordingId,
        userId: event.userId,
        mimeType: event.mimeType
      });

      break;
    }

    case "audio.chunk": {
      const recording = receivedRecordings.get(
        event.recordingId
      );

      if (!recording) {
        console.warn(
          "Received chunk for unknown recording:",
          event.recordingId
        );

        break;
      }

      if (typeof event.data !== "string") {
        addLog("Received an invalid audio chunk");
        break;
      }

      // Decode Base64 into binary audio data.
      const binaryString = atob(event.data);

      const bytes = new Uint8Array(binaryString.length);

      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      recording.chunks.push(bytes);

      console.log("Audio chunk received:", {
        recordingId: event.recordingId,
        userId: recording.userId,
        size: bytes.byteLength
      });

      break;
    }

    case "audio.recording.ended": {
      const recording = receivedRecordings.get(
        event.recordingId
      );

      if (!recording) {
        addLog(
          `Recording state not found: ${event.recordingId}`
        );

        break;
      }

      receivedRecordings.delete(event.recordingId);

      const totalSize = recording.chunks.reduce(
        (total, chunk) => total + chunk.byteLength,
        0
      );

      if (!recording.chunks.length) {
        addLog(
          `${recording.userId} finished recording, but no chunks were received`
        );

        break;
      }

      const audioBlob = new Blob(recording.chunks, {
        type: recording.mimeType
      });

      console.log("Received audio:", {
        recordingId: event.recordingId,
        userId: recording.userId,
        chunks: recording.chunks.length,
        size: totalSize,
        mimeType: recording.mimeType
      });

      const audioUrl = URL.createObjectURL(audioBlob);

      audioPlaybackQueue.push({
        userId: recording.userId,
        recordingId: event.recordingId,
        audioUrl,
        size: audioBlob.size
      });

      addLog(
        `${recording.userId} finished recording (${audioBlob.size} bytes)`
      );

      playNextReceivedAudio();

      break;
    }

    case "error":
      addLog(
        `Audio error: ${event.code} - ${event.message}`
      );
      break;

    default:
      addLog(`Unhandled audio event: ${event.type}`);
  }
}

function playNextReceivedAudio() {
  if (isPlayingReceivedAudio) {
    return;
  }

  const nextAudio = audioPlaybackQueue.shift();

  if (!nextAudio) {
    return;
  }

  isPlayingReceivedAudio = true;

  audioPlayer.onended = () => {
    URL.revokeObjectURL(nextAudio.audioUrl);

    isPlayingReceivedAudio = false;

    playNextReceivedAudio();
  };

  audioPlayer.onerror = () => {
    addLog(
      `Audio playback failed for ${nextAudio.userId}`
    );

    URL.revokeObjectURL(nextAudio.audioUrl);

    isPlayingReceivedAudio = false;

    playNextReceivedAudio();
  };

  audioPlayer.src = nextAudio.audioUrl;

  audioPlayer.load();

  audioPlayer.play().then(() => {
    addLog(
      `Playing audio from ${nextAudio.userId}`
    );
  }).catch((error) => {
    console.warn("Automatic playback was blocked:", error);

    addLog(
      "Automatic playback was blocked. Press Play to listen."
    );

    // Keep the URL alive so the user can press Play manually.
    isPlayingReceivedAudio = false;
  });
}

document.getElementById("audio-connect").addEventListener("click", () => {
  if (!currentRoomId || !currentUserId) {
    addLog("Join a room before connecting the Audio Socket");
    return;
  }

  shouldRestoreAudio = true;

  connectAudioSocket(
    currentRoomId,
    currentUserId,
    handleAudioMessage,
    (status) => updateStatus(audioStatus, status)
  );
});

document.getElementById("audio-disconnect").addEventListener("click", () => {
  shouldRestoreAudio = false;

  disconnectAudioSocket();

  updateStatus(audioStatus, "disconnected");

  addLog("Audio Socket disconnected manually");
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

startRecordingButton.addEventListener(
  "click",
  async () => {
    if (
      mediaRecorder &&
      mediaRecorder.state !== "inactive"
    ) {
      addLog("Recording is already active");
      return;
    }

    if (!audioPlayer) {
      addLog("Received audio player was not found");
      return;
    }

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        addLog(
          "Microphone access is not supported in this browser"
        );

        return;
      }

      if (
        !window.MediaRecorder ||
        !MediaRecorder.isTypeSupported("audio/webm")
      ) {
        addLog(
          "This browser does not support audio/webm recording"
        );

        return;
      }

      if (!audioSocketIsConnected()) {
        addLog(
          "Connect the Audio Socket before recording"
        );

        return;
      }

      microphoneStream =
        await navigator.mediaDevices.getUserMedia({
          audio: true
        });

      const recorder = new MediaRecorder(
        microphoneStream,
        {
          mimeType: "audio/webm"
        }
      );

      mediaRecorder = recorder;

      const recordingId = crypto.randomUUID();

      activeRecordingId = recordingId;

      recorder.addEventListener(
        "dataavailable",
        (event) => {
          if (event.data.size === 0) {
            return;
          }

          const sent = sendAudioChunk(event.data);

          if (sent) {
            console.log("Audio chunk sent:", {
              recordingId,
              size: event.data.size,
              type: event.data.type
            });
          } else {
            addLog("Failed to send an audio chunk");
          }
        }
      );

      const started = sendAudioEvent({
        type: "audio.recording.started",
        recordingId,
        mimeType: recorder.mimeType || "audio/webm"
      });

      if (!started) {
        addLog("Failed to start audio recording");

        microphoneStream
          .getTracks()
          .forEach((track) => track.stop());

        microphoneStream = null;
        mediaRecorder = null;
        activeRecordingId = null;

        return;
      }

      recorder.addEventListener("stop", () => {
        sendAudioEvent({
          type: "audio.recording.ended",
          recordingId
        });

        microphoneStream
          ?.getTracks()
          .forEach((track) => track.stop());

        microphoneStream = null;
        mediaRecorder = null;
        activeRecordingId = null;

        startRecordingButton.disabled = false;
        stopRecordingButton.disabled = true;

        addLog("Recording stopped");
      });

      recorder.start(250);

      startRecordingButton.disabled = true;
      stopRecordingButton.disabled = false;

      addLog(
        `Recording started: ${recordingId}`
      );

    } catch (error) {
      console.error("Recording error:", error);

      addLog(`Recording error: ${error.message}`);

      microphoneStream
        ?.getTracks()
        .forEach((track) => track.stop());

      microphoneStream = null;
      mediaRecorder = null;
      activeRecordingId = null;

      startRecordingButton.disabled = false;
      stopRecordingButton.disabled = true;
    }
  }
);

stopRecordingButton.addEventListener("click", () => {
  if (!mediaRecorder || mediaRecorder.state === "inactive") {
    return;
  }

  mediaRecorder.stop();

  startRecordingButton.disabled = false;
  stopRecordingButton.disabled = true;

  addLog("Recording stopped");
});
