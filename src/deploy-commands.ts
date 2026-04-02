import 'dotenv/config';
import { REST, Routes, SlashCommandBuilder } from 'discord.js';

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

const commands = [
  new SlashCommandBuilder()
    .setName('ping')
    .setDescription('봇 응답 상태를 확인합니다.')
    .toJSON(),
];

const rest = new REST({ version: '10' }).setToken(token);

async function deployCommands(): Promise<void> {
  try {
    console.log('슬래시 커맨드 등록 시작');

    await rest.put(
      Routes.applicationGuildCommands(clientId, guildId),
      { body: commands }
    );

    console.log('슬래시 커맨드 등록 완료');
  } catch (error) {
    console.error('슬래시 커맨드 등록 중 오류가 발생했습니다.');
    console.error(error);
  }
}

void deployCommands();