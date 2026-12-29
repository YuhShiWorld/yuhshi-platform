import { languages } from '@yuhshi/registers';

/**
 * The languages people choose from: all 122 of the shared CruxOmni list (121 codes; Norwegian is served by Bokmål), never
 * a short list of our own (owner, 2026-12-10: "All 122 languages … should be listed where applicable").
 */
export const LANGUAGE_CODES: readonly string[] = languages.map((l) => l.code);
