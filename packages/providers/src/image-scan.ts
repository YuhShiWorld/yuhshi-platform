/**
 * YuhShi's own image scan (Master Blueprint L26; YuhShi Image Upload Criteria Framework section 4).
 * Owner rule 2026-12-01: YuhShi scans every picture itself. This interface is YuhShi's scan service on its
 * own servers (W5): open, licence-checked models and readers, and child-safety fingerprint matching run by
 * YuhShi. No implementation may send a picture, or anything taken from it, outside YuhShi.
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

/** What the scan sees: the bytes as received (for exact fingerprints) and the clean, upright pixels. */
export interface ScanInput {
  original: Uint8Array;
  /** RGBA, 4 bytes a pixel. */
  pixels: { data: Uint8Array; width: number; height: number };
  /** Told how much skin shows, 0 to 1 (registers/meeting.v1.json comfort.modest). Never a reason to refuse. */
  skin?: (share: number) => void;
  /** Where the picture is used and whose it is, for the checks that depend on it (registers/image-scan.v1.json scenes.only, copies). */
  about?: PictureAbout;
  /** One frame of a video: a scene must be clearer there than in a picture, because there are many frames. */
  frame?: boolean;
}

export interface PictureAbout {
  /** profile: someone's own photo. listing: something for sale, or a portfolio. */
  use: 'profile' | 'listing';
  /** The table and id the picture is kept under, and its owner. */
  place: 'profile_photos' | 'market_previews' | 'store_pictures' | 'work_pictures' | 'portfolio_pictures';
  id: string;
  ownerId: string;
}

export interface ImageScanner {
  readonly name: string;
  /** The model versions behind a decision, recorded with it so it can be explained. */
  readonly versions: Record<string, string>;
  /** The labels this scanner can find. Production does not start while a register label is not covered. */
  readonly covers?: readonly ImageLabel[];
  /** Labels found; an empty list means nothing was found. Throws when the scan service is unavailable. */
  scan(input: ScanInput): Promise<ImageLabel[]>;
}

/** Test scanner: answers with whatever the test sets for the next scan, or nothing found. */
export class TestImageScanner implements ImageScanner {
  readonly name = 'test';
  seen = 0;
  readonly versions = { content: 'test', text: 'test', hashes: 'test' };
  private next: ImageLabel[] | 'down' = [];
  async scan(): Promise<ImageLabel[]> {
    this.seen += 1;
    const n = this.next;
    this.next = [];
    if (n === 'down') throw new Error('image scan service unavailable');
    return n;
  }
  set(labels: ImageLabel[] | 'down') {
    this.next = labels;
  }
}
