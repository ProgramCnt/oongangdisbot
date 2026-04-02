import 'dotenv/config';
import { Client, GatewayIntentBits } from 'discord.js';

import loadCommands from './handlers/commandHandler.js';
import loadEvents from './handlers/eventHandler.js';

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

async function start(): Promise<void> {
  await loadCommands(client);
  await loadEvents(client);
  await client.login(process.env.DISCORD_TOKEN);
}

start().catch((error) => {
  console.error('[BOT START ERROR]');
  console.error(error);
});