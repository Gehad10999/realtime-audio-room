import {
  redisPublisher,
  redisSubscriber
} from "./redis.client.js";

const ROOM_EVENTS_CHANNEL = "rooms:events";

export interface RoomEventMessage {
  roomId: string;
  event: Record<string, unknown>;
  excludedUserId?: string;
}

type RoomEventHandler = (
  message: RoomEventMessage
) => void;

function isRoomEventMessage(
  value: unknown
): value is RoomEventMessage {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const message = value as Record<string, unknown>;

  return (
    typeof message.roomId === "string" &&
    typeof message.event === "object" &&
    message.event !== null &&
    !Array.isArray(message.event) &&
    (
      message.excludedUserId === undefined ||
      typeof message.excludedUserId === "string"
    )
  );
}

export async function publishRoomEvent(
  roomId: string,
  event: Record<string, unknown>,
  excludedUserId?: string
): Promise<void> {
  const message: RoomEventMessage = {
    roomId,
    event,
    ...(excludedUserId ? { excludedUserId } : {})
  };

  await redisPublisher.publish(
    ROOM_EVENTS_CHANNEL,
    JSON.stringify(message)
  );
}

export async function subscribeRoomEvents(
  handler: RoomEventHandler
): Promise<void> {
  redisSubscriber.on("message", (channel, rawMessage) => {
    if (channel !== ROOM_EVENTS_CHANNEL) {
      return;
    }

    try {
      const parsed: unknown = JSON.parse(rawMessage);

      if (!isRoomEventMessage(parsed)) {
        console.error("Redis Pub/Sub: Invalid room event");
        return;
      }

      handler(parsed);
    } catch (error) {
      console.error("Redis Pub/Sub: Failed to process event:", error);
    }
  });

  await redisSubscriber.subscribe(ROOM_EVENTS_CHANNEL);

  console.log(
    `Redis Subscriber: Subscribed to ${ROOM_EVENTS_CHANNEL}`
  );
}
