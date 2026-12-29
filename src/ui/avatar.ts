/** 首字母占位的底色档数：与 style.css 里 `.card__avatar[data-hue='0'..'7']` 一一对应。 */
export const AVATAR_HUES = 8;

const GRAPHEMES = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;

/**
 * 首字母：标题里第一个字母或数字（跳过 emoji、标点、空格）；一个都没有就用第一个字符。
 * 拉丁字母转大写；汉字原样。
 */
export function firstLetter(text: string): string {
  const graphemes = Array.from(GRAPHEMES.segment(text), (part) => part.segment);
  const letter = graphemes.find((grapheme) => LETTER_OR_DIGIT.test(grapheme));
  return (letter ?? graphemes[0] ?? '').toUpperCase();
}

/** 主机名 → 0..7 的色相档位。FNV-1a 哈希，同一主机名总是同一档。 */
export function hueIndex(hostname: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < hostname.length; i++) {
    hash ^= hostname.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % AVATAR_HUES;
}
