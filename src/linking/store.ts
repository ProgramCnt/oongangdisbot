import fs from 'node:fs/promises';
import path from 'node:path';

type Links = Record<string, Record<string, string>>;

export class LinkStore {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly filePath = path.resolve('data/chzzk-links.json')) {}

  private async read(): Promise<Links> {
    try {
      const data: unknown = JSON.parse(await fs.readFile(this.filePath, 'utf8'));
      if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Invalid link data');
      return data as Links;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw error;
    }
  }

  async get(guildId: string, userId: string): Promise<string | undefined> {
    await this.queue;
    const value = (await this.read())[guildId]?.[userId];
    return typeof value === 'string' ? value : undefined;
  }

  // Older links may have several Discord accounts for one CHZZK account.
  // Never guess which Discord member a viewer intended to use.
  async discordUsers(guildId: string, channelId: string): Promise<string[]> {
    await this.queue;
    const members = (await this.read())[guildId] ?? {};
    return Object.keys(members).filter((id) => members[id] === channelId);
  }

  async set(guildId: string, userId: string, channelId: string): Promise<void> {
    const write = this.queue.then(async () => {
      const links = await this.read();
      links[guildId] ??= {};
      links[guildId][userId] = channelId;
      await fs.mkdir(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.tmp`;
      await fs.writeFile(temporary, JSON.stringify(links, null, 2), { encoding: 'utf8', mode: 0o600 });
      await fs.rename(temporary, this.filePath);
    });
    this.queue = write.catch(() => {});
    await write;
  }
}

export const linkStore = new LinkStore();
