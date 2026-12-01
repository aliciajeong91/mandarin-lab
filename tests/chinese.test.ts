import { test } from "node:test";
import assert from "node:assert/strict";
import { toPinyin, wordPinyin, basicExtract, splitSentences, mistakeKey } from "../src/lib/chinese.ts";

test("polyphonic characters use context-correct readings", () => {
  assert.equal(wordPinyin("银行"), "yínháng");
  assert.equal(wordPinyin("行业"), "hángyè");
  assert.equal(wordPinyin("重要"), "zhòngyào");
  assert.equal(wordPinyin("重新"), "chóngxīn");
});

test("一/不 tone sandhi is applied", () => {
  assert.match(toPinyin("一个"), /yí gè/);
  assert.match(toPinyin("不对"), /bú duì/);
  assert.match(toPinyin("一起"), /yì qǐ/);
});

test("sentence splitting and basic extraction keep source sentences", () => {
  const text = "我们正在招聘视觉算法工程师。候选人需要有深度学习经验！请问您什么时候方便面试？";
  assert.equal(splitSentences(text).length, 3);
  const { vocab, sentences } = basicExtract(text);
  assert.equal(sentences.length, 3);
  assert.ok(vocab.some((v) => v.hanzi === "招聘"));
  const v = vocab.find((v) => v.hanzi === "招聘")!;
  assert.equal(v.pinyin, "zhāopìn");
  assert.ok(text.includes(v.example));
  assert.ok(!vocab.some((v) => v.hanzi === "我们"), "stopwords are excluded");
});

test("mistake keys group recurring errors by rule", () => {
  assert.equal(mistakeKey("我已经吃了饭", "了 위치"), mistakeKey("他昨天来了", "了 위치"));
  assert.notEqual(mistakeKey("a", null), mistakeKey("b", null));
});
