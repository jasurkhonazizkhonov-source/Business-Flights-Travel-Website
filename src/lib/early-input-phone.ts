/**
 * A phone number typed into the server-rendered (plain) phone field before hydration. The rich phone input keeps an international number (+country code first), so only a
 * value that starts with "+" and contains nothing but digits and the usual separators is taken back, and it is normalised to "+digits". Anything else (a national number
 * without a country code, whose country is not known yet) is not guessed - that would risk a wrong number; `onNotKept` lets the form ask for it again.
 */
export const PHONE_NOT_KEPT_MESSAGE = "Please enter your phone number again, starting with + and the country code, or choose your country first.";

export function adoptEarlyPhone(raw: string, setPhone: (value: string) => void, onNotKept?: () => void): void {
  const text = raw.trim();
  const digits = text.replace(/\D/g, "");
  if (/^\+[\d\s().-]+$/.test(text) && digits.length >= 2) setPhone(`+${digits}`);
  else if (digits.length > 0) onNotKept?.();
}
