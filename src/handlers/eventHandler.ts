import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Client } from 'discord.js';

export default async function loadEvents(client: Client): Promise<void> {

  const eventsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../events');

  const eventFiles = fs
    .readdirSync(eventsPath)
    .filter((file) => /^interactionCreate\.(ts|js)$/.test(file));

  for (const file of eventFiles) {

    const filePath = path.join(eventsPath, file);

    const fileUrl = pathToFileURL(filePath).href;

    const eventModule = await import(fileUrl);

    const event = eventModule.default;

    if (!event?.name || !event?.execute) {
      console.warn(`[EVENT WARNING] ${file} 에 name 또는 execute 가 없습니다.`);
      continue;
    }

    if (event.once) {
      client.once(event.name, (...args) => event.execute(...args));
    } else {
      client.on(event.name, (...args) => event.execute(...args));
    }

    console.log(`[EVENT LOAD] ${event.name}`);
  }

  console.log(`[EVENT HANDLER] 총 ${eventFiles.length}개 이벤트 로드 완료`);
}
