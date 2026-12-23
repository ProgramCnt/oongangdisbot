import { MessageFlags, PermissionFlagsBits, SlashCommandBuilder } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import { panelRow } from '../linking/buttons.js';

export default {
  data: new SlashCommandBuilder()
    .setName('치지직패널')
    .setDescription('치지직 계정 연동과 닉네임 갱신 버튼을 게시합니다.')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false),
  async execute(interaction: ChatInputCommandInteraction) {
    if (!interaction.inGuild() || !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      await interaction.reply({ content: '서버 관리 권한이 필요합니다.', flags: MessageFlags.Ephemeral });
      return;
    }
    await interaction.reply({ content: '치지직 계정을 연동하고, 이름을 바꾼 뒤 닉네임을 갱신할 수 있습니다.', components: [panelRow] });
    try {
      const message = await interaction.fetchReply();
      await message.pin('치지직 계정 연동 패널');
    } catch (error) {
      console.error('[PANEL] 메시지 고정 실패', error);
      await interaction.followUp({ content: '패널을 게시했지만 고정하지 못했습니다. 봇의 메시지 관리 권한을 확인하거나 직접 고정해 주세요.', flags: MessageFlags.Ephemeral });
    }
  },
};
