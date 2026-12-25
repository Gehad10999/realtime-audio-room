
import { redis } from "../redis/redis.client.js";
import type { Room, StoredParticipant } from "./room.types.js";

function roomKey(roomId: string): string {
  return `room:${roomId}`;
}

function participantsKey(roomId: string): string {
  return `room:${roomId}:participants`;
}

const JOIN_PARTICIPANT_SCRIPT = `
  local roomExists = redis.call("EXISTS", KEYS[1])

  if roomExists == 0 then
    return -1
  end

  local existing = redis.call("HGET", KEYS[2], ARGV[1])

  if existing then
    local participant = cjson.decode(existing)

    if participant.status == "connected" then
      return 0
    end

    participant.status = "connected"
    participant.disconnectedAt = nil

    redis.call(
      "HSET",
      KEYS[2],
      ARGV[1],
      cjson.encode(participant)
    )

    return 2
  end

  redis.call("HSET", KEYS[2], ARGV[1], ARGV[2])

  return 1
`;

const REMOVE_PARTICIPANT_SCRIPT = `
  redis.call("HDEL", KEYS[2], ARGV[1])

  local remaining = redis.call("HLEN", KEYS[2])

  if remaining == 0 then
    redis.call("DEL", KEYS[1])
    redis.call("DEL", KEYS[2])
    redis.call("SREM", KEYS[3], ARGV[2])
  end

  return remaining
`;

const REMOVE_DISCONNECTED_SCRIPT = `
  local existing = redis.call("HGET", KEYS[2], ARGV[1])

  if not existing then
    return 0
  end

  local participant = cjson.decode(existing)

  if participant.status ~= "disconnected" then
    return 0
  end

  redis.call("HDEL", KEYS[2], ARGV[1])

  local remaining = redis.call("HLEN", KEYS[2])

  if remaining == 0 then
    redis.call("DEL", KEYS[1])
    redis.call("DEL", KEYS[2])
    redis.call("SREM", KEYS[3], ARGV[2])
  end

  return 1
`;

export async function createRoom(
  roomId: string,
  participant: StoredParticipant
): Promise<void> {
  const room = roomKey(roomId);
  const participants = participantsKey(roomId);

  await redis
    .multi()
    .hset(room, "id", roomId, "createdAt", new Date().toISOString())
    .hset(participants, participant.userId, JSON.stringify(participant))
    .sadd("rooms:active", roomId)
    .exec();
}

export async function getRoom(
  roomId: string
): Promise<Room | null> {
  const roomData = await redis.hgetall(roomKey(roomId));

  if (!roomData.id || !roomData.createdAt) {
    return null;
  }

  const storedParticipants = await redis.hgetall(
    participantsKey(roomId)
  );

  const participants = new Map<string, StoredParticipant>();

  for (const [userId, value] of Object.entries(storedParticipants)) {
    participants.set(userId, JSON.parse(value) as StoredParticipant);
  }

  return {
    id: roomData.id,
    createdAt: roomData.createdAt,
    participants
  };
}

export async function getParticipant(
  roomId: string,
  userId: string
): Promise<StoredParticipant | null> {
  const value = await redis.hget(
    participantsKey(roomId),
    userId
  );

  return value
    ? (JSON.parse(value) as StoredParticipant)
    : null;
}

export async function joinParticipant(
  roomId: string,
  participant: StoredParticipant
): Promise<"joined" | "reconnected" | "already_connected" | "room_not_found"> {
  const result = await redis.eval(
    JOIN_PARTICIPANT_SCRIPT,
    2,
    roomKey(roomId),
    participantsKey(roomId),
    participant.userId,
    JSON.stringify(participant)
  );

  switch (Number(result)) {
    case -1:
      return "room_not_found";
    case 0:
      return "already_connected";
    case 1:
      return "joined";
    case 2:
      return "reconnected";
    default:
      throw new Error("Unexpected Redis join result");
  }
}

export async function updateParticipant(
  roomId: string,
  participant: StoredParticipant
): Promise<void> {
  await redis.hset(
    participantsKey(roomId),
    participant.userId,
    JSON.stringify(participant)
  );
}

export async function removeParticipant(
  roomId: string,
  userId: string
): Promise<void> {
  await redis.eval(
    REMOVE_PARTICIPANT_SCRIPT,
    3,
    roomKey(roomId),
    participantsKey(roomId),
    "rooms:active",
    userId,
    roomId
  );
}


export async function removeDisconnectedParticipant(
  roomId: string,
  userId: string
): Promise<boolean> {
  const result = await redis.eval(
    REMOVE_DISCONNECTED_SCRIPT,
    3,
    roomKey(roomId),
    participantsKey(roomId),
    "rooms:active",
    userId,
    roomId
  );

  return Number(result) === 1;
}
