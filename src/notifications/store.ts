import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

type PersistedState = {
  delivered: string[];
  youtubeInitialized: boolean;
};

const EMPTY_STATE: PersistedState = { delivered: [], youtubeInitialized: false };
const MAX_DELIVERED_IDS = 2_000;

export class NotificationStore {
  private state: PersistedState = { ...EMPTY_STATE };
  private readonly filePath = path.join(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../data/notification-state.json',
  );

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
    if (!this.has(id)) this.state.delivered.push(id);
    this.state.delivered = this.state.delivered.slice(-MAX_DELIVERED_IDS);
    await this.save();
  }

  get isYouTubeInitialized(): boolean {
    return this.state.youtubeInitialized;
  }

  async initializeYouTube(ids: string[]): Promise<void> {
    this.state.youtubeInitialized = true;
    for (const id of ids) {
      if (!this.has(id)) this.state.delivered.push(id);
    }
    this.state.delivered = this.state.delivered.slice(-MAX_DELIVERED_IDS);
    await this.save();
  }

  private async save(): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    const temporaryPath = `${this.filePath}.tmp`;
    await fs.writeFile(temporaryPath, JSON.stringify(this.state, null, 2), 'utf8');
    await fs.rename(temporaryPath, this.filePath);
  }
}
