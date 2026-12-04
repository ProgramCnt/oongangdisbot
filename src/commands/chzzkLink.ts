import { MessageFlags, SlashCommandBuilder } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import { getLinkConfig } from '../linking/config.js';
import { createLink } from '../linking/state.js';

export default {
  data: new SlashCommandBuilder().setName('치지직연동').setDescription('치지직 계정을 인증하고 서버 닉네임을 변경합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.guildId) {
      await interaction.reply({ content: '서버에서 실행해 주세요.', flags: MessageFlags.Ephemeral });
      return;
    }
    const config = getLinkConfig();
    if (!config) {
      await interaction.reply({ content: '치지직 계정 연동이 아직 설정되지 않았습니다. 서버 관리자에게 문의해 주세요.', flags: MessageFlags.Ephemeral });
      return;
    }
    const url = new URL('https://chzzk.naver.com/account-interlock');
    url.search = new URLSearchParams({ clientId: config.clientId, redirectUri: config.redirectUri, state: createLink(interaction.guildId, interaction.user.id) }).toString();
    await interaction.reply({ content: `아래 링크에서 치지직 계정을 인증하면 이 서버의 닉네임이 치지직 이름으로 변경됩니다. 링크는 10분 동안 유효하며 다른 사람에게 공유하지 마세요.\n${url}`, flags: MessageFlags.Ephemeral });
  },
};
