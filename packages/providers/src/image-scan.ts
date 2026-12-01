/**
 * Yuhshi's own image scan (Master Blueprint L26; Yuhshi Image Upload Criteria Framework section 4).
 * Owner rule 2026-12-01: Yuhshi scans every picture itself. This interface is Yuhshi's scan service on its
 * own servers (W5): open, licence-checked models and readers, and child-safety fingerprint matching run by
 * Yuhshi. No implementation may send a picture, or anything taken from it, outside Yuhshi.
 */
export type ImageLabel =
  | 'nudity'
  | 'sexual'
  | 'gore'
  | 'hate-symbol'
  | 'contact-details'
  | 'payment-details'
  | 'sensitive-numbers'
  | 'violence'
  | 'weapons'
  | 'drugs'
  | 'child'
  | 'child-sexual'
  | 'brand'
  | 'copy'
  | 'possible-impersonation'
  | 'uncertain';

export interface ImageScanner {
  readonly name: string;
  /** The model versions behind a decision, recorded with it so it can be explained. */
  readonly versions: Record<string, string>;
  /** Labels found; an empty list means nothing was found. Throws when the scan service is unavailable. */
  scan(bytes: Uint8Array, contentType: string): Promise<ImageLabel[]>;
}

/** Test scanner: answers with whatever the test sets for the next scan, or nothing found. */
export class TestImageScanner implements ImageScanner {
  readonly name = 'test';
  readonly versions = { content: 'test', text: 'test', hashes: 'test' };
  private next: ImageLabel[] | 'down' = [];
  async scan(): Promise<ImageLabel[]> {
    const n = this.next;
    this.next = [];
    if (n === 'down') throw new Error('image scan service unavailable');
    return n;
  }
  set(labels: ImageLabel[] | 'down') {
    this.next = labels;
  }
}
