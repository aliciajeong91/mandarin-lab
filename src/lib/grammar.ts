import { all, get, run, newId, now, USER_ID, parseJSON } from "./db";
import { ensureReviewItem } from "./review";

export type GrammarExample = { zh: string; pinyin: string; ko: string };
export type Grammar = {
  id: string;
  pattern: string;
  explanation_ko: string;
  examples: GrammarExample[];
  common_mistakes: string | null;
  similar: string | null;
  professional_usage: string | null;
  variants: string | null;
  source_material_id: string | null;
  source_title?: string | null;
  origin: string;
  notes: string | null;
  weak: number;
  created_at: string;
  mistake_count?: number;
};

export function upsertGrammar(g: Partial<Grammar> & { pattern: string }): { id: string; created: boolean } {
  const pattern = g.pattern.trim();
  const ex = get<Record<string, unknown>>("SELECT * FROM grammar WHERE user_id=? AND pattern=?", USER_ID, pattern);
  if (ex) {
    const exs = parseJSON(ex.examples, [] as GrammarExample[]);
    const merged = [...exs, ...(g.examples || []).filter((e) => !exs.some((x) => x.zh === e.zh))].slice(0, 12);
    run(
      `UPDATE grammar SET examples=?, explanation_ko=COALESCE(NULLIF(explanation_ko,''),?), common_mistakes=COALESCE(common_mistakes,?),
       similar=COALESCE(similar,?), professional_usage=COALESCE(professional_usage,?), variants=COALESCE(variants,?), weak=MAX(weak,?) WHERE id=?`,
      JSON.stringify(merged), g.explanation_ko || "", g.common_mistakes || null, g.similar || null, g.professional_usage || null, g.variants || null, g.weak ? 1 : 0, ex.id
    );
    ensureReviewItem("grammar", ex.id as string, "material", g.weak ? 2 : 0);
    return { id: ex.id as string, created: false };
  }
  const id = newId("g_");
  run(
    `INSERT INTO grammar (id,user_id,pattern,explanation_ko,examples,common_mistakes,similar,professional_usage,variants,source_material_id,origin,notes,weak,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, USER_ID, pattern, g.explanation_ko || "", JSON.stringify(g.examples || []), g.common_mistakes || null, g.similar || null,
    g.professional_usage || null, g.variants || null, g.source_material_id || null, g.origin || "manual", g.notes || null, g.weak ? 1 : 0, now()
  );
  ensureReviewItem("grammar", id, g.origin === "conversation" ? "conversation" : "material", g.weak ? 2 : 0);
  return { id, created: true };
}

export function listGrammar(q?: string): Grammar[] {
  const rows = all<Record<string, unknown>>(
    `SELECT g.*, m.title source_title,
      (SELECT COUNT(*) FROM corrections c WHERE c.user_id=g.user_id AND c.rule IS NOT NULL AND instr(c.rule, g.pattern)>0) mistake_count
     FROM grammar g LEFT JOIN materials m ON m.id=g.source_material_id
     WHERE g.user_id=? ${q ? "AND (g.pattern LIKE ? OR g.explanation_ko LIKE ?)" : ""}
     ORDER BY g.weak DESC, mistake_count DESC, g.created_at DESC`,
    USER_ID, ...(q ? [`%${q}%`, `%${q}%`] : [])
  );
  return rows.map((r) => ({ ...(r as unknown as Grammar), examples: parseJSON(r.examples, [] as GrammarExample[]) }));
}

export function updateGrammar(id: string, patch: Partial<Grammar>) {
  const allowed = ["pattern", "explanation_ko", "common_mistakes", "similar", "professional_usage", "variants", "notes", "weak"];
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (k === "examples") {
      sets.push("examples=?");
      vals.push(JSON.stringify(v));
    } else if (allowed.includes(k)) {
      sets.push(`${k}=?`);
      vals.push(v);
    }
  }
  if (sets.length) run(`UPDATE grammar SET ${sets.join(",")} WHERE id=? AND user_id=?`, ...vals, id, USER_ID);
}

export function deleteGrammar(id: string) {
  run("DELETE FROM review_items WHERE user_id=? AND item_type='grammar' AND ref_id=?", USER_ID, id);
  run("DELETE FROM grammar WHERE id=? AND user_id=?", id, USER_ID);
}
