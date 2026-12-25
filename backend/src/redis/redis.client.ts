import { Redis } from "ioredis";

const redisUrl =
  process.env.REDIS_URL ?? "redis://localhost:6379";

// Used for regular Redis commands.
export const redis = new Redis(redisUrl, {
  lazyConnect: true,

  retryStrategy(times: number): number {
    return Math.min(times * 500, 5000);
  }
});

// Dedicated connection for publishing messages.
export const redisPublisher = redis.duplicate();

// Dedicated connection for subscribing to messages.
export const redisSubscriber = redis.duplicate();

redis.on("connect", () => {
  console.log("Redis: Connecting...");
});

redis.on("ready", () => {
  console.log("Redis: Connection ready");
});

redis.on("error", (error: Error) => {
  console.error("Redis error:", error.message);
});

redis.on("close", () => {
  console.log("Redis: Connection closed");
});

export async function connectRedis(): Promise<void> {
  // Establish all Redis connections before starting the server.
  await Promise.all([
    redis.connect(),
    redisPublisher.connect(),
    redisSubscriber.connect()
  ]);

  await redis.ping();

  console.log("Redis: Successfully connected");
  console.log("Redis Publisher: Connected");
  console.log("Redis Subscriber: Connected");
}
