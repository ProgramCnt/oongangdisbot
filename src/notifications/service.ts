import type { Client } from 'discord.js';

import { loadNotificationConfig } from './config.js';
import { getChzzkLive, getYouTubeUploads } from './sources.js';
import { NotificationStore } from './store.js';

const RETRY_DELAYS_MS = [0, 1_000, 3_000];

export class NotificationService {
  private readonly config = loadNotificationConfig();
  private readonly store = new NotificationStore();
  private polling = false;

  constructor(private readonly client: Client<true>) {}

  async start(): Promise<void> {
    await this.store.load();

    if (!this.config.chzzk && !this.config.youtube) {
      console.warn('[NOTIFICATION] 플랫폼 설정이 없어 알림 감시를 시작하지 않습니다.');
      return;
    }

    await this.poll();
    const timer = setInterval(() => void this.poll(), this.config.pollingIntervalMs);
    timer.unref();
    console.log(`[NOTIFICATION] ${this.config.pollingIntervalMs / 1_000}초 간격으로 감시를 시작했습니다.`);
  }

  private async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;

    try {
      await Promise.allSettled([this.checkChzzk(), this.checkYouTube()]);
    } finally {
      this.polling = false;
    }
  }

  private async checkChzzk(): Promise<void> {
    if (!this.config.chzzk) return;

    try {
      const live = await getChzzkLive(
        this.config.chzzk.channelId,
        this.config.chzzk.clientId,
        this.config.chzzk.clientSecret,
      );
      if (!live) return;

      const id = `chzzk:${live.id}`;
      if (this.store.has(id)) return;

      await this.send(
        this.config.chzzk.discordChannelId,
        `🔴 웅앵잉 방송 시작!\n${live.title ?? '방송이 시작되었습니다.'}\n방송 보러 가기 → ${live.url}`,
      );
      await this.store.markDelivered(id);
      console.log(`[NOTIFICATION] 치지직 방송 공지 전송: ${live.id}`);
    } catch (error) {
      console.error('[NOTIFICATION] 치지직 조회 또는 발송 실패', error);
    }
  }

  private async checkYouTube(): Promise<void> {
    if (!this.config.youtube) return;

    try {
      const videos = await getYouTubeUploads(this.config.youtube.channelId, this.config.youtube.apiKey);
      const ids = videos.map((video) => `youtube:${video.id}`);

      if (!this.store.isYouTubeInitialized) {
        await this.store.initializeYouTube(ids);
        console.log(`[NOTIFICATION] YouTube 기준 목록 ${ids.length}개를 저장했습니다.`);
        return;
      }

      for (const video of videos.reverse()) {
        const id = `youtube:${video.id}`;
        if (this.store.has(id)) continue;

        await this.send(
          this.config.youtube.discordChannelId,
          `📺 웅앵잉 새 영상 업로드!\n${video.title ?? '새 영상이 공개되었습니다.'}\n영상 보러 가기 → ${video.url}`,
        );
        await this.store.markDelivered(id);
        console.log(`[NOTIFICATION] YouTube 영상 공지 전송: ${video.id}`);
      }
    } catch (error) {
      console.error('[NOTIFICATION] YouTube 조회 또는 발송 실패', error);
    }
  }

  private async send(discordChannelId: string, content: string): Promise<void> {
    const channel = await this.client.channels.fetch(discordChannelId);
    if (!channel?.isTextBased() || !channel.isSendable() || channel.isDMBased()) {
      throw new Error(`공지 채널 ${discordChannelId}은(는) 서버 텍스트 채널이 아닙니다.`);
    }

    const messageContent = this.config.roleId ? `<@&${this.config.roleId}>\n${content}` : content;
    let lastError: unknown;
    for (const delay of RETRY_DELAYS_MS) {
      if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
      try {
        await channel.send({
          content: messageContent,
          allowedMentions: { roles: this.config.roleId ? [this.config.roleId] : [] },
        });
        return;
      } catch (error) {
        lastError = error;
        try {
          const recentMessages = await channel.messages.fetch({ limit: 20 });
          if (recentMessages.some((message) => message.content === messageContent)) {
            console.warn('[NOTIFICATION] 전송 응답은 실패했지만 같은 공지가 이미 확인되었습니다.');
            return;
          }
        } catch (lookupError) {
          console.warn('[NOTIFICATION] 전송 상태 확인 실패', lookupError);
        }
      }
    }
    throw lastError;
  }
}
