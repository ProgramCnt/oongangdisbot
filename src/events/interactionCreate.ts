import { Events } from 'discord.js';
import type { Interaction } from 'discord.js';
import { beginLink, LINK_BUTTON, REFRESH_BUTTON, refreshNickname } from '../linking/buttons.js';

export default {
  name: Events.InteractionCreate,
  async execute(interaction: Interaction) {
    if (interaction.isButton()) {
      if (interaction.customId !== LINK_BUTTON && interaction.customId !== REFRESH_BUTTON) return;
      try {
        if (interaction.customId === LINK_BUTTON) await beginLink(interaction);
        else await refreshNickname(interaction);
      } catch (error) {
        console.error('[BUTTON ERROR]', error);
        const content = '처리 중 오류가 발생했습니다. 잠시 후 다시 시도하거나 관리자에게 문의해 주세요.';
        if (interaction.deferred || interaction.replied) await interaction.editReply(content);
        else await interaction.reply({ content, ephemeral: true });
      }
      return;
    }
    if (!interaction.isChatInputCommand()) return;

    console.log(`[INTERACTION]  ${interaction.user.displayName} - ${interaction.commandName}`);

    const command = (interaction.client as any).commands.get(interaction.commandName);

    if (!command) {
      console.log(`[COMMAND NOT FOUND] ${interaction.user.displayName} - ${interaction.commandName}`);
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
