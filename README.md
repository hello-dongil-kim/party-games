# PLAY

한 공간에 모인 사람들이 휴대폰으로 함께 하는 실시간 파티 게임 7종입니다. 진행자는 큰 화면에 무대를 띄우고, 참가자는 QR 코드로 들어와 닉네임만 적으면 됩니다. 앱 설치와 회원가입은 없습니다.

운영 중인 곳: <https://play.dongil.kim>

| 주소 | 게임 | 방법 |
|---|---|---|
| `/stopwatch` | PERFECT 10 | 10.00초에 가장 가깝게 멈추기 |
| `/double` | DOUBLE STOP | 두 번 멈춰 끝자리 곱하기 |
| `/clicker` | TAP RUSH | 10초 동안 가장 많이 누르기 |
| `/number` | ONE & ONLY | 나만 고른 가장 작은 숫자 |
| `/rps` | R.P.S. | 한 명이 남을 때까지 가위바위보 |
| `/lotto` | LIVE LOTTO | 숫자 6개 맞히기 |
| `/draw` | GOOD LUCK | 제비뽑기 |

진행자는 `/host`에서 PIN을 넣고 게임을 고릅니다. 참가자 화면에는 `/host` 링크가 없으니 주소를 직접 입력하세요.

## 내 컴퓨터에서 실행

Node.js 24 이상이 필요합니다.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

<http://localhost:8787>이 참가자 화면, <http://localhost:8787/host>가 진행자 화면입니다. 로컬 PIN은 `.dev.vars`에 있는 `dev-pin-123`입니다.

## 내 Cloudflare 계정에 배포

```bash
npx wrangler login
npm run deploy
npx wrangler secret put HOST_PIN        # 진행자 PIN, 6자 이상
npx wrangler secret put COOKIE_SECRET   # 임의의 긴 문자열. 예: openssl rand -hex 32
```

비밀값 두 개를 모두 넣기 전에는 서버가 `server not configured`로 응답합니다. 로컬용 PIN을 실서버에 그대로 쓰지 마세요.

주소는 `games.<내 서브도메인>.workers.dev`입니다. 내 도메인을 쓰려면 `wrangler.jsonc`의 `routes` 줄을 풀고 주소를 바꾸세요.

게임을 진행하는 동안에는 배포하지 마세요. 배포하면 서버가 다시 시작되어 모든 연결이 끊깁니다.

닉네임과 게임 결과는 내 Cloudflare 계정에 저장됩니다. 행사가 끝나면 진행자 화면의 "전체 초기화"로 지우세요.

## 구조

- `src/` — Cloudflare Worker와 Durable Object `GameRoom`(게임마다 하나, SQLite 내장)
- `web/` — Vite + React 화면. 빌드 결과를 같은 Worker가 내보냅니다
- `web/src/games/registry.ts` — 게임 목록
- `tests/` — 판정 규칙 단위 테스트
- `scripts/` — 실행 중인 서버에 가상 참가자를 붙여 한 판을 끝까지 돌리는 점검

```bash
npm test
npm run typecheck
node scripts/drawtest.mjs    # npm run dev를 켜 둔 상태에서
node scripts/loadtest.mjs    # 가상 참가자 300명
```

`scripts/`의 점검은 방을 초기화합니다. 행사에 쓰는 서버에는 돌리지 마세요.

## 라이선스

[MIT](LICENSE). 저작권 표시만 남기면 자유롭게 쓰고, 고치고, 배포할 수 있습니다.

## 만든 사람

**김동일 (Dongil Kim)**

- Email: hello@dongil.kim
- LinkedIn: https://www.linkedin.com/in/hellodongilkim/
- GitHub: https://github.com/hello-dongil-kim/
