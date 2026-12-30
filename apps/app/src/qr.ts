import QR from 'qrcode';

/** The squares of a QR code (qrcode, MIT): how many along one side, and which are dark. One way for screens and saved videos. */
export function qrCells(value: string): { n: number; on: Array<[number, number]> } {
  const q = QR.create(value, { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  const on: Array<[number, number]> = [];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(x, y)) on.push([x, y]);
  return { n, on };
}
