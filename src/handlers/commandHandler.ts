import fs from 'node:fs';
import path from 'node:path';
import { Client, Collection } from 'discord.js';
import { fileURLToPath, pathToFileURL } from 'node:url';

export default async function loadCommands(client: Client) {
  const commands = new Collection<string, any>();

  const commandsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '../commands');
  const commandFiles = fs
    .readdirSync(commandsPath)
    .filter((file) => /^chzzk(?:Link|Panel)\.(ts|js)$/.test(file));

  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const fileUrl = pathToFileURL(filePath).href;
    const commandModule = await import(fileUrl);
    const command = commandModule.default;

    if (!command?.data || !command?.execute) {
      console.warn(`${file} 에 data 또는 execute 가 없습니다.`);
      continue;
    }

    commands.set(command.data.name, command);
  }

  (client as any).commands = commands;

  console.log(`명령어 ${commands.size}개 로드 완료`);
}
