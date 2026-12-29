/** Exhibitions on yuhshi.com (registers/exhibitions.v1.json onSite): only while the curator and every maker want them here. */
import { cache } from 'react';
import { siteFolder } from '@yuhshi/registers';
import { publicFetch } from './addresses';

type Shot = { id: string; width: number; height: number };
type By = { username: string | null };
export type ShowLine = { id: string; title: string; closes: string | null; at: string; by: By; cover: Shot };
export type PublicShow = { id: string; title: string; about: string; closes: string | null; by: By; works: Array<{ id: string; title: string; about: string; part: string; year: number | null; label: string; pictures: Shot[]; by: By }> };
/** The address carries the code in small letters; YuhShi's server knows it as exb_ and capitals. */
export const codeOf = (id: string) => id.replace(/^exb_/, '').toLowerCase();
export const idOf = (code: string) => (/^[0-9a-z]{10,40}$/.test(code) ? `exb_${code.toUpperCase()}` : null);
export const showPathOf = (id: string, lang: string) => `${siteFolder(lang)}/exhibitions/${codeOf(id)}`;
export const showList = () => publicFetch<{ items: ShowLine[] }>('/v1/public/exhibitions');
export const showOne = cache((id: string) => publicFetch<{ exhibition: PublicShow }>(`/v1/public/exhibitions/${id}`));
export const pictureOf = (id: string, shot: string, width: 640 | 1280) => `/api/exhibitions/${codeOf(id)}/${shot}?w=${width}`;
