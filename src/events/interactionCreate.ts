import { Events, Interaction } from 'discord.js';

export default {
  name: Events.InteractionCreate,
  async execute(interaction: Interaction) {
    if (!interaction.isChatInputCommand()) return;

    console.log(`[INTERACTION] ${interaction.commandName}`);

    const command = (interaction.client as any).commands.get(interaction.commandName);

    if (!command) {
      console.log(`[COMMAND NOT FOUND] ${interaction.commandName}`);
      return;
    }

    try {
      await command.execute(interaction);
    } catch (error) {
      console.error('[COMMAND ERROR]', error);

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({
          content: '명령어 실행 중 오류가 발생했습니다.',
          ephemeral: true,
        });
      } else {
        await interaction.reply({
          content: '명령어 실행 중 오류가 발생했습니다.',
          ephemeral: true,
        });
      }
    }
  },
};