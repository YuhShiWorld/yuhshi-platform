import type { ImageLabel, ImageScanner, ScanInput } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';
import { contentLabels } from './content';
import type { FingerprintStore, ListedFingerprint } from './fingerprints';
import { contentBox, fingerprints, matchLists, pdq } from './fingerprints';
import { readTextLabels } from './text';

const svc = imageScan;
const LIST_LABEL = Object.fromEntries(Object.entries(svc.fingerprints.lists).map(([k, v]) => [k, v.label])) as Record<string, ImageLabel>;

/**
 * YuhShi's image scan service (Master Blueprint L26, W5). Runs every check the register lists, in its order,
 * on YuhShi's own server: fingerprint lists first (a match stops everything else), then brand copies, then
 * content and hidden text together. Throws when a check cannot run, so the picture waits as Checking and is
 * never shown unchecked.
 */
export class YuhshiImageScanner implements ImageScanner {
  readonly name = 'yuhshi';
  readonly versions = {
    content: svc.content.model,
    text: svc.text.reader,
    hashes: `PDQ (pdq-wasm 0.3.9), MD5, SHA-1; distance ${svc.fingerprints.pdqMaxDistance}`,
    register: `photos.v${photos.version}, image-scan.v${imageScan.version}`,
  };
  readonly covers = [...new Set([...svc.content.covers, ...svc.text.covers, 'child-sexual', 'brand'] as ImageLabel[])];
  private readonly brand: ListedFingerprint[];

  constructor(private readonly store: FingerprintStore) {
    this.brand = (svc.brand.fingerprints as readonly string[]).map((value) => ({ list: 'yuhshi-brand', kind: 'pdq' as const, value }));
  }

  async scan(input: ScanInput): Promise<ImageLabel[]> {
    const fp = await fingerprints(input.original, input.pixels);
    const listed = await matchLists(fp, this.store, svc.fingerprints);
    if (listed) return [LIST_LABEL[listed.list] ?? 'child-sexual'];
    const labels = new Set<ImageLabel>();
    // Brand copies are compared on the drawn part, so size, position and a plain background don't hide them.
    const drawn = await pdq(contentBox(input.pixels));
    const brandFp = { md5: '', sha1: '', pdq: drawn.hash, pdqQuality: drawn.quality };
    if (await matchLists(brandFp, { exact: async () => [], pdqEntries: async () => [] }, { pdqMaxDistance: svc.brand.pdqMaxDistance, pdqMinQuality: svc.fingerprints.pdqMinQuality }, this.brand)) labels.add('brand');
    const [content, text] = await Promise.all([contentLabels(input.pixels, input.skin), readTextLabels(input.pixels)]);
    for (const l of [...content, ...text]) labels.add(l);
    return [...labels];
  }
}

/** Labels the register still waits for a model or list to cover. Production does not start while any is missing. */
export function scanAwaiting(scanner: { covers?: readonly ImageLabel[] }): string[] {
  const covered = new Set(scanner.covers ?? []);
  return Object.keys(photos.checks.labels).filter((l) => !covered.has(l as ImageLabel));
}
