// 모의 증명서 PDF. 모든 쪽에 "모의 문서"를 크게 찍어 실제 서류로 쓸 수 없게 한다.
import { readFileSync } from "node:fs";
import fontkit from "@pdf-lib/fontkit";
import { degrees, PDFDocument, rgb } from "pdf-lib";
import { DOCS, type DocType } from "../core/types.js";

const fontDir = new URL("../../assets/fonts/", import.meta.url);
let fonts: { regular: Uint8Array; bold: Uint8Array } | undefined;

function loadFonts() {
  fonts ??= {
    regular: readFileSync(new URL("Pretendard-Regular.ttf", fontDir)),
    bold: readFileSync(new URL("Pretendard-Bold.ttf", fontDir)),
  };
  return fonts;
}

/** 이 글꼴의 하이픈(U+002D)은 PDF에서 뒤에 빈칸이 생겨 같은 모양의 U+2010으로 그린다. */
const hy = (s: string) => s.replaceAll("-", "\u2010");

function kstDate(d: Date): string {
  const k = new Date(d.getTime() + 9 * 3600_000);
  return `${k.getUTCFullYear()}년 ${k.getUTCMonth() + 1}월 ${k.getUTCDate()}일`;
}

export async function certificatePdf(input: {
  doc: DocType;
  receipt: string;
  issuedAt: Date;
  student: { name: string; studentNo: string; program: string };
}): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  const f = loadFonts();
  // 부분 글꼴(subset)은 Pretendard 한글이 뷰어에서 빠져 보여 전체 글꼴을 넣는다(2026-12-11 verifier 확인).
  const regular = await pdf.embedFont(f.regular, { subset: false });
  const bold = await pdf.embedFont(f.bold, { subset: false });
  const page = pdf.addPage([595, 842]);
  const ink = rgb(0.12, 0.12, 0.14);
  const muted = rgb(0.4, 0.4, 0.44);
  const title = DOCS[input.doc];

  page.drawText("한빛대학교 대학원 (가상)", { x: 60, y: 770, size: 12, font: regular, color: muted });
  page.drawText(title, { x: 60, y: 720, size: 30, font: bold, color: ink });
  const rows: [string, string][] = [
    ["성명", input.student.name],
    ["학번", input.student.studentNo],
    ["과정", input.student.program],
    ["학적 상태", input.doc === "enrollment" ? "재학" : "성적 첨부(모의)"],
    ["발급 번호", input.receipt],
    ["발급일", kstDate(input.issuedAt)],
  ];
  let y = 640;
  for (const [k, v] of rows) {
    page.drawText(k, { x: 60, y, size: 13, font: regular, color: muted });
    page.drawText(hy(v), { x: 170, y, size: 13, font: bold, color: ink });
    y -= 32;
  }
  page.drawText("위 사실을 증명합니다.", { x: 60, y: y - 30, size: 14, font: regular, color: ink });
  page.drawText("모의 학사 창구 (위임장 행정 비서 데모)", { x: 60, y: y - 70, size: 12, font: regular, color: muted });
  page.drawText("모의 문서", { x: 120, y: 260, size: 110, font: bold, color: rgb(0.8, 0.1, 0.1), opacity: 0.18, rotate: degrees(30) });
  page.drawText("이 문서는 해커톤 시연용 가상 문서이며 어떤 기관에도 제출할 수 없습니다.", { x: 60, y: 60, size: 10, font: regular, color: muted });
  pdf.setTitle(`${title} (모의) ${input.receipt}`);
  pdf.setCreator("mandate-admin-agent mock counter");
  return pdf.save();
}
