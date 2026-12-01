import { test } from "node:test";
import assert from "node:assert/strict";
import { newCard, review, masteryFrom } from "../src/lib/srs.ts";

test("FSRS: Good pushes due date forward, Again keeps it short", () => {
  const t0 = new Date("2026-01-01T00:00:00Z");
  const c = newCard(t0);
  assert.equal(masteryFrom(c), "new");
  const good = review(c, 3, t0);
  assert.ok(new Date(good.due) > t0);
  assert.equal(good.reps, 1);
  // graduate with successive Good reviews
  let s = good;
  let t = new Date(good.due);
  for (let i = 0; i < 4; i++) {
    s = review(s, 3, t);
    t = new Date(s.due);
  }
  assert.ok(s.stability > good.stability, "stability grows with successful reviews");
  const lapse = review(s, 1, t);
  assert.equal(lapse.lapses, 1);
  assert.ok(new Date(lapse.due).getTime() - t.getTime() < 86400000, "Again schedules within a day");
  assert.equal(masteryFrom(lapse), "learning");
});
