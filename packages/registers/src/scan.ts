// Yuhshi's image scan service (Master Blueprint L26, W5): models, readers, thresholds, fingerprint lists and
// brand fingerprints. Its own entry point, read only by the server, so none of it is in the app's download.
import scan from '../../../registers/image-scan.v1.json';

export const imageScan = scan;
