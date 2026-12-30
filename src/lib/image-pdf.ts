/**
 * 把幾張 JPEG 包成一份 PDF（一張圖一頁、圖鋪滿整頁）。純函式、沒有相依套件，瀏覽器與 node 都能跑。
 *
 * 給「畫面上那張圖就是存檔那張圖」的工具用（授權書）：PDF 裡放的就是同一張 canvas 轉出來的 JPEG，
 * 不另外排一份版。JPEG 直接以 DCTDecode 嵌進去，不重新壓縮。
 *
 * ⚠️ 只收一般的 RGB／灰階 JPEG（canvas.toBlob("image/jpeg") 出來的就是）；CMYK 的不行。
 */

export type PdfImagePage = {
  jpeg: Uint8Array;
  /** 圖的像素尺寸 */
  widthPx: number;
  heightPx: number;
  /** 這一頁的紙張尺寸（mm） */
  widthMm: number;
  heightMm: number;
};

const MM_TO_PT = 72 / 25.4;

function ascii(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

/** JPEG 的色彩分量數（1＝灰階、3＝RGB）；讀不出來回 3。 */
export function jpegComponents(jpeg: Uint8Array): number {
  let i = 2;
  while (i + 9 < jpeg.length) {
    if (jpeg[i] !== 0xff) return 3;
    const marker = jpeg[i + 1];
    const len = (jpeg[i + 2] << 8) | jpeg[i + 3];
    // SOF0～SOF15（扣掉 DHT 0xC4、JPG 0xC8、DAC 0xCC）
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return jpeg[i + 9] || 3;
    i += 2 + len;
  }
  return 3;
}

export function buildImagePdf(pages: PdfImagePage[]): Uint8Array {
  if (pages.length === 0) throw new Error("no pages");
  const chunks: Uint8Array[] = [];
  const offsets: number[] = []; // offsets[n]＝第 n 號物件的位置（n 從 1 起）
  let pos = 0;
  const push = (b: Uint8Array) => {
    chunks.push(b);
    pos += b.length;
  };
  const obj = (n: number, head: string, stream?: Uint8Array) => {
    offsets[n] = pos;
    push(ascii(`${n} 0 obj\n${head}\n`));
    if (stream) {
      push(ascii("stream\n"));
      push(stream);
      push(ascii("\nendstream\n"));
    }
    push(ascii("endobj\n"));
  };
  const num = (v: number) => String(Math.round(v * 100) / 100);

  // %PDF 後面那一行放四個高位元組，告訴工具這是二進位檔
  push(new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a, 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  // 1＝Catalog、2＝Pages；每一頁三個物件：頁（3+3i）、內容（4+3i）、圖（5+3i）
  const kids = pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${kids}] >>`);
  pages.forEach((p, i) => {
    const pageNo = 3 + i * 3;
    const w = p.widthMm * MM_TO_PT;
    const h = p.heightMm * MM_TO_PT;
    const content = ascii(`q ${num(w)} 0 0 ${num(h)} 0 0 cm /Im0 Do Q`);
    obj(
      pageNo,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(w)} ${num(h)}] /Resources << /XObject << /Im0 ${pageNo + 2} 0 R >> >> /Contents ${pageNo + 1} 0 R >>`,
    );
    obj(pageNo + 1, `<< /Length ${content.length} >>`, content);
    const space = jpegComponents(p.jpeg) === 1 ? "/DeviceGray" : "/DeviceRGB";
    obj(
      pageNo + 2,
      `<< /Type /XObject /Subtype /Image /Width ${p.widthPx} /Height ${p.heightPx} /ColorSpace ${space} /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>`,
      p.jpeg,
    );
  });

  const count = 2 + pages.length * 3;
  const xref = pos;
  let table = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (let n = 1; n <= count; n++) table += `${String(offsets[n]).padStart(10, "0")} 00000 n \n`;
  push(ascii(`${table}trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));

  const out = new Uint8Array(pos);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}
