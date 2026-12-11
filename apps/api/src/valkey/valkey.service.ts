import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import Redis from 'ioredis';

@Injectable()
export class ValkeyService implements OnModuleDestroy {
  private readonly logger = new Logger(ValkeyService.name);
  private client: Redis | null = null;

  private getClient(): Redis {
    if (this.client) {
      return this.client;
    }
    const host = process.env.VALKEY_HOST ?? '127.0.0.1';
    const rawPort = process.env.VALKEY_PORT ?? '6379';
    const port = Number(rawPort);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error('Invalid VALKEY_PORT configuration.');
    }
    const password = process.env.VALKEY_PASSWORD;
    if (!password || password.trim().length === 0) {
      throw new Error('Missing VALKEY_PASSWORD configuration.');
    }

    this.client = new Redis({
      host,
      port,
      password,
      lazyConnect: true,
      maxRetriesPerRequest: 2,
      connectTimeout: 2000,
      commandTimeout: 2000,
      enableOfflineQueue: false,
    });

    this.client.on('error', (err: Error) => {
      this.logger.warn(`Valkey connection warning: ${err.message}`);
    });
    return this.client;
  }

  private async ensureConnected(): Promise<Redis> {
    const client = this.getClient();
    if (client.status === 'ready') {
      return client;
    }
    if (client.status === 'wait') {
      await client.connect();
    }
    return client;
  }

  async ping(): Promise<boolean> {
    try {
      const client = await this.ensureConnected();
      const res = await client.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async get(key: string): Promise<string | null> {
    const client = await this.ensureConnected();
    return client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const client = await this.ensureConnected();
    if (ttlSeconds !== undefined && ttlSeconds > 0) {
      await client.set(key, value, 'EX', Math.ceil(ttlSeconds));
    } else {
      await client.set(key, value);
    }
  }

  async del(key: string): Promise<void> {
    const client = await this.ensureConnected();
    await client.del(key);
  }

  async setIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    const client = await this.ensureConnected();
    return (await client.set(key, value, 'EX', ttlSeconds, 'NX')) === 'OK';
  }

  async getAndDelete(key: string): Promise<string | null> {
    const client = await this.ensureConnected();
    return client.getdel(key);
  }

  async increment(key: string, ttlSeconds?: number): Promise<number> {
    const client = await this.ensureConnected();
    const ttl = ttlSeconds !== undefined && ttlSeconds > 0 ? Math.ceil(ttlSeconds) : 0;
    const lua = `
      local next = redis.call('INCR', KEYS[1])
      local ttl = tonumber(ARGV[1])
      if ttl and ttl > 0 and (next == 1 or redis.call('TTL', KEYS[1]) == -1) then
        redis.call('EXPIRE', KEYS[1], ttl)
      end
      return next
    `;
    const next = await client.eval(lua, 1, key, String(ttl));
    return Number(next);
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    try {
      if (this.client.status !== 'end') {
        await this.client.quit();
      }
    } catch {
      this.client.disconnect();
    }
  }
}
