import { pinyin } from "pinyin-pro";

/**
 * Mandarin text utilities. Runs locally (no API):
 *  - pinyin-pro gives context-aware readings for polyphonic characters (银行 yínháng / 行业 hángyè)
 *    and, with toneSandhi, applies 一/不 sandhi (一个 yí gè, 不对 bú duì). Third-tone sandhi (你好 → ní hǎo
 *    in speech) is NOT written in standard pinyin, so we keep the dictionary tones and explain in the UI.
 *  - Intl.Segmenter (ICU) provides Chinese word segmentation.
 */

const HAN = /\p{Script=Han}/u;
export const hasHan = (s: string) => HAN.test(s);

export function toPinyin(text: string): string {
  if (!text) return "";
  return pinyin(text, { toneSandhi: true, nonZh: "consecutive" })
    .replace(/\s+([，。！？、；：,.!?;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Pinyin for a single word written as one unit (e.g. 招聘 → zhāopìn). */
export function wordPinyin(word: string): string {
  return pinyin(word, { toneSandhi: true, type: "array" }).join("");
}

export function segmentWords(text: string): string[] {
  const seg = new Intl.Segmenter("zh-Hans", { granularity: "word" });
  return [...seg.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);
}

export function splitSentences(text: string): string[] {
  return text
    .replace(/\r/g, "")
    .split(/(?<=[。！？!?；;])|\n+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 1);
}

// Extremely common function words that are never worth a flashcard for an HSK 4–5 learner.
const STOP = new Set(
  "的 了 是 在 我 你 他 她 它 我们 你们 他们 这 那 这个 那个 一个 有 和 也 就 都 不 很 吗 呢 吧 啊 着 过 会 能 要 去 来 说 对 到 把 被 让 给 还 又 但 但是 所以 因为 如果 可以 没有 什么 怎么 一 二 三 个 们 上 下 里 中 时候 现在 已经 自己 这样 那样 一下 一些 比较 还是 或者 然后 而且 就是 可能 应该 需要 觉得 知道 问题 时间 东西 一起 非常 真的 好 多 大 小 人 年 月 日 号 点 做 看 想 用 等".split(
    " "
  )
);

export type BasicVocab = { hanzi: string; pinyin: string; count: number; example: string };

/**
 * Non-AI extraction: segment, count, keep multi-character Han words that are not stopwords,
 * attach the first source sentence as the example. Meanings are left blank for the user / AI to fill.
 */
export function basicExtract(text: string, limit = 60): { vocab: BasicVocab[]; sentences: string[] } {
  const sentences = splitSentences(text).filter(hasHan);
  const counts = new Map<string, { count: number; example: string }>();
  for (const s of sentences) {
    for (const w of segmentWords(s)) {
      if (w.length < 2 || !/^\p{Script=Han}+$/u.test(w) || STOP.has(w)) continue;
      const c = counts.get(w);
      if (c) c.count++;
      else counts.set(w, { count: 1, example: s });
    }
  }
  const vocab = [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[0].length - a[0].length)
    .slice(0, limit)
    .map(([hanzi, v]) => ({ hanzi, pinyin: wordPinyin(hanzi), count: v.count, example: v.example }));
  return { vocab, sentences };
}

/** Normalized key so the same mistake across sessions can be detected as recurring. */
export function mistakeKey(corrected: string, rule?: string | null): string {
  const r = (rule || "").replace(/\s+/g, "").toLowerCase();
  if (r) return "rule:" + r.slice(0, 60);
  return "zh:" + corrected.replace(/[\s，。！？,.!?]/g, "").slice(0, 40);
}

export const TONE_NOTE_KO =
  "표기는 사전 성조 기준입니다. 一/不 성조 변화는 반영되며, 3성+3성 연속(예: 你好 → 실제 발음 ní hǎo)은 표기를 바꾸지 않고 말할 때 앞 음절을 2성으로 발음합니다.";
