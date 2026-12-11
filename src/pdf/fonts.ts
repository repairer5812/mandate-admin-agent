// PDF용 Pretendard. 부분 글꼴(subset)은 한글이 뷰어에서 빠져 보여 전체 글꼴을 넣는다(2026-12-11 verifier 확인).
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { type PDFDocument, type PDFFont } from "pdf-lib";

const fontDir = new URL("../../assets/fonts/", import.meta.url);
let cache: { regular: Uint8Array; bold: Uint8Array } | undefined;

export async function embedPretendard(pdf: PDFDocument): Promise<{ regular: PDFFont; bold: PDFFont }> {
  cache ??= { regular: readFileSync(new URL("Pretendard-Regular.ttf", fontDir)), bold: readFileSync(new URL("Pretendard-Bold.ttf", fontDir)) };
  pdf.registerFontkit(fontkit);
  return { regular: await pdf.embedFont(cache.regular, { subset: false }), bold: await pdf.embedFont(cache.bold, { subset: false }) };
}

/** 이 글꼴의 하이픈(U+002D)은 PDF에서 뒤에 빈칸이 생겨 같은 모양의 U+2010으로 그린다. */
export const hy = (s: string) => s.replaceAll("-", "‐");

export function kstDate(d: Date): string {
  const k = new Date(d.getTime() + 9 * 3600_000);
  return `${k.getUTCFullYear()}년 ${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일`;
}
