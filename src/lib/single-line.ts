// For the one-line fields of the public forms (names, preferred airline). A form's <input> cannot produce these characters, but a request sent straight to the
// server can: a line break in a name would start new lines in the plain-text staff e-mail (text that reads like the e-mail's own "IP Address:" or "Submitted:"
// rows), and a bidirectional override can make a line display in a different order than it was written. Each run becomes one space; every other character,
// including the joiners some scripts need (U+200C, U+200D) and the plain direction marks (U+200E, U+200F), is kept as typed.
//
// Control characters (CR, LF, tab, NUL, ...), the Unicode line and paragraph separators, and the bidirectional embeddings, overrides and isolates.
const NOT_IN_ONE_LINE = /[\p{Cc}\p{Zl}\p{Zp}\u202A-\u202E\u2066-\u2069]+/gu;

export function singleLine(value: string): string {
  return value.replace(NOT_IN_ONE_LINE, " ");
}
