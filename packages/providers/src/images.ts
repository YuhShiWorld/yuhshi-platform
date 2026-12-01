/**
 * Image safety (Master Blueprint L26): every profile and cover photo is checked before anyone else sees it.
 * The partner answers only with labels from registers/photos.v1.json; it never keeps the picture, never
 * recognises faces and never estimates age for Yuhshi.
 */
export type ImageLabel =
  | 'nudity'
  | 'sexual'
  | 'gore'
  | 'hate-symbol'
  | 'contact-details'
  | 'payment-details'
  | 'violence'
  | 'child'
  | 'possible-impersonation'
  | 'uncertain';

export interface ImageSafetyProvider {
  readonly name: string;
  /** Labels found in the picture; an empty list means nothing was found. Throws when the partner is down. */
  check(bytes: Uint8Array, contentType: string): Promise<ImageLabel[]>;
}

/** Test partner: answers with whatever the test sets for the next check, or nothing found. */
export class TestImageSafetyProvider implements ImageSafetyProvider {
  readonly name = 'test';
  private next: ImageLabel[] | 'down' = [];
  async check(): Promise<ImageLabel[]> {
    const n = this.next;
    this.next = [];
    if (n === 'down') throw new Error('image safety partner unavailable');
    return n;
  }
  set(labels: ImageLabel[] | 'down') {
    this.next = labels;
  }
}
