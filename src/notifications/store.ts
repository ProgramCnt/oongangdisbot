import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type PersistedState = {
  delivered: string[];
  youtubeInitialized: boolean;
};

const MAX_DELIVERED_IDS = 2_000;

export class NotificationStore {
  private state: PersistedState = { delivered: [], youtubeInitialized: false };
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly filePath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../data/notification-state.json',
  )) {}

  async load(): Promise<void> {
    try {
      const content = await fs.readFile(this.filePath, 'utf8');
      const parsed = JSON.parse(content) as Partial<PersistedState>;
      this.state = {
        delivered: Array.isArray(parsed.delivered)
          ? parsed.delivered.filter((id): id is string => typeof id === 'string').slice(-MAX_DELIVERED_IDS)
          : [],
        youtubeInitialized: parsed.youtubeInitialized === true,
      };
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }

  has(id: string): boolean {
    return this.state.delivered.includes(id);
  }

  async markDelivered(id: string): Promise<void> {
    await this.save([id]);
  }

  get isYouTubeInitialized(): boolean {
    return this.state.youtubeInitialized;
  }

  async initializeYouTube(ids: string[]): Promise<void> {
    await this.save(ids, true);
  }

  private save(ids: string[], initialize = false): Promise<void> {
    const write = this.queue.then(async () => {
      const next: PersistedState = {
        delivered: [...new Set([...this.state.delivered, ...ids])].slice(-MAX_DELIVERED_IDS),
        youtubeInitialized: this.state.youtubeInitialized || initialize,
      };
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporaryPath = `${this.filePath}.tmp`;
      await fs.writeFile(temporaryPath, JSON.stringify(next, null, 2), 'utf8');
      await fs.rename(temporaryPath, this.filePath);
      this.state = next;
    });
    this.queue = write.catch(() => {});
    return write;
  }
}
