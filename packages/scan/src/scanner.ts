import type { ImageLabel, ImageScanner, ScanInput } from '@yuhshi/providers';
import { photos } from '@yuhshi/registers';
import { imageScan } from '@yuhshi/registers/scan';
import { contentLabels } from './content';
import type { FingerprintStore, ListedFingerprint, PrintStore } from './fingerprints';
import { contentBox, fingerprints, matchLists, pdq } from './fingerprints';
import { sceneLabels } from './scenes';
import { readTextLabels } from './text';

const svc = imageScan;
const LIST_LABEL = Object.fromEntries(Object.entries(svc.fingerprints.lists).map(([k, v]) => [k, v.label])) as Record<string, ImageLabel>;

/**
 * YuhShi's image scan service (Master Blueprint L26, W5). Runs every check the register lists, in its order,
 * on YuhShi's own server: fingerprint lists first (a match stops everything else), then brand copies, then
 * content, what the picture shows and hidden text together, and copies of someone else's picture last. Throws when a
 * check cannot run, so the picture waits as Checking and is never shown unchecked.
 */
export class YuhshiImageScanner implements ImageScanner {
  readonly name = 'yuhshi';
  readonly versions = {
    content: svc.content.model,
    text: svc.text.reader,
    scenes: svc.scenes.model,
    hashes: `PDQ (pdq-wasm 0.3.9), MD5, SHA-1; distance ${svc.fingerprints.pdqMaxDistance}`,
    register: `photos.v${photos.version}, image-scan.v${imageScan.version}`,
  };
  readonly covers: ImageLabel[];
  private readonly brand: ListedFingerprint[];

  /** Without it nothing is compared with other people's pictures, and those labels are not covered. */
  private readonly prints: PrintStore | undefined;

  constructor(private readonly store: FingerprintStore) {
    this.prints = store.prints;
    this.covers = [...new Set([...svc.content.covers, ...svc.text.covers, ...Object.keys(svc.scenes.at), 'child-sexual', 'brand', ...(this.prints ? Object.values(svc.copies.uses) : [])] as ImageLabel[])];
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
    const [content, text, scenes] = await Promise.all([contentLabels(input.pixels, input.skin), readTextLabels(input.pixels), sceneLabels(input.pixels, { ...(input.about ? { use: input.about.use } : {}), ...(input.frame ? { frame: true } : {}) })]);
    for (const l of [...content, ...text, ...scenes]) labels.add(l);
    if (input.about && this.prints && fp.pdqQuality >= svc.copies.pdqMinQuality) {
      if (await this.prints.copied(input.about, fp.pdq)) labels.add(svc.copies.uses[input.about.use] as ImageLabel);
      // Only a picture nobody has to look at is remembered: it is the one people will see.
      if (!labels.size) await this.prints.keep(input.about, fp.pdq);
    }
    return [...labels];
  }
}

/**
 * Labels no model or list covers yet, and those whose check was never tried on the real thing (registers/image-scan.v1.json
 * scenes.unproven). Production does not start while there are any.
 */
export function scanAwaiting(scanner: { covers?: readonly ImageLabel[] }): string[] {
  const covered = new Set(scanner.covers ?? []);
  return Object.keys(photos.checks.labels).filter((l) => !covered.has(l as ImageLabel) || l in svc.scenes.unproven);
}
