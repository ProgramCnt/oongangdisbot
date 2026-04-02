import { SlashCommandBuilder, ChatInputCommandInteraction } from "discord.js";

const command = {
  data: new SlashCommandBuilder()
    .setName('안녕')
    .setDescription('인사'),
    
  async execute(interaction: ChatInputCommandInteraction) {
    await interaction.reply('안녕하세요' + interaction.user.displayName + '님');
  },
};

export default command