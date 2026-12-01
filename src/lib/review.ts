import { all, get, run, tx, newId, now, USER_ID, parseJSON } from "./db";
import { newCard, review as fsrsReview, masteryFrom, previewIntervals, type StoredCard } from "./srs";
import { logActivity } from "./activity";

export type ReviewFormat = "zh_ko" | "ko_zh" | "audio_meaning" | "meaning_speak" | "cloze" | "listening_recall";

export function ensureReviewItem(itemType: "vocab" | "grammar" | "correction", refId: string, source: string, priority = 0) {
  const ex = get<{ id: string; priority: number }>(
    "SELECT id, priority FROM review_items WHERE user_id=? AND item_type=? AND ref_id=?",
    USER_ID, itemType, refId
  );
  if (ex) {
    if (priority > ex.priority) run("UPDATE review_items SET priority=?, suspended=0 WHERE id=?", priority, ex.id);
    return ex.id;
  }
  const c = newCard();
  const id = newId("r_");
  run(
    `INSERT INTO review_items (id,user_id,item_type,ref_id,source,due,stability,difficulty,elapsed_days,scheduled_days,learning_steps,reps,lapses,state,last_review,priority,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, USER_ID, itemType, refId, source, c.due, c.stability, c.difficulty, c.elapsed_days, c.scheduled_days,
    c.learning_steps, c.reps, c.lapses, c.state, c.last_review, priority, now()
  );
  return id;
}

export type ReviewCard = {
  id: string;
  item_type: string;
  ref_id: string;
  source: string;
  due: string;
  reps: number;
  lapses: number;
  state: number;
  priority: number;
  front: { zh: string; pinyin: string; ko: string; en?: string; example?: string | null; example_pinyin?: string | null; example_ko?: string | null; extra?: string | null };
  intervals: Record<1 | 2 | 3 | 4, string>;
};

/**
 * Due queue: weak/priority items first, then overdue order. New cards are capped per session.
 */
export function dueQueue(o: { limit?: number; newLimit?: number; includeAhead?: boolean } = {}): ReviewCard[] {
  const limit = o.limit ?? 50;
  const nowIso = now();
  const due = all<Record<string, unknown>>(
    `SELECT * FROM review_items WHERE user_id=? AND suspended=0 AND reps>0 AND due<=?
     ORDER BY priority DESC, due ASC LIMIT ?`,
    USER_ID, nowIso, limit
  );
  const fresh = all<Record<string, unknown>>(
    `SELECT * FROM review_items WHERE user_id=? AND suspended=0 AND reps=0
     ORDER BY priority DESC, created_at ASC LIMIT ?`,
    USER_ID, Math.max(0, Math.min(o.newLimit ?? 15, limit - due.length))
  );
  return [...due, ...fresh].map(hydrate).filter((c): c is ReviewCard => !!c);
}

export function dueCounts() {
  const nowIso = now();
  const r = get<{ due: number; fresh: number; weak: number }>(
    `SELECT SUM(CASE WHEN reps>0 AND due<=? THEN 1 ELSE 0 END) due,
            SUM(CASE WHEN reps=0 THEN 1 ELSE 0 END) fresh,
            SUM(CASE WHEN priority>0 AND due<=? THEN 1 ELSE 0 END) weak
     FROM review_items WHERE user_id=? AND suspended=0`,
    nowIso, nowIso, USER_ID
  )!;
  return { due: r.due ?? 0, fresh: r.fresh ?? 0, weak: r.weak ?? 0 };
}

function hydrate(r: Record<string, unknown>): ReviewCard | null {
  let front: ReviewCard["front"] | null = null;
  if (r.item_type === "vocab") {
    const v = get<Record<string, string | null>>("SELECT * FROM vocab WHERE id=?", r.ref_id);
    if (v) front = { zh: v.hanzi!, pinyin: v.pinyin || "", ko: v.ko || "", en: v.en || "", example: v.example, example_pinyin: v.example_pinyin, example_ko: v.example_ko, extra: v.notes };
  } else if (r.item_type === "correction") {
    const c = get<Record<string, string | null>>("SELECT * FROM corrections WHERE id=?", r.ref_id);
    if (c)
      front = {
        zh: c.natural || c.corrected!,
        pinyin: c.pinyin || "",
        ko: c.ko || "",
        example: c.example,
        extra: `내가 말한 문장: ${c.original}\n${c.explanation_ko || ""}`,
      };
  } else if (r.item_type === "grammar") {
    const g = get<Record<string, string | null>>("SELECT * FROM grammar WHERE id=?", r.ref_id);
    if (g) {
      const ex = parseJSON(g.examples, [] as { zh: string; pinyin?: string; ko?: string }[])[0];
      front = { zh: ex?.zh || g.pattern!, pinyin: ex?.pinyin || "", ko: ex?.ko || "", extra: `${g.pattern}\n${g.explanation_ko || ""}` };
    }
  }
  if (!front) return null;
  const card = r as unknown as StoredCard;
  return {
    id: r.id as string,
    item_type: r.item_type as string,
    ref_id: r.ref_id as string,
    source: r.source as string,
    due: r.due as string,
    reps: r.reps as number,
    lapses: r.lapses as number,
    state: r.state as number,
    priority: r.priority as number,
    front,
    intervals: previewIntervals(card),
  };
}

const SKILL_BY_FORMAT: Record<string, "skill_recognition" | "skill_listening" | "skill_speaking"> = {
  zh_ko: "skill_recognition",
  cloze: "skill_recognition",
  audio_meaning: "skill_listening",
  listening_recall: "skill_listening",
  ko_zh: "skill_speaking",
  meaning_speak: "skill_speaking",
};

/** Apply a rating; updates FSRS state, logs history, derives mastery and per-skill levels from real results. */
export function rateItem(id: string, rating: 1 | 2 | 3 | 4, format: ReviewFormat, durationMs?: number) {
  return tx(() => {
    const r = get<Record<string, unknown>>("SELECT * FROM review_items WHERE id=? AND user_id=?", id, USER_ID);
    if (!r) throw Object.assign(new Error("복습 항목이 없습니다."), { status: 404 });
    const next = fsrsReview(r as unknown as StoredCard, rating);
    // Weak expressions keep priority until answered Good/Easy twice in a row.
    let priority = r.priority as number;
    if (rating === 1) priority = Math.max(priority, 2);
    else if (rating >= 3 && priority > 0) priority = priority - 1;
    run(
      `UPDATE review_items SET due=?, stability=?, difficulty=?, elapsed_days=?, scheduled_days=?, learning_steps=?, reps=?, lapses=?, state=?, last_review=?, priority=? WHERE id=?`,
      next.due, next.stability, next.difficulty, next.elapsed_days, next.scheduled_days, next.learning_steps, next.reps, next.lapses, next.state, next.last_review, priority, id
    );
    run(
      "INSERT INTO review_logs (id,user_id,review_item_id,rating,format,duration_ms,state_before,reviewed_at) VALUES (?,?,?,?,?,?,?,?)",
      newId("rl_"), USER_ID, id, rating, format, durationMs ?? null, r.state, now()
    );
    if (r.item_type === "vocab") {
      const skill = SKILL_BY_FORMAT[format];
      const delta = rating === 1 ? -1 : rating === 2 ? 0 : 1;
      run(
        `UPDATE vocab SET mastery=?, ${skill}=MAX(0, MIN(4, ${skill} + ?)), weak=CASE WHEN ?=1 THEN 1 WHEN ?=0 THEN 0 ELSE weak END, updated_at=? WHERE id=?`,
        masteryFrom(next), delta, rating === 1 ? 1 : 0, priority === 0 ? 0 : 1, now(), r.ref_id
      );
    }
    if (r.item_type === "grammar" && rating === 1) run("UPDATE grammar SET weak=1 WHERE id=?", r.ref_id);
    logActivity("review", Math.round((durationMs ?? 0) / 1000), { rating, format, item_type: r.item_type });
    return { due: next.due, mastery: masteryFrom(next) };
  });
}

/** Items to resurface in conversations / driving playlists: weak, lapsed or recently failed. */
export function weakItems(limit = 20) {
  return all<{ item_type: string; ref_id: string; zh: string; ko: string | null; pinyin: string | null }>(
    `SELECT r.item_type, r.ref_id,
       COALESCE(v.hanzi, COALESCE(c.natural, c.corrected), g.pattern) zh,
       COALESCE(v.ko, c.ko, g.explanation_ko) ko,
       COALESCE(v.pinyin, c.pinyin) pinyin
     FROM review_items r
     LEFT JOIN vocab v ON r.item_type='vocab' AND v.id=r.ref_id
     LEFT JOIN corrections c ON r.item_type='correction' AND c.id=r.ref_id
     LEFT JOIN grammar g ON r.item_type='grammar' AND g.id=r.ref_id
     WHERE r.user_id=? AND r.suspended=0 AND (r.priority>0 OR r.lapses>0 OR (r.reps>0 AND r.stability<3))
     ORDER BY r.priority DESC, r.lapses DESC, r.due ASC LIMIT ?`,
    USER_ID, limit
  ).filter((x) => x.zh);
}

export function reviewStats(days = 7) {
  const since = new Date(Date.now() - days * 86400000).toISOString();
  const r = get<{ n: number; correct: number }>(
    "SELECT COUNT(*) n, SUM(CASE WHEN rating>=3 THEN 1 ELSE 0 END) correct FROM review_logs WHERE user_id=? AND reviewed_at>=?",
    USER_ID, since
  )!;
  return { reviews: r.n, accuracy: r.n ? (r.correct ?? 0) / r.n : null };
}
