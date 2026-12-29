const HAN_PATTERN = /\p{Script=Han}/u;

/** 文本里有没有汉字（用于判断是否值得加载拼音库、是否进入拼音层）。 */
export function containsHan(text: string): boolean {
  return HAN_PATTERN.test(text);
}
