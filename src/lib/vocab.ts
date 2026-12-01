import { all, get, run, tx, newId, now, USER_ID, parseJSON } from "./db";
import { wordPinyin, toPinyin } from "./chinese";
import { ensureReviewItem } from "./review";

export type Vocab = {
  id: string;
  hanzi: string;
  pinyin: string;
  ko: string;
  en: string;
  pos: string | null;
  example: string | null;
  example_pinyin: string | null;
  example_ko: string | null;
  topic: string | null;
  category: string | null;
  tags: string[];
  hsk: string | null;
  register: string | null;
  notes: string | null;
  origin: string;
  mastery: string;
  skill_recognition: number;
  skill_listening: number;
  skill_speaking: number;
  weak: number;
  created_at: string;
  updated_at: string;
  sources?: { source_type: string; source_id: string; title: string | null }[];
  review?: { due: string; reps: number; last_review: string | null } | null;
};

const FIELDS = ["hanzi", "pinyin", "ko", "en", "pos", "example", "example_pinyin", "example_ko", "topic", "category", "hsk", "register", "notes"] as const;

export function rowToVocab(r: Record<string, unknown>): Vocab {
  return { ...(r as unknown as Vocab), tags: parseJSON(r.tags, [] as string[]) };
}

export type VocabInput = Partial<Omit<Vocab, "id" | "tags">> & { hanzi: string; tags?: string[] };

/**
 * Insert or merge a vocabulary entry. Uniqueness is (user, hanzi): an existing entry is enriched
 * (empty fields filled, never overwritten) and the new source is linked. Returns {id, created}.
 */
