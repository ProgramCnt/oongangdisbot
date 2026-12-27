import { ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, MessageFlags } from 'discord.js';
import type { ButtonInteraction, ChatInputCommandInteraction } from 'discord.js';
import { getLinkConfig } from './config.js';
import { createLink } from './state.js';
import { grantLinkRole, linkRoleId } from './role.js';
import { LinkStore, linkStore } from './store.js';

export const LINK_BUTTON = 'chzzk_link_v1';
export const REFRESH_BUTTON = 'chzzk_refresh_v1';

export const panelRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
  new ButtonBuilder().setCustomId(LINK_BUTTON).setLabel('치지직 로그인으로 연동하기').setStyle(ButtonStyle.Primary),
  new ButtonBuilder().setCustomId(REFRESH_BUTTON).setLabel('닉네임 갱신').setStyle(ButtonStyle.Secondary),
);

export function linkPanel(guildId: string) {
  const role = linkRoleId(guildId);
  const panel = new EmbedBuilder()
    .setColor(0x5865f2)
    .setTitle(role ? '치지직 닉네임 연동 및 역할 자동 부여' : '치지직 닉네임 연동')
    .setDescription([
      '아래 **치지직 로그인으로 연동하기**를 누르고 본인에게만 보이는 링크에서 로그인해 주세요.',
      '',
      '• 서버 닉네임을 치지직 이름으로 변경합니다.',
      ...(role ? [`• <@&${role}> 역할을 자동으로 부여합니다.`] : []),
      '',
      '웅앵디스봇에서 이미 연동했다면 **닉네임 갱신**을 눌러 주세요.',
    ].join('\n'))
    .setFooter({ text: '로그인 링크는 10분간 유효합니다. 다른 사람과 공유하지 마세요.' });
  return { embeds: [panel], components: [panelRow], allowedMentions: { parse: [] } };
}

export async function beginLink(interaction: ButtonInteraction | ChatInputCommandInteraction): Promise<void> {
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
  const role = linkRoleId(interaction.guildId) ? ' 인증 역할도 함께 부여됩니다.' : '';
  await interaction.reply({ content: `아래 링크에서 치지직 계정을 인증하면 이 서버의 닉네임이 치지직 이름으로 변경됩니다.${role} 링크는 10분 동안 유효하며 다른 사람에게 공유하지 마세요.\n${url}`, flags: MessageFlags.Ephemeral });
}

export async function refreshNickname(interaction: ButtonInteraction, store: LinkStore = linkStore): Promise<void> {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  if (!interaction.guildId || !interaction.guild) {
    await interaction.editReply('서버에서 사용해 주세요.');
    return;
  }
  const channelId = await store.get(interaction.guildId, interaction.user.id);
  if (!channelId) {
    await interaction.editReply('먼저 치지직 로그인으로 연동하기 버튼을 눌러 인증해 주세요.');
    return;
  }
  const config = getLinkConfig();
  if (!config) throw new Error('치지직 연동 설정이 없습니다.');
  const url = new URL('https://openapi.chzzk.naver.com/open/v1/channels');
  url.searchParams.append('channelIds', channelId);
  const response = await fetch(url, {
    headers: { 'Client-Id': config.clientId, 'Client-Secret': config.clientSecret },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`치지직 채널 정보 조회 실패 (HTTP ${response.status})`);
  const body = await response.json() as { code?: number; content?: { data?: Array<{ channelId?: string; channelName?: string }> } };
  const name = body.content?.data?.find((entry) => entry.channelId === channelId)?.channelName;
  if (body.code !== 200 || !name?.trim() || name.length > 32) throw new Error('치지직 채널 이름을 가져오지 못했습니다.');
  const member = await interaction.guild.members.fetch(interaction.user.id);
  if (!member.manageable) {
    await interaction.editReply('닉네임을 변경할 수 없습니다. 서버 소유자 여부, 봇의 닉네임 관리 권한과 역할 순서를 확인해 주세요.');
    return;
  }
  await member.setNickname(name, '치지직 닉네임 갱신');
  const result = await grantLinkRole(member, interaction.guildId);
  await interaction.editReply({ content: `닉네임을 **${name}**(으)로 갱신했습니다.${result}`, allowedMentions: { parse: [] } });
}
