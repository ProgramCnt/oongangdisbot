import { loadJson, saveJson } from './api.js';
import type { Membership } from './discord.js';

export type Chat = {
  channelId: string;
  senderChannelId: string;
  profile: { nickname: string };
  content: string;
  messageTime: number;
};

type Entry = { id: string; nickname: string };
type Round = { open: boolean; waiting: Entry[]; playing: Entry[] };
const empty = (): Round => ({ open: false, waiting: [], playing: [] });
const commands = new Set([
  '!시참', '!시참취소', '!순번', '!시참목록', '!닉네임', '!연동', '!시참도움',
  '!시참열기', '!시참마감', '!시참조회', '!다음', '!시참완료', '!시참종료',
]);

export function isCommand(text: string) {
  return commands.has(text.trim().split(/\s+/, 1)[0]!);
}

export function clean(text: string) {
  return text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim().replace(/\s+/g, ' ');
}

const reasons = {
  ambiguous: '중복 연동입니다. 서버 관리자에게 문의해 주세요.',
  missing: '서버 가입과 계정 연동을 확인해 주세요.',
  unlinked: '미연동',
  unavailable: '디스코드 조회에 실패했습니다. 잠시 후 다시 시도해 주세요.',
};

export class Participation {
  private round = empty();
  private tail = Promise.resolve();

  constructor(
    private readonly channel: string,
    private readonly file: string,
    private readonly lookup: (id: string) => Promise<Membership>,
    private readonly guide: { action: string; links: string[] },
    private readonly privateLog: (line: string) => void = console.log,
  ) {}

  async load() {
    const saved = await loadJson<Round>(this.file);
    if (!saved) return;
    if (typeof saved.open !== 'boolean' || !Array.isArray(saved.waiting) || !Array.isArray(saved.playing) ||
        ![...saved.waiting, ...saved.playing].every((p) => p && typeof p.nickname === 'string' &&
          typeof p.id === 'string')) throw new Error('시참 명단 형식 오류');
    this.round = saved;
  }

  handle(event: Chat): Promise<string | undefined> {
    const result = this.tail.then(() => this.execute(event));
    this.tail = result.then(() => {}, () => {});
    return result;
  }

  private async member(id: string): Promise<Membership> {
    try { return await this.lookup(id); }
    catch { return { status: 'unavailable' }; }
  }

  private explain(nickname: string, member: Membership): string {
    if (member.status === 'linked') return nickname + '님은 디스코드 연동이 확인됐습니다.';
    if (member.status === 'unlinked' || member.status === 'missing') {
      return [nickname + '님, 디스코드 ' + this.guide.action + ' 후 !시참을 다시 입력해 주세요.', ...this.guide.links].join('\n');
    }
    return nickname + '님, ' + reasons[member.status];
  }

  private async execute(event: Chat): Promise<string | undefined> {
    const id = event.senderChannelId;
    if (event.channelId !== this.channel || typeof id !== 'string' || !id ||
        typeof event.profile?.nickname !== 'string' || typeof event.content !== 'string') return;
    const nickname = clean(event.profile.nickname);
    if (!nickname || !isCommand(event.content)) return;
    const [cmd, ...args] = event.content.trim().split(/\s+/);
    const arg = clean(args.join(' '));
    const owner = id === this.channel;
    const next = structuredClone(this.round);
    const { waiting, playing } = next;
    const position = waiting.findIndex(p => p.id === id);
    const player = playing.find(p => p.id === id);
    const self = waiting[position] ?? player;
    if (self) self.nickname = nickname;
    const commit = async (reply: string) => {
      await saveJson(this.file, next);
      this.round = next;
      return reply;
    };

    switch (cmd) {
      case '!시참도움':
        return '시참 명령어 ｜ !시참 · !순번 · !닉네임 · !연동 · !시참취소 · !시참목록';
      case '!시참': {
        if (player) return commit(nickname + '님은 이미 참가 중입니다.');
        if (position >= 0) return commit(nickname + '님은 이미 대기 ' + (position + 1) + '번입니다.');
        if (!next.open) return '지금은 시참 접수 시간이 아닙니다. !연동으로 미리 확인하세요.';
        const member = await this.member(id);
        if (member.status !== 'linked') return this.explain(nickname, member);
        waiting.push({ id, nickname });
        return commit(nickname + '님 신청 완료! 대기 ' + waiting.length + '번입니다.');
      }
      case '!시참취소':
        if (player) return '이미 선정됐습니다. 방송인에게 문의해 주세요.';
        if (position < 0) return nickname + '님의 대기 기록이 없습니다.';
        waiting.splice(position, 1);
        return commit(nickname + '님의 신청을 취소했습니다.');
      case '!순번':
        if (player) return commit(nickname + '님은 참가 중입니다.');
        if (!self) return nickname + '님의 신청 기록이 없습니다.';
        return commit(nickname + '님은 전체 ' + waiting.length + '명 중 ' + (position + 1) + '번입니다.');
      case '!연동':
      case '!닉네임': {
        const reply = this.explain(nickname, await this.member(id));
        return self ? commit(reply) : reply;
      }
      case '!시참목록': {
        const start = /^\d+$/.test(arg) ? Number(arg) - 1 : 0;
        if (!waiting.length) return '대기자가 없습니다.';
        if (start < 0 || start >= waiting.length) return '현재 대기 인원은 ' + waiting.length + '명입니다.';
        const names = waiting.slice(start, start + 3).map((p, i) => (start + i + 1) + '. ' + p.nickname);
        return '대기 ' + waiting.length + '명 ｜ ' + names.join(' · ');
      }
    }
    // The sender ID must match the broadcaster. Display names and badges are not credentials.
    if (!owner) return;
    switch (cmd) {
      case '!시참열기':
        next.open = true;
        return commit('시참 접수를 시작합니다! !연동 확인 후 !시참으로 신청하세요. 대기 ' + waiting.length + '명');
      case '!시참마감':
        next.open = false;
        return commit('시참 접수를 마감했습니다. 대기 ' + waiting.length + '명');
      case '!다음': {
        const selected = waiting.shift();
        if (!selected) return '대기자가 없습니다.';
        playing.push(selected);
        return commit('다음 참가자는 ' + selected.nickname + '님입니다. 남은 대기 ' + waiting.length + '명');
      }
      case '!시참조회': {
        const all = [...playing, ...waiting];
        const byNumber = /^\d+$/.test(arg);
        const matches = all.filter(p => p.nickname === arg);
        if (!byNumber && matches.length > 1) return '같은 이름이 여러 명입니다. 대기 번호로 조회해 주세요.';
        const found = byNumber ? waiting[Number(arg) - 1] : arg ? matches[0] : playing.at(-1) ?? waiting[0];
        if (!found) return '해당 참가자가 없습니다.';
        const member = await this.member(found.id);
        const discord = member.status === 'linked' ? clean(member.nickname) : reasons[member.status];
        this.privateLog('[시참 조회] ' + found.nickname + ' ｜ Discord ' + discord);
        return '방송인 전용 콘솔에서 조회 결과를 확인하세요.';
      }
      case '!시참완료':
        playing.length = 0;
        return commit('현재 참가자 처리를 완료했습니다. 대기 ' + waiting.length + '명');
      case '!시참종료':
        if (arg !== '확인') return '전체 명단을 지우려면 !시참종료 확인 을 입력하세요.';
        Object.assign(next, empty());
        return commit('시참을 종료하고 명단을 비웠습니다.');
    }
  }
}
