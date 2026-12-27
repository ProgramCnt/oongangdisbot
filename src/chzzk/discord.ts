import { REST, Routes, type APIGuildMember } from 'discord.js';
import { linkStore, type LinkStore } from '../linking/store.js';

export type Membership =
  | { status: 'linked'; nickname: string }
  | { status: 'unlinked' | 'missing' | 'ambiguous' | 'unavailable' };

export function chatGuildId(env: NodeJS.ProcessEnv = process.env) {
  return env.CHZZK_CHAT_GUILD_ID?.trim() || env.GUILD_ID?.trim();
}

export function guidance(guildId: string, channelUrl?: string, invite?: string, channelName?: string) {
  const links: string[] = [];
  let action = '/치지직연동 실행';
  if (channelUrl) {
    const match = /^https:\/\/discord\.com\/channels\/(\d{17,20})\/\d{17,20}(\/\d{17,20})?$/.exec(channelUrl);
    if (match?.[1] !== guildId || channelUrl.length > 95) throw new Error('잘못된 CHZZK_CHAT_LINK_URL');
    if (match[2]) action = '‘치지직 로그인으로 연동하기’ 버튼으로 연동';
  }
  if (invite) {
    if (!/^https:\/\/(discord\.gg\/|discord\.com\/invite\/)[\w-]{2,50}$/.test(invite)) {
      throw new Error('잘못된 CHZZK_CHAT_INVITE_URL');
    }
    links.push('디스코드 서버 가입 → ' + invite);
  }
  if (channelUrl) links.push(invite ? '연동 ' + channelUrl : channelUrl);
  const name = channelName?.replace(/[\p{Cc}\p{Cf}#]/gu, '').slice(0, 18);
  return { action: (name ? '#' + name + '에서 ' : '') + action, links };
}

export function discordLookup(
  guildId = chatGuildId(),
  token = process.env.DISCORD_TOKEN?.trim(),
  store: LinkStore = linkStore,
) {
  const rest = token ? new REST({ version: '10', timeout: 5000, retries: 0 }).setToken(token) : undefined;
  return async (channelId: string): Promise<Membership> => {
    if (!guildId || !rest) return { status: 'unavailable' };
    const users = await store.discordUsers(guildId, channelId);
    if (!users.length) return { status: 'unlinked' };
    if (users.length !== 1) return { status: 'ambiguous' };
    try {
      const member = await rest.get(Routes.guildMember(guildId, users[0]!)) as APIGuildMember;
      const nickname = member.nick || member.user?.global_name || member.user?.username;
      return nickname ? { status: 'linked', nickname } : { status: 'unavailable' };
    } catch (error) {
      return { status: (error as { code?: number }).code === 10007 ? 'missing' : 'unavailable' };
    }
  };
}
