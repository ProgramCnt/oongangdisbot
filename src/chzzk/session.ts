import { setTimeout as wait } from 'node:timers/promises';
import { ApiError, type ChatApi } from './api.js';
import { isCommand, type Chat, type Participation } from './participation.js';

// CHZZK uses the default Socket.IO 2 namespace, text events and Engine.IO v3 heartbeats.
export function socketAddress(raw: string) {
  const url = new URL(raw);
  if (!['https:', 'wss:'].includes(url.protocol)) throw new Error('잘못된 채팅 주소');
  url.protocol = 'wss:';
  url.pathname = '/socket.io/';
  url.searchParams.set('EIO', '3');
  url.searchParams.set('transport', 'websocket');
  return url.href;
}

export function listen(
  socket: WebSocket, channel: string, subscribe: (key: string) => Promise<void>,
  ready: () => void, receive: (chat: Chat) => void,
) {
  return new Promise<void>((resolve, reject) => {
    let closed = false;
    let subscribed = false;
    let connecting = false;
    let heartbeat: NodeJS.Timeout | undefined;
    let pong: NodeJS.Timeout | undefined;
    const handshake = setTimeout(() => close(), 30_000);

    function close(error?: unknown) {
      if (closed) return;
      closed = true;
      clearTimeout(handshake);
      clearTimeout(heartbeat);
      clearTimeout(pong);
      socket.close();
      if (error) reject(error);
      else resolve();
    }

    let interval = 0;
    let timeout = 0;
    function schedulePing() {
      clearTimeout(heartbeat);
      heartbeat = setTimeout(() => {
        if (socket.readyState !== 1) return close();
        socket.send('2');
        pong = setTimeout(() => close(), timeout);
      }, interval);
    }
    socket.addEventListener('close', () => close());
    socket.addEventListener('error', () => close());
    socket.addEventListener('message', ({ data }) => {
      if (closed || typeof data !== 'string') return;
      try {
        if (data.startsWith('0')) {
          const open = JSON.parse(data.slice(1));
          interval = open.pingInterval;
          timeout = open.pingTimeout;
          if (!(interval > 0 && timeout > 0)) return close();
          schedulePing();
        } else if (data === '3' && interval) {
          clearTimeout(pong);
          schedulePing();
        } else if (data === '1' || data === '41' || data.startsWith('44')) {
          close();
        } else if (data.startsWith('42')) {
          const [type, value] = JSON.parse(data.slice(2));
          const body = typeof value === 'string' ? JSON.parse(value) : value;
          if (type === 'CHAT' && subscribed && body?.channelId === channel) receive(body);
          if (type !== 'SYSTEM') return;
          if (body?.type === 'connected' && body.data?.sessionKey && !connecting) {
            connecting = true;
            void subscribe(body.data.sessionKey).catch(close);
          } else if (body?.type === 'subscribed' && body.data?.eventType === 'CHAT') {
            if (body.data.channelId !== channel) return close(new ApiError(403));
            clearTimeout(handshake);
            subscribed = true;
            ready();
          } else if (body?.type === 'revoked') close(new ApiError(403));
          else if (body?.type === 'unsubscribed') close();
        }
      } catch {
        console.warn('[시참] 잘못된 채팅 패킷을 건너뜁니다.');
      }
    });
  });
}

export function dispatcher(queue: Participation, send: (text: string) => Promise<void>) {
  const seen = new Set<string>();
  const lastCommand = new Map<string, number>();
  const replies: string[] = [];
  let sending = false;
  async function deliver() {
    if (sending) return;
    sending = true;
    while (replies.length) {
      const reply = replies.shift()!;
      try {
        // Never replay a command on a failed acknowledgement.
        await send('[시참] ' + reply);
      } catch (e) {
        console.warn('[시참] 답변 전송 실패. !순번으로 상태를 확인하세요.', e instanceof ApiError ? e.status : '');
      }
      await wait(1000);
    }
    sending = false;
  }
  return async (chat: Chat) => {
    if (typeof chat.content !== 'string' || !isCommand(chat.content) ||
        !Number.isSafeInteger(Number(chat.messageTime)) || Number(chat.messageTime) <= 0) return;
    const key = JSON.stringify([chat.senderChannelId, chat.messageTime, chat.content]);
    if (seen.has(key)) return;
    seen.add(key);
    if (seen.size > 2048) seen.delete(seen.keys().next().value!);
    // Limit identical requests from one viewer without delaying a cancellation or a host command.
    if (chat.senderChannelId !== chat.channelId && !/^!(시참|시참취소)(\s|$)/.test(chat.content.trim())) {
      const request = chat.senderChannelId + ':' + chat.content.trim().split(/\s+/, 1)[0];
      const now = Date.now();
      if (now - (lastCommand.get(request) ?? 0) < 2000) return;
      lastCommand.set(request, now);
      if (lastCommand.size > 2048) lastCommand.delete(lastCommand.keys().next().value!);
    }
    try {
      const reply = await queue.handle(chat);
      if (!reply) return;
      const lines = reply.split('\n').filter(line => !line.startsWith('https://') || !replies.includes(line));
      if (replies.length + lines.length <= 30) replies.push(...lines);
      else console.warn('[시참] 답변 대기 한도 초과. 명단은 처리했습니다.');
      void deliver();
    } catch {
      console.error('[시참] 명령 처리 실패. 명단 파일과 저장 권한을 확인하세요.');
    }
  };
}

export async function runChat(api: ChatApi, queue: Participation) {
  const receive = dispatcher(queue, (text) => api.send(text));
  let delay = 2000;
  for (;;) {
    try {
      const socket = new WebSocket(socketAddress(await api.session()));
      await listen(socket, api.app.channelId, (key) => api.subscribe(key), () => {
        delay = 2000;
        console.log('[시참] 채팅 연결 완료. 방송 채팅에서 !시참열기 로 모집을 시작하세요.');
      }, receive);
    } catch (e) {
      if (e instanceof ApiError && [400, 401, 403].includes(e.status)) throw e;
    }
    console.warn('[시참] 연결이 끊겨 ' + delay / 1000 + '초 후 다시 연결합니다.');
    await wait(delay);
    delay = Math.min(60_000, delay * 2);
  }
}
