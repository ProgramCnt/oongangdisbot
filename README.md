# 웅앵잉 Discord 봇

## 알림 설정

`.env.example`을 복사해 `.env`로 만든 뒤 값을 설정한다. Discord 채널 ID는 개발자 모드에서 채널을 우클릭해 복사할 수 있다.

- `CHZZK_*`: 치지직 개발자 센터에 등록한 앱의 Client 인증 정보, 감시할 치지직 채널 ID, `#방송알림` 채널 ID다. 치지직 Open API의 라이브 목록을 조회해 채널 ID가 일치하는 생방송 세션만 공지한다.
- `YOUTUBE_*`: YouTube Data API v3를 사용할 API 키, 채널 ID, `#유튜브알림` 채널 ID다. 업로드 재생목록을 기준으로 Shorts와 롱폼 공개 영상을 처리하며, 라이브·라이브 다시보기는 현재 제외한다.
- `NOTIFICATION_ROLE_ID`: 선택 사항이다. 설정했을 때만 해당 역할을 멘션한다.
- `NOTIFICATION_POLL_INTERVAL_MS`: 조회 주기이며 30초 이상만 허용한다. 기본값은 60초다.
- `CHZZK_REDIRECT_URI`: 치지직 개발자 센터에 등록한 로그인 리디렉션 URL이다. 외부에서 접근 가능한 HTTPS 주소를 사용하고, 해당 경로를 봇의 `LINK_HOST:LINK_PORT`로 프록시한다. 로컬 테스트에서는 localhost HTTP를 사용할 수 있다.

YouTube는 최근 업로드 25개를 조회한다. 처음 조회한 공개 영상은 기준 목록으로만 저장하며, 조회 사이에 25개를 넘는 새 영상이 올라오면 일부를 놓칠 수 있다. 치지직은 방송 회차 ID로 중복을 확인하고 채널 ID로 시청 링크를 만든다. 전송 재시도에는 같은 Discord nonce를 사용한다. 두 플랫폼의 기록은 순서대로 `data/notification-state.json`에 저장하며 최근 2,000개를 유지한다.

## 치지직 계정 인증과 닉네임 변경

치지직 개발자 센터 앱에서 `유저 정보 조회` 권한과 리디렉션 URL을 설정한다. 디스코드 봇에 서버의 **닉네임 관리** 권한을 부여하고 봇 역할을 변경 대상 역할보다 높게 배치한다. 서버 소유자의 닉네임은 봇이 변경할 수 없다.

서버에서 `/치지직연동`을 입력하거나 패널의 **치지직 계정 연동**을 눌러 본인에게만 보이는 링크로 치지직에 로그인하고 동의하면, 해당 서버 닉네임이 치지직 채널 이름으로 변경된다. 링크는 10분간 유효하며 공유하면 안 된다. 인증 토큰은 저장하지 않으며, 갱신을 위해 서버 ID·디스코드 사용자 ID·치지직 채널 ID를 `data/chzzk-links.json`에 저장한다. 치지직 이름이 바뀌면 패널의 **닉네임 갱신** 버튼을 누른다. 봇이 재시작되면 진행 중인 인증 링크는 만료되지만 저장된 연동은 유지된다. 기존 사용자는 저장 기능 도입 후 한 번 다시 연동해야 한다.

서버 관리자는 원하는 채널에서 `/치지직패널`을 실행해 버튼을 게시한다. 봇에 메시지 고정 권한이 있으면 자동 고정되며, 고정에 실패하면 관리자가 직접 고정할 수 있다. 기존 메시지에 자동으로 버튼을 추가하지는 않는다.

### 고정 주소로 치지직 인증 받기

고정 콜백 주소는 `https://bot.example.com/callback`이다. 치지직 개발자 센터의 로그인 리디렉션 URL과 `.env`의 `CHZZK_REDIRECT_URI`를 이 주소로 맞춘다. 봇은 `LINK_HOST=127.0.0.1`, `LINK_PORT=3000`으로 실행한다.

1. [Caddy 공식 배포본](https://github.com/caddyserver/caddy/releases)을 `tools/caddy.exe`에 둔다. DNS의 www A 레코드는 현재 공인 IPv4를 가리켜야 한다. 공유기의 TCP 80과 443은 봇 PC의 같은 포트로 전달한다. 3000은 외부에 열지 않는다.
2. PowerShell에서 `$env:BOT_LAN_IP`에 포트포워딩 대상 PC의 이더넷 IPv4를 지정한다. VPN 주소는 사용하지 않는다.
3. 프로젝트 폴더에서 `.\tools\caddy.exe run --config .\Caddyfile`을 실행하고 별도 창에서 `npm run dev`로 봇을 시작한다.
4. Caddy는 HTTPS의 `GET /callback`만 봇에 전달한다. 주소를 직접 열면 취소·만료 안내(HTTP 400)가 정상이다. 실제 인증은 Discord에서 새 링크를 발급받아 확인한다. 공인 IP가 바뀌면 DNS를, 내부 IP가 바뀌면 포트포워딩 대상과 `BOT_LAN_IP`를 갱신한다.

### 고정 주소 대신 임시 터널로 테스트할 때

1. 기존 터널이 실행 중이면 그대로 사용한다. 새로 시작할 때는 `.\tools\cloudflared.exe tunnel --url http://127.0.0.1:3000`을 실행하고 창을 유지한다.
2. 출력된 HTTPS 주소에 `/callback`을 붙여 치지직 개발자 센터의 로그인 리디렉션 URL과 `.env`의 `CHZZK_REDIRECT_URI`에 똑같이 설정한다. 변경 시 봇만 재시작한다.
3. 모바일 데이터로 해당 주소를 직접 열면 인증값이 없어 HTTP 400과 취소·만료 안내가 표시된다. 실제 인증은 Discord에서 새 링크를 받아 진행한다.
4. 테스트가 끝나면 개발자 센터에서 더 이상 쓰지 않는 임시 URL을 제거한다. 터널 재시작 시 주소가 바뀌므로 운영에는 고정 HTTPS 주소를 사용한다.

## 실행

```powershell
npm install
npm run deploy
npm run dev
```

배포 전에는 테스트 Discord 채널 ID로 치지직 생방송, YouTube Shorts, YouTube 롱폼을 각각 검증한다. `npm run build`로 TypeScript 컴파일도 확인할 수 있다.