export function upsertVocab(
  input: VocabInput,
  source?: { type: "material" | "conversation"; id: string },
  reviewSource = "manual"
): { id: string; created: boolean } {
  const hanzi = input.hanzi.trim();
  if (!hanzi) throw Object.assign(new Error("중국어 단어가 비어 있습니다."), { status: 400 });
  return tx(() => {
    const existing = get<Record<string, unknown>>("SELECT * FROM vocab WHERE user_id=? AND hanzi=?", USER_ID, hanzi);
    let id: string;
    let created = false;
    if (existing) {
      id = existing.id as string;
      const sets: string[] = [];
      const vals: unknown[] = [];
      for (const f of FIELDS) {
        const v = input[f];
        if (v && !existing[f]) {
          sets.push(`${f}=?`);
          vals.push(v);
        }
      }
      if (input.tags?.length) {
        const merged = [...new Set([...parseJSON(existing.tags, [] as string[]), ...input.tags])];
        sets.push("tags=?");
        vals.push(JSON.stringify(merged));
      }
      if (input.weak) sets.push("weak=1");
      if (sets.length) run(`UPDATE vocab SET ${sets.join(",")}, updated_at=? WHERE id=?`, ...vals, now(), id);
    } else {
      id = newId("v_");
      created = true;
      const t = now();
      run(
        `INSERT INTO vocab (id,user_id,hanzi,pinyin,ko,en,pos,example,example_pinyin,example_ko,topic,category,tags,hsk,register,notes,origin,weak,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        id, USER_ID, hanzi,
        input.pinyin || wordPinyin(hanzi),
        input.ko || "", input.en || "", input.pos || null,
        input.example || null,
        input.example_pinyin || (input.example ? toPinyin(input.example) : null),
        input.example_ko || null, input.topic || null, input.category || null,
        JSON.stringify(input.tags || []), input.hsk || null, input.register || null, input.notes || null,
        input.origin || "manual", input.weak ? 1 : 0, t, t
      );
    }
    if (source) run("INSERT OR IGNORE INTO vocab_sources (vocab_id, source_type, source_id) VALUES (?,?,?)", id, source.type, source.id);
    ensureReviewItem("vocab", id, reviewSource, input.weak ? 2 : 0);
    return { id, created };
  });
}

export function updateVocab(id: string, patch: Partial<Vocab>) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const f of [...FIELDS, "mastery", "weak"] as const) {
    if (f in patch) {
      sets.push(`${f}=?`);
      vals.push((patch as Record<string, unknown>)[f] ?? null);
    }
  }
  if (patch.tags) {
    sets.push("tags=?");
    vals.push(JSON.stringify(patch.tags));
  }
  if (!sets.length) return;
  if ("hanzi" in patch) {
    const dup = get("SELECT id FROM vocab WHERE user_id=? AND hanzi=? AND id<>?", USER_ID, patch.hanzi, id);
    if (dup) throw Object.assign(new Error("같은 단어가 이미 있습니다. '중복 병합'을 사용하세요."), { status: 409 });
  }
  run(`UPDATE vocab SET ${sets.join(",")}, updated_at=? WHERE id=? AND user_id=?`, ...vals, now(), id, USER_ID);
  if (patch.weak) run("UPDATE review_items SET priority=MAX(priority,2) WHERE item_type='vocab' AND ref_id=?", id);
}

export function deleteVocab(ids: string[]) {
  tx(() => {
    for (const id of ids) {
      run("DELETE FROM review_items WHERE user_id=? AND item_type='vocab' AND ref_id=?", USER_ID, id);
      run("DELETE FROM vocab WHERE id=? AND user_id=?", id, USER_ID);
    }
  });
}

/** Merge duplicates into `keepId`: fill empty fields, union tags & sources, keep the stronger review state. */
export function mergeVocab(keepId: string, mergeIds: string[]) {
  tx(() => {
    const keep = get<Record<string, unknown>>("SELECT * FROM vocab WHERE id=? AND user_id=?", keepId, USER_ID);
    if (!keep) throw Object.assign(new Error("대상 단어가 없습니다."), { status: 404 });
    for (const mid of mergeIds.filter((m) => m !== keepId)) {
      const m = get<Record<string, unknown>>("SELECT * FROM vocab WHERE id=? AND user_id=?", mid, USER_ID);
      if (!m) continue;
      for (const f of FIELDS) if (!keep[f] && m[f]) keep[f] = m[f];
      keep.tags = JSON.stringify([...new Set([...parseJSON(keep.tags, [] as string[]), ...parseJSON(m.tags, [] as string[])])]);
      keep.notes = [keep.notes, m.notes].filter(Boolean).join("\n") || null;
      run("INSERT OR IGNORE INTO vocab_sources (vocab_id, source_type, source_id) SELECT ?, source_type, source_id FROM vocab_sources WHERE vocab_id=?", keepId, mid);
      const rk = get<{ reps: number }>("SELECT reps FROM review_items WHERE item_type='vocab' AND ref_id=?", keepId);
      const rm = get<{ reps: number }>("SELECT reps FROM review_items WHERE item_type='vocab' AND ref_id=?", mid);
      if (rm && (!rk || rm.reps > rk.reps)) {
        run("DELETE FROM review_items WHERE item_type='vocab' AND ref_id=?", keepId);
        run("UPDATE review_items SET ref_id=? WHERE item_type='vocab' AND ref_id=?", keepId, mid);
      } else run("DELETE FROM review_items WHERE item_type='vocab' AND ref_id=?", mid);
      run("DELETE FROM vocab WHERE id=?", mid);
    }
    const sets = FIELDS.map((f) => `${f}=?`).join(",");
    run(`UPDATE vocab SET ${sets}, tags=?, notes=?, updated_at=? WHERE id=?`, ...FIELDS.map((f) => keep[f] ?? null), keep.tags, keep.notes, now(), keepId);
  });
}

export type VocabQuery = { q?: string; mastery?: string; category?: string; materialId?: string; weak?: boolean; collectionId?: string; limit?: number };

export function listVocab(o: VocabQuery = {}): Vocab[] {
  const where = ["v.user_id = ?"];
  const params: unknown[] = [USER_ID];
  if (o.q) {
    where.push("(v.hanzi LIKE ? OR v.pinyin LIKE ? OR v.ko LIKE ? OR v.en LIKE ? OR v.tags LIKE ? OR replace(v.pinyin,' ','') LIKE ?)");
    const like = `%${o.q}%`;
    params.push(like, like, like, like, like, `%${o.q.replace(/\s/g, "")}%`);
  }
  if (o.mastery) {
    where.push("v.mastery = ?");
    params.push(o.mastery);
  }
  if (o.category) {
    where.push("v.category = ?");
    params.push(o.category);
  }
  if (o.weak) where.push("v.weak = 1");
  if (o.materialId) {
    where.push("EXISTS (SELECT 1 FROM vocab_sources s WHERE s.vocab_id=v.id AND s.source_type='material' AND s.source_id=?)");
    params.push(o.materialId);
  }
  if (o.collectionId) {
    where.push("EXISTS (SELECT 1 FROM collection_items c WHERE c.vocab_id=v.id AND c.collection_id=?)");
    params.push(o.collectionId);
  }
  const rows = all<Record<string, unknown>>(
    `SELECT v.*, r.due AS r_due, r.reps AS r_reps, r.last_review AS r_last FROM vocab v
     LEFT JOIN review_items r ON r.item_type='vocab' AND r.ref_id=v.id
     WHERE ${where.join(" AND ")} ORDER BY v.created_at DESC LIMIT ?`,
    ...params,
    o.limit ?? 2000
  );
  return rows.map((r) => ({
    ...rowToVocab(r),
    review: r.r_due ? { due: r.r_due as string, reps: r.r_reps as number, last_review: (r.r_last as string) ?? null } : null,
  }));
}

export function getVocab(id: string): Vocab | null {
  const r = get<Record<string, unknown>>("SELECT * FROM vocab WHERE id=? AND user_id=?", id, USER_ID);
  if (!r) return null;
  const v = rowToVocab(r);
  v.sources = all(
    `SELECT s.source_type, s.source_id,
       COALESCE((SELECT title FROM materials m WHERE m.id=s.source_id),(SELECT title FROM conversations c WHERE c.id=s.source_id)) AS title
     FROM vocab_sources s WHERE s.vocab_id=?`,
    id
  );
  return v;
}

export function findDuplicateCandidates() {
  // Same pinyin (ignoring spaces/tones) or one hanzi contained in another with same meaning.
  return all<{ a: string; b: string; ah: string; bh: string }>(
    `SELECT a.id a, b.id b, a.hanzi ah, b.hanzi bh FROM vocab a JOIN vocab b ON a.user_id=b.user_id AND a.id<b.id
     WHERE a.user_id=? AND (a.ko<>'' AND a.ko=b.ko AND (instr(a.hanzi,b.hanzi)>0 OR instr(b.hanzi,a.hanzi)>0))
     LIMIT 50`,
    USER_ID
  );
}

export function collections() {
  return all<{ id: string; name: string; n: number }>(
    "SELECT c.id, c.name, (SELECT COUNT(*) FROM collection_items i WHERE i.collection_id=c.id) n FROM collections c WHERE user_id=? ORDER BY name",
    USER_ID
  );
}
export function addToCollection(name: string, vocabIds: string[]) {
  return tx(() => {
    let c = get<{ id: string }>("SELECT id FROM collections WHERE user_id=? AND name=?", USER_ID, name);
    if (!c) {
      c = { id: newId("col_") };
      run("INSERT INTO collections (id,user_id,name,created_at) VALUES (?,?,?,?)", c.id, USER_ID, name, now());
    }
    for (const v of vocabIds) run("INSERT OR IGNORE INTO collection_items (collection_id, vocab_id) VALUES (?,?)", c.id, v);
    return c.id;
  });
}
