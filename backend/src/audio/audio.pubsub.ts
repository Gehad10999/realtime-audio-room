import { randomUUID } from "node:crypto";

import {
  redisPublisher,
  redisSubscriber
} from "../redis/redis.client.js";

const AUDIO_CHANNEL = "rooms:audio";

const instanceId = randomUUID();

export interface AudioPubSubMessage {
  instanceId: string;
  kind: "event" | "chunk";
  roomId: string;
  userId: string;
  recordingId: string;

  eventType?: string;
  mimeType?: string;
  data?: string;
}

type AudioMessageHandler = (
  message: AudioPubSubMessage
) => Promise<void>;

function isAudioPubSubMessage(
  value: unknown
): value is AudioPubSubMessage {
  if (
    typeof value !== "object" ||
    value === null ||
    Array.isArray(value)
  ) {
    return false;
  }

  const message = value as Record<string, unknown>;

  return (
    typeof message.instanceId === "string" &&
    (message.kind === "event" || message.kind === "chunk") &&
    typeof message.roomId === "string" &&
    typeof message.userId === "string" &&
    typeof message.recordingId === "string" &&
    (
      message.eventType === undefined ||
      typeof message.eventType === "string"
    ) &&
    (
      message.mimeType === undefined ||
      typeof message.mimeType === "string"
    ) &&
    (
      message.data === undefined ||
      typeof message.data === "string"
    )
  );
}

export async function publishAudioMessage(
  message: Omit<AudioPubSubMessage, "instanceId">
): Promise<void> {
  const payload: AudioPubSubMessage = {
    ...message,
    instanceId
  };

  await redisPublisher.publish(
    AUDIO_CHANNEL,
    JSON.stringify(payload)
  );
}

export async function subscribeAudioMessages(
  handler: AudioMessageHandler
): Promise<void> {
  let messageQueue = Promise.resolve();

  redisSubscriber.on("message", (channel, rawMessage) => {
    if (channel !== AUDIO_CHANNEL) {
      return;
    }

    messageQueue = messageQueue
      .then(async () => {
        const parsed: unknown = JSON.parse(rawMessage);

        if (!isAudioPubSubMessage(parsed)) {
          console.error("Redis Audio Pub/Sub: Invalid message");
          return;
        }

        if (parsed.instanceId === instanceId) {
          return;
        }

        await handler(parsed);
      })
      .catch((error) => {
        console.error(
          "Redis Audio Pub/Sub: Failed to process message:",
          error
        );
      });
  });

  await redisSubscriber.subscribe(AUDIO_CHANNEL);

  console.log(
    `Redis Subscriber: Subscribed to ${AUDIO_CHANNEL}`
  );
}