import { expect, it } from "vitest";
import { plain, withoutControl } from "../text";

it.each([
  ["vue", "vue"],
  ["a\nb", "a\\x0ab"],
  ["\u001B[2K\r✓ fine", "\\x1b[2K\\x0d✓ fine"],
  ["a\u202Eb\u200B", "a\\u{202e}b\\u{200b}"],
])("writes out what is invisible in a value: %j", (value, expected) => {
  expect(plain(value)).toBe(expected);
});

it("leaves colors and lines in the output of a command, and nothing that moves or hides", () => {
  expect(withoutControl("\u001B[31;1mred\u001B[0m\r\nnext\tline")).toBe("\u001B[31;1mred\u001B[0m\nnext\tline");
  expect(withoutControl("\u001B[1A\u001B[2K\u001B[8mhidden\u001B[0;8m\u001B]8;;x\u0007")).not.toContain("\u001B");
});
