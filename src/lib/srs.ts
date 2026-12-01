import { fsrs, generatorParameters, createEmptyCard, Rating, type Card, type Grade } from "ts-fsrs";

/**
 * Spaced repetition using FSRS (Free Spaced Repetition Scheduler, open-spaced-repetition/ts-fsrs).
 * Default parameters with request_retention 0.9 and fuzzing on; each review stores a log row.
 */
const scheduler = fsrs(generatorParameters({ request_retention: 0.9, enable_fuzz: true, maximum_interval: 365 }));

export type StoredCard = {
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: number;
  last_review: string | null;
};

export function newCard(at = new Date()): StoredCard {
  return toStored(createEmptyCard(at));
}

function toStored(c: Card): StoredCard {
  return {
    due: c.due.toISOString(),
    stability: c.stability,
    difficulty: c.difficulty,
    elapsed_days: c.elapsed_days,
    scheduled_days: c.scheduled_days,
    learning_steps: c.learning_steps,
    reps: c.reps,
    lapses: c.lapses,
    state: c.state,
    last_review: c.last_review ? c.last_review.toISOString() : null,
  };
}

function fromStored(s: StoredCard): Card {
  return {
    due: new Date(s.due),
    stability: s.stability,
    difficulty: s.difficulty,
    elapsed_days: s.elapsed_days,
    scheduled_days: s.scheduled_days,
    learning_steps: s.learning_steps,
    reps: s.reps,
    lapses: s.lapses,
    state: s.state,
    last_review: s.last_review ? new Date(s.last_review) : undefined,
  } as Card;
}

export function review(s: StoredCard, rating: 1 | 2 | 3 | 4, at = new Date()): StoredCard {
  const r = scheduler.next(fromStored(s), at, rating as Grade);
  return toStored(r.card);
}

/** Preview intervals for the four buttons (shown on the review screen). */
export function previewIntervals(s: StoredCard, at = new Date()): Record<1 | 2 | 3 | 4, string> {
  const out = {} as Record<1 | 2 | 3 | 4, string>;
  for (const g of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy] as const) {
    const due = scheduler.next(fromStored(s), at, g as Grade).card.due;
    out[g as 1 | 2 | 3 | 4] = humanInterval(due.getTime() - at.getTime());
  }
  return out;
}

export function humanInterval(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${Math.max(1, m)}분`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}시간`;
  const d = Math.round(h / 24);
  if (d < 31) return `${d}일`;
  return `${Math.round(d / 30)}개월`;
}

/** Map FSRS state to the 5 user-facing mastery levels. Derived from real review data only. */
export function masteryFrom(s: Pick<StoredCard, "state" | "stability" | "reps" | "lapses">): string {
  if (s.reps === 0) return "new";
  if (s.state === 1 || s.state === 3) return "learning"; // Learning / Relearning
  if (s.stability < 7) return "familiar";
  if (s.stability < 30) return "confident";
  return "mastered";
}

export const MASTERY_LABEL: Record<string, string> = {
  new: "새 단어",
  learning: "학습 중",
  familiar: "익숙함",
  confident: "자신 있음",
  mastered: "완전 습득",
};
