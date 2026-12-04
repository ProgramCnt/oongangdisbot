const REQUIRED_CHZZK = [
  'CHZZK_CHANNEL_ID',
  'CHZZK_CLIENT_ID',
  'CHZZK_CLIENT_SECRET',
  'CHZZK_ALERT_CHANNEL_ID',
] as const;
const REQUIRED_YOUTUBE = [
  'YOUTUBE_CHANNEL_ID',
  'YOUTUBE_API_KEY',
  'YOUTUBE_ALERT_CHANNEL_ID',
] as const;

type VariableName = (typeof REQUIRED_CHZZK)[number] | (typeof REQUIRED_YOUTUBE)[number];

function readOptional(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value || undefined;
}

function configured(names: readonly VariableName[]): boolean {
  const present = names.filter((name) => readOptional(name));

  if (present.length !== 0 && present.length !== names.length) {
    const missing = names.filter((name) => !readOptional(name));
    throw new Error(`알림 설정이 불완전합니다. 누락된 환경 변수: ${missing.join(', ')}`);
  }

  return present.length === names.length;
}

function pollingInterval(): number {
  const value = Number.parseInt(process.env.NOTIFICATION_POLL_INTERVAL_MS ?? '60000', 10);
  if (!Number.isFinite(value) || value < 30_000) {
    throw new Error('NOTIFICATION_POLL_INTERVAL_MS 는 30000 이상이어야 합니다.');
  }
  return value;
}

export type NotificationConfig = {
  chzzk:
    | { channelId: string; clientId: string; clientSecret: string; discordChannelId: string }
    | undefined;
  youtube: { channelId: string; apiKey: string; discordChannelId: string } | undefined;
  roleId: string | undefined;
  pollingIntervalMs: number;
};

export function loadNotificationConfig(): NotificationConfig {
  const chzzkEnabled = configured(REQUIRED_CHZZK);
  const youtubeEnabled = configured(REQUIRED_YOUTUBE);

  return {
    chzzk: chzzkEnabled
      ? {
          channelId: readOptional('CHZZK_CHANNEL_ID')!,
          clientId: readOptional('CHZZK_CLIENT_ID')!,
          clientSecret: readOptional('CHZZK_CLIENT_SECRET')!,
          discordChannelId: readOptional('CHZZK_ALERT_CHANNEL_ID')!,
        }
      : undefined,
    youtube: youtubeEnabled
      ? {
          channelId: readOptional('YOUTUBE_CHANNEL_ID')!,
          apiKey: readOptional('YOUTUBE_API_KEY')!,
          discordChannelId: readOptional('YOUTUBE_ALERT_CHANNEL_ID')!,
        }
      : undefined,
    roleId: readOptional('NOTIFICATION_ROLE_ID'),
    pollingIntervalMs: pollingInterval(),
  };
}
