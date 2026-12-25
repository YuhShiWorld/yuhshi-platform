import { publicFetch } from './addresses';

/** YuhShi on basic phones (registers/basic-phone.v1.json): each country's code to dial and numbers to text or call. */
export type BasicPlace = { country: string; ways: { way: 'dial' | 'text' | 'call'; number: string; cost: 'free' | 'usual' }[] };
export const basicPlaces = () => publicFetch<{ places: BasicPlace[] }>('/v1/public/basic-phones');
