// Folds text for airport search matching, so that what a visitor can type on a plain keyboard finds the name as the dataset writes it ("sao paulo" finds
// "São Paulo", "dusseldorf" finds "Düsseldorf", "lodz" finds "Łódź") and the other way round. Used for COMPARING only: what is shown and what is submitted
// stay exactly as the dataset has them.

// Letters that Unicode decomposition (NFD) does not split into a base letter plus a mark.
const UNDECOMPOSED: Record<string, string> = { ø: "o", ł: "l", đ: "d", ð: "d", þ: "th", ß: "ss", æ: "ae", œ: "oe", ı: "i" };

export function foldForSearch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[øłđðþßæœı]/g, (letter) => UNDECOMPOSED[letter]);
}
