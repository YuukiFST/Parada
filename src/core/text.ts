/** Text helpers shared by the network builder (scripts/) and the UI. Pure. */

const SMALL_WORDS = new Set([
  'x',
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'na',
  'no',
  'nas',
  'nos',
  'a',
  'o',
  'com',
]);
/** Tokens kept upper case when title-casing all-caps upstream text. */
const ACRONYMS = new Set([
  'VG',
  'CBÁ',
  'CBA',
  'MT',
  'BR',
  'UFMT',
  'CPA',
  'UPA',
  'IFMT',
  'UNIC',
  'SESC',
  'SENAI',
  'INSS',
  'TJ',
  'TRE',
  'TRT',
  'AL',
  'ALMT',
  'PM',
  'HC',
  'II',
  'III',
  'IV',
  'VI',
  'VII',
  'VIII',
  'IX',
  'XI',
  'XII',
  'BRT',
  'VLT',
  'SP',
  'DETRAN',
  'CEFET',
  'CIC',
  'CTA',
  'ETE',
  'PSF',
  'UBS',
  'CRAS',
  'COHAB',
]);

/** Title-case an ALL-CAPS phrase, keeping known acronyms and lowering Portuguese particles. */
export function titleCase(s: string): string {
  let first = true;
  return s
    .toLowerCase()
    .split(/(\s+|[-/(),.])/)
    .map((tok) => {
      if (!/\p{L}/u.test(tok)) {
        if (/\S/.test(tok)) first = false;
        return tok;
      }
      const upper = tok.toUpperCase();
      let out: string;
      if (ACRONYMS.has(upper)) out = upper;
      else if (!first && SMALL_WORDS.has(tok)) out = tok;
      else out = tok.charAt(0).toUpperCase() + tok.slice(1);
      first = false;
      return out;
    })
    .join('');
}

/** Display form of upstream text: title-cased when it is (mostly) ALL CAPS, untouched otherwise. */
export function displayText(s: string): string {
  const lower = s.match(/\p{Ll}/gu)?.length ?? 0;
  const upper = s.match(/\p{Lu}/gu)?.length ?? 0;
  const out = upper > 3 * lower ? titleCase(s) : s;
  return out.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').replace(/\s+/g, ' ').trim();
}
