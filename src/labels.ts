import { PDFDocument, StandardFonts, degrees } from "pdf-lib";
import { Env, storeMode } from "./env";

type LabelRow = { id: number; books: number; label_key: string | null };

export async function letterPdf(env: Env, rows: LabelRow[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const test = storeMode(env) === "test";
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row.label_key) throw new Error("Select only orders with purchased labels.");
    const object = await env.LABELS.get(row.label_key);
    if (!object) throw new Error("Select only orders with purchased labels.");
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes[0] !== 0x89 || bytes[1] !== 0x50 || bytes[2] !== 0x4e || bytes[3] !== 0x47) {
      throw new Error("Expected a PNG shipping label.");
    }
    const image = await doc.embedPng(bytes);
    const slot = i % 2;
    const page = slot === 0 ? doc.addPage([612, 792]) : doc.getPage(doc.getPageCount() - 1);
    const top = 55 + slot * 396;
    const boxBottom = 792 - (top + 288);
    const caption = `Order #${row.id}   /   Qty ${row.books}${test ? "   /   TEST ONLY" : ""}`;
    page.drawText(caption, { x: 90, y: 792 - (top - 12), size: 10, font });
    if (image.height > image.width) {
      // pdf-lib rotates around the lower-left corner, so the pivot sits on the box's right edge.
      page.drawImage(image, {
        x: 522,
        y: boxBottom,
        width: 288,
        height: 432,
        rotate: degrees(90),
      });
    } else {
      page.drawImage(image, { x: 90, y: boxBottom, width: 432, height: 288 });
    }
  }
  return doc.save();
}
