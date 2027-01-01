/**
 * Text
 *
 * Names, versions and messages come from files and servers anyone can write. In a terminal they could hide a warning or
 * add a line of their own right before a question.
 *
 * @module utils/text
 */

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const show = (character: string): string => {
  const code = character.codePointAt(0)!.toString(16);
  return code.length < 3 ? `\\x${code.padStart(2, "0")}` : `\\u{${code}}`;
};

/**
 * One value from elsewhere on one line, with everything invisible written out
 */
export function plain(value: string): string {
  return value.replace(INVISIBLE, show);
}

/** Colors and weight, as chalk, scfw and npm write them; not hidden text (8) */
const COLOR = /^\[(?:(?:[0-79]|[1-4]\d|9[0-7]|10[0-7])?(?:;(?:[0-79]|[1-4]\d|9[0-7]|10[0-7]))*)m/;

/** Longer than any color, and short enough to look at again and again */
const MAX_COLOR = 32;

/**
 * Text of several lines with colors, such as the output of a command. Codes that move the cursor or erase are written out.
 */
export function withoutControl(text: string): string {
  const lines = text.replaceAll("\r\n", "\n");
  return lines.replace(INVISIBLE, (character, at: number) =>
    character === "\n" || character === "\t" || (character === "\u001B" && COLOR.test(lines.slice(at + 1, at + 1 + MAX_COLOR))) ? character : show(character));
}
