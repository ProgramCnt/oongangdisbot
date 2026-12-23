import { SlashCommandBuilder } from 'discord.js';
import type { ChatInputCommandInteraction } from 'discord.js';
import { beginLink } from '../linking/buttons.js';

export default {
  data: new SlashCommandBuilder().setName('치지직연동').setDescription('치지직 계정을 인증하고 서버 닉네임을 변경합니다.'),
  async execute(interaction: ChatInputCommandInteraction) {
    await beginLink(interaction);
  },
};
