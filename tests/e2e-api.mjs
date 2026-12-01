// End-to-end API workflow test against a running server (default http://localhost:3000).
// Usage: node tests/e2e-api.mjs [baseUrl] [--keep]
// Exercises workflows A (material → content → edit → approve), C (playlist script), D (mistake → review → mastery),
// and checks that features needing credentials fail with a clear message instead of fake output.
const BASE = process.argv[2]?.startsWith("http") ? process.argv[2] : "http://localhost:3000";
const KEEP = process.argv.includes("--keep");
let failed = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "✓" : "✗"} ${msg}`);
  if (!cond) failed++;
};
async function call(path, opts = {}) {
  const res = await fetch(BASE + path, {
    method: opts.method || (opts.body ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const ct = res.headers.get("content-type") || "";
  return { status: res.status, data: ct.includes("json") ? await res.json() : await res.text() };
}

const stamp = Date.now();
const text = `面试记录 ${stamp}
我们正在招聘视觉算法工程师，主要负责缺陷检测项目。
候选人需要熟悉深度学习框架，并且有工业相机和光源调试的经验。
请问您目前的薪资结构是怎样的？您最快什么时候可以入职？
如果您对这个职位感兴趣，我们可以安排下周进行技术面试。`;

// ── Workflow A ──
const created = await call("/api/materials", { body: { title: `E2E 인터뷰 노트 ${stamp}`, text, category: "Candidate Interviews", tags: ["e2e"] } });
ok(created.status === 200 && created.data.results?.[0]?.id, "A1 텍스트 자료 저장");
const mid = created.data.results[0].id;
const dup = await call("/api/materials", { body: { title: "dup", text, category: "Candidate Interviews" } });
ok(dup.data.results?.[0]?.duplicate === true && dup.data.results[0].id === mid, "A2 같은 내용 재업로드 시 중복 방지");

const basic = await call(`/api/materials/${mid}/analyze`, { body: { mode: "basic" } });
ok(basic.status === 200 && basic.data.items > 0, `A3 기본 분석 (항목 ${basic.data.items})`);
const ai = await call(`/api/materials/${mid}/analyze`, { body: { mode: "ai" } });
ok(ai.status === 200 || [403, 503].includes(ai.status), `A4 AI 분석: ${ai.status === 200 ? "성공" : "명확한 오류 → " + ai.data.error}`);

const mat = await call(`/api/materials/${mid}`);
const vocabItems = mat.data.material.items.filter((i) => i.kind === "vocab");
const sentenceItems = mat.data.material.items.filter((i) => i.kind === "sentence");
ok(vocabItems.length > 0 && sentenceItems.length > 0, `A5 생성 콘텐츠: 단어 ${vocabItems.length}, 문장 ${sentenceItems.length}`);
ok(vocabItems.every((i) => i.origin === "source"), "A6 원문 유래 항목은 'source'로 표시");
const target = vocabItems.find((i) => i.data.hanzi === "招聘") || vocabItems[0];
const edited = await call("/api/items", { method: "PATCH", body: { id: target.id, data: { ...target.data, ko: "채용하다", en: "to recruit" } } });
ok(edited.status === 200, "A7 생성 콘텐츠 편집");
const approve = await call("/api/items", { body: { ids: [target.id] } });
ok(approve.status === 200 && approve.data.vocabNew + approve.data.vocabMerged === 1, "A8 승인 → 단어장 저장");
const v = await call(`/api/vocab?q=${encodeURIComponent(target.data.hanzi)}`);
const vocab = v.data.vocab.find((x) => x.hanzi === target.data.hanzi);
ok(vocab && vocab.ko === "채용하다" && vocab.pinyin, `A9 단어장 항목: ${vocab?.hanzi} ${vocab?.pinyin} ${vocab?.ko}`);
const detail = await call(`/api/vocab?id=${vocab.id}`);
ok(detail.data.vocab.sources.some((s) => s.source_id === mid), "A10 단어 ↔ 원본 자료 연결 유지");
const again = await call("/api/items", { body: { ids: [target.id] } });
ok(again.data.vocabNew === 0, "A11 재승인 시 단어 중복 생성 안 함");

// ── Workflow D ──
const rq = await call("/api/review?limit=200&new=200");
const card = rq.data.queue.find((c) => c.item_type === "vocab" && c.ref_id === vocab.id);
ok(!!card, "D1 승인한 단어가 복습 대기열에 있음");
const r1 = await call("/api/review", { body: { id: card.id, rating: 1, format: "ko_zh", durationMs: 4000 } });
ok(r1.status === 200 && r1.data.mastery === "learning", "D2 '다시' 평가 → 학습 중");
const weak = await call("/api/vocab?weak=1");
ok(weak.data.vocab.some((x) => x.id === vocab.id), "D3 틀린 단어가 약한 표현으로 분류");
const r2 = await call("/api/review", { body: { id: card.id, rating: 3, format: "zh_ko" } });
ok(r2.status === 200 && new Date(r2.data.due) > new Date(), "D4 '알맞음' 평가 → 다음 복습일 갱신");

// ── Workflow C (script level) ──
const drive = await call("/api/driving/auto", { body: { source: { vocabIds: [vocab.id], include: ["weak"] }, minutes: 5, render: false } });
ok(drive.status === 200 && drive.data.segments?.length > 0, `C1 드라이빙 스크립트 생성 (구간 ${drive.data.segments?.length}, 예상 ${drive.data.estSeconds}s)`);
const seq = drive.data.segments.filter((s) => s.item === 0).map((s) => (s.type === "pause" ? "pause" : s.lang));
ok(JSON.stringify(seq.slice(0, 5)) === JSON.stringify(["zh", "ko", "zh", "zh", "pause"]), `C2 기본 순서 중→한→중→중→쉼: ${seq.slice(0, 5).join(",")}`);
const render = await call("/api/audio/render", { body: { scriptId: drive.data.scriptId } });
ok(render.status === 200 || render.status === 503, `C3 MP3 생성: ${render.status === 200 ? `성공 ${render.data.bytes}B` : "TTS 미설정 안내 → " + render.data.error}`);

// ── Credential-gated features report honestly ──
const conv = await call("/api/conversation/start", { body: { mode: "guided", transport: "voice", materialIds: [mid] } });
ok(conv.status === 200 || conv.status === 503, `B1 실시간 음성 시작: ${conv.status === 200 ? "세션 발급" : conv.data.error}`);
const status = await call("/api/status");
ok(status.status === 200 && "providers" in status.data, "S1 연결 상태 조회");

// ── Cleanup ──
if (!KEEP) {
  await call("/api/vocab", { method: "DELETE", body: { ids: [vocab.id] } });
  await call(`/api/materials/${mid}`, { method: "DELETE" });
  if (drive.data.scriptId) await call("/api/audio/script", { method: "DELETE", body: { id: drive.data.scriptId } });
  if (conv.status === 200) await call(`/api/conversation/${conv.data.id}`, { method: "DELETE" });
  console.log("정리 완료");
}
console.log(failed ? `\n${failed}개 실패` : "\n모두 통과");
process.exit(failed ? 1 : 0);
