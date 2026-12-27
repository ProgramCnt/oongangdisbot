import { PermissionFlagsBits as Permissions, type GuildMember } from 'discord.js';

export function linkRoleId(guildId: string): string | undefined {
  const target = process.env.CHZZK_LINK_ROLE_GUILD_ID?.trim() || process.env.GUILD_ID?.trim();
  const id = process.env.CHZZK_LINK_ROLE_ID?.trim();
  if (guildId !== target || !id || id === guildId || !/^\d{17,20}$/.test(id)) return undefined;
  return id;
}

const privileged = Permissions.Administrator | Permissions.ManageGuild | Permissions.ManageRoles |
  Permissions.ManageChannels | Permissions.ManageWebhooks | Permissions.KickMembers |
  Permissions.BanMembers | Permissions.ModerateMembers | Permissions.ManageMessages |
  Permissions.ManageNicknames | Permissions.MentionEveryone;

// Only run after verifying the account and saving its link, or refreshing a saved link.
export async function grantLinkRole(member: GuildMember, guildId: string): Promise<string> {
  const id = linkRoleId(guildId);
  if (!id) return '';
  try {
    if (member.guild.id !== guildId) throw new Error('잘못된 인증 서버 설정');
    if (member.roles.cache.has(id)) return ' 인증 역할이 이미 적용되어 있습니다.';
    const role = await member.guild.roles.fetch(id, { force: true });
    if (!role?.editable || role.managed || (role.permissions.bitfield & privileged) !== 0n) {
      throw new Error('인증 역할의 권한과 순서를 확인하세요.');
    }
    await member.roles.add(id, '치지직 계정 인증');
    return ' 인증 역할이 적용되었습니다.';
  } catch (error) {
    console.warn('[LINK] 인증 역할 부여 실패', error instanceof Error ? error.message : '');
    return ' 인증 역할을 부여하지 못했습니다. 관리자에게 문의한 뒤 닉네임 갱신 버튼으로 다시 시도해 주세요.';
  }
}
