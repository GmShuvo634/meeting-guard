import Bull, { type Job, type Queue } from "bull";
import { logger } from "@/lib/logger";
import type { Mailer, MailMessage } from "./types";

let queue: Queue<MailMessage> | undefined;

export interface RedisQueueConfig {
  host: string;
  port: number;
  password?: string;
  tls?: boolean;
}

export function getEmailQueue(redis: RedisQueueConfig, transport: Mailer): Queue<MailMessage> {
  if (queue) return queue;

  const q = new Bull<MailMessage>("email-queue", {
    redis: {
      host: redis.host,
      port: redis.port,
      ...(redis.password ? { password: redis.password } : {}),
      ...(redis.tls ? { tls: {} } : {}),
    },
    defaultJobOptions: {
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
    },
  });

  q.process(async (job: Job<MailMessage>) => {
    return transport.send(job.data);
  });

  q.on("failed", (job: Job<MailMessage>, err: Error) => {
    logger.error({ jobId: job.id, err: err.message }, "mail.queue_failed");
  });

  q.on("completed", (job: Job<MailMessage>) => {
    logger.info({ jobId: job.id }, "mail.queue_completed");
  });

  queue = q;
  return q;
}

export class QueuedMailer implements Mailer {
  readonly name: string;

  constructor(
    private readonly q: Queue<MailMessage>,
    transportName: string,
  ) {
    this.name = `queue:${transportName}`;
  }

  async send(message: MailMessage): Promise<{ id?: string }> {
    const job = await this.q.add(message);
    try {
      const result = (await job.finished()) as { id?: string } | undefined;
      return { id: result?.id ?? String(job.id) };
    } finally {
      // Remove completed/failed payloads so one-time join links and OTP codes do not linger in Redis.
      await job.remove().catch(() => {});
    }
  }
}

export async function closeEmailQueue() {
  if (queue) {
    const current = queue;
    queue = undefined;
    await current.close();
  }
}
