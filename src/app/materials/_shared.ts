export const CATEGORY_KO: Record<string, string> = {
  "Recruitment & HR": "채용·HR",
  "Candidate Interviews": "후보자 인터뷰",
  "Business Communication": "비즈니스 커뮤니케이션",
  "AI & Technology": "AI·기술",
  "Machine Vision": "머신비전",
  Manufacturing: "제조",
  "Daily Chinese": "일상 중국어",
  "Private Chinese Lessons": "개인 수업",
};
export const DEFAULT_CATEGORIES = Object.keys(CATEGORY_KO);
export const catLabel = (c: string) => CATEGORY_KO[c] || c;

export const STATUS_KO: Record<string, string> = {
  new: "분석 전",
  analyzing: "분석 중",
  analyzed: "분석 완료",
  learning: "학습 중",
  done: "학습 완료",
  error: "오류",
};

export type MaterialRow = {
  id: string;
  title: string;
  category: string;
  topic: string | null;
  tags: string[];
  difficulty: string | null;
  status: string;
  lesson_date: string | null;
  source_type: string;
  filename: string | null;
  extraction_note: string | null;
  analysis_mode: string | null;
  analysis_summary: string | null;
  sensitive: number;
  created_at: string;
  analyzed_at: string | null;
  counts?: { items: number; vocab: number };
};
