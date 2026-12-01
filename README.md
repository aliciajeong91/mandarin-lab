# Mandarin Lab 学

내 수업 자료·인터뷰 스크립트·회화 실수로부터 계속 맞춤화되는 중국어 학습 앱입니다.
(한국어 원어민 · HSK 4–5 · 채용/HR·AI·머신비전 업무 중국어 · 상하이 생활 준비에 맞춰 설계)

```
자료 업로드 → 단어·표현·문법 추출 → 단어 연습 → 듣기·말하기 → 실시간 AI 음성 회화
→ 맞춤 피드백 → 스마트 복습(FSRS) → 드라이빙 오디오 반복 → 다시 회화에서 재사용
```

---

## 1. 처음 실행하기 (비개발자용)

### 준비물
- Mac (또는 상시 켜 두는 서버)
- **Node.js 22.13 이상** — https://nodejs.org 에서 "LTS" 설치
- **ffmpeg** (MP3 생성에 필요) — 터미널에서 `brew install ffmpeg` (Homebrew가 없다면 https://brew.sh 먼저 설치)

### 설치와 실행
터미널을 열고 아래를 한 줄씩 실행하세요.

```bash
cd mandarin-lab
```

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run build && npm start
```

브라우저에서 http://localhost:3000 을 엽니다. 처음에는 API 키가 없어도 다음 기능은 바로 동작합니다.

| 키 없이 동작 | 키가 필요 |
|---|---|
| 자료 업로드(PDF·Word·PowerPoint·TXT·붙여넣기), 기본 단어 추출, 병음 자동 표기 | AI 자료 분석(뜻·예문·문법·대화·퀴즈 생성), 이미지 OCR |
| 단어장·문법 편집, 스마트 복습(FSRS), 학습 기록 | 실시간 AI 음성 회화, 녹음 파일 받아쓰기 |
| 브라우저 음성으로 문장 듣기·미리듣기(화면 켜진 상태) | 원어민 음성 MP3 생성·드라이빙 백그라운드 재생 |
| 녹음·내 목소리 재생·음높이 곡선 비교 | 발음 점수(Azure) |

## 2. API 키 연결하기

`.env.local` 파일을 텍스트 편집기로 열고 값을 붙여 넣은 뒤 앱을 다시 시작하세요(`Ctrl+C` 후 `npm start`). 설정 화면의 **연결 상태**에서 확인할 수 있습니다.

| 기능 | 넣을 값 | 발급처 |
|---|---|---|
| AI 분석·회화 리포트·OCR | `ANTHROPIC_API_KEY` | https://console.anthropic.com |
| 실시간 음성 회화·받아쓰기 | `OPENAI_API_KEY` | https://platform.openai.com |
| 원어민 음성(TTS)·발음 평가 | `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Azure Portal → "Speech service" 리소스 생성 → 키와 지역 |
| 외부 공개 시 접근 암호 | `APP_PASSCODE`, `AUTH_SECRET` | 직접 정한 값 |

키를 넣은 뒤에는 **설정 → 개인정보**에서 "AI 분석에 텍스트 전송 허용", "음성 전송 허용"을 직접 켜야 외부 AI가 사용됩니다(기본값: 꺼짐). 회사 기밀·후보자 이력서 같은 자료는 업로드할 때 **민감 자료**로 표시하면 어떤 경우에도 외부 AI로 보내지 않습니다.

비용: 설정 화면에서 월 예산·일일 호출·일일 음성 글자 수 한도를 정할 수 있고, 사용 내역(추정 비용)이 기록됩니다. 같은 문장의 음성은 한 번만 만들고 재사용(캐시)합니다.

## 3. iPhone에서 쓰기

- Mac에서 실행 중이면 같은 Wi-Fi에서 `http://<Mac의 IP>:3000` 으로 접속할 수 있습니다. 단, **마이크·오프라인 저장·홈 화면 앱 설치는 HTTPS에서만** 동작하므로, 실제 사용은 HTTPS 서버 배포를 권장합니다(아래 4).
- Safari에서 공유 버튼 → **홈 화면에 추가**하면 앱처럼 열립니다.
- 드라이빙 모드: 운전 전에 플레이리스트를 만들고 **오프라인 저장**을 누르면, 하나의 MP3로 재생되어 잠금화면·블루투스·차량 버튼(재생/일시정지/이전/다음)으로 조작할 수 있습니다.

## 4. 배포 (여러 기기에서 같은 데이터 사용)

현재 데이터는 서버의 `data/` 폴더(SQLite + 파일)에 저장됩니다. 상시 켜진 서버 한 대에 올리고 Mac·iPhone에서 접속하면 모든 기기에서 같은 데이터를 봅니다.
- 권장: 디스크가 유지되는 서버(예: Fly.io 볼륨, Render 디스크, 집 Mac mini + Tailscale). `APP_PASSCODE` 필수.
- Vercel 같은 서버리스는 디스크가 유지되지 않아 그대로는 맞지 않습니다 → `docs/ARCHITECTURE.md`의 Supabase 이전 경로 참고.
- **중국 본토**: Anthropic·OpenAI API와 일부 해외 호스팅은 VPN 없이 접근되지 않습니다. 홍콩/싱가포르 서버 + 현지 속도 테스트, 또는 `LLM_PROVIDER=openai_compatible`(Qwen) + Azure 중국 음성 조합을 검토하세요. 실시간 음성 회화는 브라우저가 OpenAI에 직접 연결하므로 중국에서는 VPN이 필요합니다. 오프라인 저장한 드라이빙 오디오는 네트워크 없이 재생됩니다.

## 5. 백업·삭제

설정 → 데이터에서 단어장 CSV, 전체 백업(JSON)을 내려받을 수 있고, 학습 기록 초기화·오디오 삭제·전체 삭제를 할 수 있습니다. `data/` 폴더를 통째로 복사해도 백업됩니다.

## 6. 개발자용

```bash
npm run dev          # 개발 서버
npm test             # 단위 테스트 (병음·성조 변화·단어 추출·FSRS)
npm run typecheck
node tests/e2e-api.mjs http://localhost:3000   # API 워크플로 테스트 (별도 DATA_DIR 서버에서 실행 권장)
```

- 구조와 설계 판단: `docs/ARCHITECTURE.md`
- 구현/검증 체크리스트: `docs/CHECKLIST.md`
- DB 스키마: `db/migrations/001_init.sql` (서버 시작 시 자동 적용)
