import { platform } from '../platform';

/** Where a culture lens, YuhGift or pattern that people can use has its picture. */
export const lensArtUri = (id: string) => `${platform.apiBase}/v1/lenses/${id}/art`;
