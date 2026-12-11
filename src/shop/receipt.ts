// 모의 주문 영수증 PDF. 실제 결제가 아님을 크게 찍는다.
import { degrees, PDFDocument, rgb } from "pdf-lib";
import { embedPretendard, hy, kstDate } from "../pdf/fonts.js";

export async function receiptPdf(input: { orderNo: string; name: string; sku: string; qty: number; amount: number; shipTo: string; buyer: string; at: Date }): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  const { regular, bold } = await embedPretendard(pdf);
  const page = pdf.addPage([595, 842]);
  const ink = rgb(0.12, 0.12, 0.14);
  const muted = rgb(0.4, 0.4, 0.44);
  page.drawText("한빛마트 (가상)", { x: 60, y: 770, size: 12, font: regular, color: muted });
  page.drawText("주문 영수증", { x: 60, y: 720, size: 30, font: bold, color: ink });
  const rows: [string, string][] = [
    ["주문 번호", input.orderNo],
    ["주문자", input.buyer],
    ["상품", `${input.name} (${input.sku})`],
    ["수량", `${input.qty}개`],
    ["결제 금액", `${input.amount.toLocaleString("ko-KR")}원`],
    ["배송지", input.shipTo],
    ["주문일", kstDate(input.at)],
    ["결제", "모의 결제 (실제 결제 없음)"],
  ];
  let y = 640;
  for (const [k, v] of rows) {
    page.drawText(k, { x: 60, y, size: 13, font: regular, color: muted });
    page.drawText(hy(v), { x: 170, y, size: 13, font: bold, color: ink });
    y -= 32;
  }
  page.drawText("AI 비서가 사용자가 승인한 주문 위임장으로 주문했습니다.", { x: 60, y: y - 30, size: 13, font: regular, color: ink });
  page.drawText("모의 문서", { x: 120, y: 230, size: 110, font: bold, color: rgb(0.8, 0.1, 0.1), opacity: 0.18, rotate: degrees(30) });
  page.drawText("이 문서는 해커톤 시연용 가상 문서이며 실제 거래가 아닙니다.", { x: 60, y: 60, size: 10, font: regular, color: muted });
  pdf.setTitle(`주문 영수증 (모의) ${input.orderNo}`);
  return pdf.save();
}
