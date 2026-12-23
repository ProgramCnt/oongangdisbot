import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REST, Routes } from 'discord.js';

const token = process.env.DISCORD_TOKEN;
const clientId = process.env.CLIENT_ID;
const guildId = process.env.GUILD_ID;

if (!token) {
  throw new Error('DISCORD_TOKEN 이 .env 에 설정되지 않았습니다.');
}

if (!clientId) {
  throw new Error('CLIENT_ID 가 .env 에 설정되지 않았습니다.');
}

if (!guildId) {
  throw new Error('GUILD_ID 가 .env 에 설정되지 않았습니다.');
}

const deploymentConfig = { token, clientId, guildId };

async function deployCommands(): Promise<void> {
  const commands: object[] = [];

  const commandsPath = path.join(path.dirname(fileURLToPath(import.meta.url)), './commands');
  const commandFiles = fs
    .readdirSync(commandsPath)
    .filter((file) => /^chzzk(?:Link|Panel)\.(ts|js)$/.test(file));

  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const fileUrl = pathToFileURL(filePath).href;

    const commandModule = await import(fileUrl);
    const command = commandModule.default;

    if (!command?.data) {
      console.warn(`${file} 에 data 가 없습니다.`);
      continue;
    }

    commands.push(command.data.toJSON());
  }

  const rest = new REST({ version: '10' }).setToken(deploymentConfig.token);

  await rest.put(
    Routes.applicationGuildCommands(deploymentConfig.clientId, deploymentConfig.guildId),
    { body: commands }
  );

  console.log(`슬래시 커맨드 ${commands.length}개 등록 완료`);
}

deployCommands().catch((error) => {
  console.error('슬래시 커맨드 등록 중 오류가 발생했습니다.');
  console.error(error);
});
