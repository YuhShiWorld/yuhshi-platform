/**
 * A certificate as a file (registers/certificates.v1.json): one A4 page on its side, drawn on this device in YuhShi's own
 * letters, with a QR code of the page where anyone can check it. Everything is drawn; nothing is sent anywhere.
 */
import QR from 'qrcode';
import * as logo from '@yuhshi/brand/svg/logo-light';
import { brand, neutral } from '@yuhshi/tokens';
import { canvasFont } from './save/canvas-font';

const [W, H] = [2339, 1654]; // A4 at 200 dots an inch
const M = 150;
export type CertificateWords = { heading: string; name: string; says: string; what: string; facts: string[]; note: string; check: string; link: string; rtl: boolean };

function picture(svg: string): Promise<HTMLImageElement> {
  return new Promise((ok, no) => {
    const i = new Image();
    i.onload = () => ok(i);
    i.onerror = () => no(new Error('picture'));
    i.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}
/** Words in the middle, on up to `most` lines, smaller until they fit; the next free height comes back. */
function middle(g: CanvasRenderingContext2D, text: string, y: number, weight: number, size: number, most: number): number {
  const room = W - M * 4;
  for (let px = size; ; px -= 6) {
    g.font = canvasFont(weight, px);
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && g.measureText(next).width > room) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
    if (px > 36 && (lines.length > most || lines.some((l) => g.measureText(l).width > room))) continue;
    const step = Math.round(px * 1.25);
    lines.forEach((l, k) => g.fillText(l, W / 2, y + step * (k + 1) - Math.round(px * 0.25)));
    return y + step * lines.length;
  }
}

export async function drawCertificate(c: CertificateWords): Promise<HTMLCanvasElement> {
  const el = document.createElement('canvas');
  el.width = W;
  el.height = H;
  const g = el.getContext('2d');
  if (!g) throw new Error('canvas');
  await document.fonts?.ready;
  g.fillStyle = neutral.white;
  g.fillRect(0, 0, W, H);
  // One line round the page, in YuhShi's three colours.
  const edge = g.createLinearGradient(0, 0, W, H);
  edge.addColorStop(0, brand.human);
  edge.addColorStop(0.5, brand.spirit);
  edge.addColorStop(1, brand.pulse);
  g.strokeStyle = edge;
  g.lineWidth = 10;
  g.beginPath();
  g.roundRect(70, 70, W - 140, H - 140, 48);
  g.stroke();
  const mark = await picture(logo.svg);
  const high = 130;
  const wide = Math.round((high * mark.width) / mark.height);
  g.drawImage(mark, (W - wide) / 2, 170, wide, high);
  g.textAlign = 'center';
  g.direction = c.rtl ? 'rtl' : 'ltr';
  g.fillStyle = neutral.mutedSlate;
  let y = middle(g, c.heading, 350, 600, 54, 1) + 30;
  g.fillStyle = neutral.deepUniverse;
  y = middle(g, c.name, y, 700, 118, 2) + 24;
  g.fillStyle = neutral.mutedSlate;
  y = middle(g, c.says, y, 400, 50, 1) + 24;
  g.fillStyle = neutral.deepUniverse;
  y = middle(g, c.what, y, 700, 76, 2) + 24;
  g.fillStyle = neutral.mutedSlate;
  for (const f of c.facts) y = middle(g, f, y, 400, 46, 1) + 6;
  // The foot: what it is not at the start, how to check it at the end, and the code.
  const size = 230;
  const q = QR.create(c.link, { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  const cell = size / n;
  const x0 = c.rtl ? M : W - M - size;
  const y0 = H - M - size;
  g.fillStyle = neutral.deepUniverse;
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (q.modules.get(k, r)) g.fillRect(Math.round(x0 + k * cell), Math.round(y0 + r * cell), Math.ceil(cell), Math.ceil(cell));
  g.fillStyle = neutral.mutedSlate;
  g.textAlign = c.rtl ? 'right' : 'left';
  const x = c.rtl ? W - M : M;
  g.font = canvasFont(400, 34);
  g.fillText(c.note, x, H - M - 64, W - M * 3 - size);
  g.fillText(c.check, x, H - M - 12, W - M * 3 - size);
  return el;
}

/** The drawn page as a PDF of its own: one picture on one A4 page, with its title. */
export function pdfOf(jpeg: Uint8Array, title: string): Blob {
  const text = new TextEncoder();
  const parts: Uint8Array[] = [];
  const at: number[] = [];
  let size = 0;
  const put = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? text.encode(b) : b;
    parts.push(bytes);
    size += bytes.length;
  };
  const object = (body: string, stream?: Uint8Array) => {
    at.push(size);
    put(`${at.length} 0 obj\n${body}\n`);
    if (stream) {
      put('stream\n');
      put(stream);
      put('\nendstream\n');
    }
    put('endobj\n');
  };
  const named = [...`\uFEFF${title}`].flatMap((ch) => Array.from({ length: ch.length }, (_, k) => ch.charCodeAt(k).toString(16).padStart(4, '0'))).join('');
  const draw = text.encode('q 842 0 0 595 0 0 cm /P Do Q');
  put('%PDF-1.4\n');
  object('<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /DisplayDocTitle true >> >>');
  object('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /XObject << /P 5 0 R >> >> /Contents 4 0 R >>');
  object(`<< /Length ${draw.length} >>`, draw);
  object(`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${H} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`, jpeg);
  object(`<< /Title <${named}> /Producer (YuhShi) >>`);
  const xref = size;
  put(`xref\n0 ${at.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${at.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts as BlobPart[], { type: 'application/pdf' });
}

export async function certificatePdf(c: CertificateWords): Promise<Blob> {
  const el = await drawCertificate(c);
  const jpeg = await new Promise<Blob>((ok, no) => el.toBlob((b) => (b ? ok(b) : no(new Error('picture'))), 'image/jpeg', 0.92));
  return pdfOf(new Uint8Array(await jpeg.arrayBuffer()), `${c.heading}: ${c.name}`.replace(/[\u2066-\u2069]/g, ''));
}
