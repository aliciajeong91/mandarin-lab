import JSZip from "jszip";
import { generateJSON, requireLlm, type LlmImage } from "./providers/llm";
import { transcribe } from "./providers/speech";
import { z } from "zod";

export type Extracted = { text: string; sourceType: string; note?: string };

const ext = (name: string) => name.toLowerCase().split(".").pop() || "";

/**
 * Extract plain text from an uploaded file. Local parsers for PDF/DOCX/PPTX/TXT.
 * Images (OCR) and audio (transcription) require an external provider + user consent;
 * when unavailable we save the file and return a clear note instead of fake text.
 */
export async function extractText(buf: Buffer, filename: string, mime: string): Promise<Extracted> {
  const e = ext(filename);
  if (e === "txt" || e === "md" || e === "csv" || e === "tsv" || mime.startsWith("text/"))
    return { text: decodeText(buf), sourceType: "txt" };
  if (e === "pdf" || mime === "application/pdf") {
    const { extractText: pdfText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await pdfText(pdf, { mergePages: false });
    const joined = (text as string[]).join("\n\n").trim();
    return {
      text: joined,
      sourceType: "pdf",
      note: joined ? undefined : "PDF에서 텍스트를 찾지 못했습니다(스캔 이미지 PDF일 수 있음). 페이지를 이미지로 올리면 OCR을 사용할 수 있습니다.",
    };
  }
  if (e === "docx") {
    const mammoth = await import("mammoth");
    const r = await mammoth.extractRawText({ buffer: buf });
    return { text: r.value.trim(), sourceType: "docx" };
  }
  if (e === "pptx") return { text: await pptxText(buf), sourceType: "pptx" };
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(e) || mime.startsWith("image/")) {
    try {
      requireLlm();
    } catch (err) {
      return { text: "", sourceType: "image", note: `이미지는 저장되었지만 OCR을 실행하지 않았습니다: ${(err as Error).message}` };
    }
    const mediaType = (mime.startsWith("image/") ? mime : `image/${e === "jpg" ? "jpeg" : e}`) as LlmImage["mediaType"];
    const r = await generateJSON({
      operation: "ocr",
      system: "You are an OCR engine for Chinese/Korean/English learning materials. Transcribe text exactly as shown, preserving line breaks. Do not translate or add anything.",
      prompt: "Transcribe all text in this image.",
      schema: z.object({ text: z.string() }),
      images: [{ mediaType, base64: buf.toString("base64") }],
      maxTokens: 8000,
      effort: "low",
    });
    return { text: r.text.trim(), sourceType: "image", note: "Claude Vision OCR로 추출한 텍스트입니다. 원본과 대조해 확인하세요." };
  }
  if (["mp3", "m4a", "wav", "webm", "ogg", "aac", "mp4"].includes(e) || mime.startsWith("audio/")) {
    try {
      const text = await transcribe(buf, filename);
      return { text, sourceType: "audio", note: "자동 받아쓰기 결과입니다. 오류가 있을 수 있으니 확인 후 수정하세요." };
    } catch (err) {
      return { text: "", sourceType: "audio", note: `오디오는 저장되었지만 받아쓰기를 실행하지 않았습니다: ${(err as Error).message}` };
    }
  }
  if (e === "doc" || e === "ppt") throw Object.assign(new Error("구형 .doc/.ppt 형식은 지원하지 않습니다. .docx/.pptx 또는 PDF로 저장해 올려주세요."), { status: 415 });
  throw Object.assign(new Error(`지원하지 않는 파일 형식입니다: .${e}`), { status: 415 });
}

function decodeText(buf: Buffer) {
  const s = buf.toString("utf8");
  if (s.includes("�")) {
    try {
      return new TextDecoder("gbk").decode(buf);
    } catch {
      /* fall through */
    }
  }
  return s.replace(/^﻿/, "");
}

async function pptxText(buf: Buffer): Promise<string> {
  const zip = await JSZip.loadAsync(buf);
  const slides = Object.keys(zip.files)
    .filter((f) => /^ppt\/(slides\/slide|notesSlides\/notesSlide)\d+\.xml$/.test(f))
    .sort((a, b) => num(a) - num(b) || a.localeCompare(b));
  const out: string[] = [];
  for (const f of slides) {
    const xml = await zip.files[f].async("string");
    const paras = xml.split(/<\/a:p>/).map((p) => [...p.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => unxml(m[1])).join(""));
    const t = paras.filter(Boolean).join("\n");
    if (t) out.push((f.includes("notes") ? "[노트] " : `[슬라이드 ${num(f)}] `) + "\n" + t);
  }
  return out.join("\n\n");
}
const num = (s: string) => Number(s.match(/(\d+)\.xml$/)?.[1] || 0);
const unxml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
