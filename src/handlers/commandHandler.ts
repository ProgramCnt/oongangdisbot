import fs from 'node:fs';
import path from 'node:path';
import { Client, Collection } from 'discord.js';
import { pathToFileURL } from 'node:url';

export default async function loadCommands(client: Client) {
  const commands = new Collection<string, any>();

  const commandsPath = path.join(__dirname, '../commands');
  const commandFiles = fs
    .readdirSync(commandsPath)
    .filter((file) => file.endsWith('.ts') || file.endsWith('.js'));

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