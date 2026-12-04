import 'dotenv/config';
import { Client, Events, GatewayIntentBits } from 'discord.js';

import loadCommands from './handlers/commandHandler.js';
import loadEvents from './handlers/eventHandler.js';
import { NotificationService } from './notifications/service.js';
import { startAccountLinkServer } from './linking/server.js';

const client = new Client({
  intents: [GatewayIntentBits.Guilds],
});

async function start(): Promise<void> {
  await loadCommands(client);
  await loadEvents(client);
  await startAccountLinkServer(client);
  client.once(Events.ClientReady, async (readyClient) => {
    console.log(`[BOT READY] ${readyClient.user.tag}`);
    try {
      await new NotificationService(readyClient).start();
    } catch (error) {
      console.error('[NOTIFICATION] 알림 서비스 시작 실패', error);
    }
  });
  await client.login(process.env.DISCORD_TOKEN);
}

start().catch((error) => {
  console.error('[BOT START ERROR]');
  console.error(error);
});
