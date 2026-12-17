const minimumAge = 18;

function birthDateParts(input: string) {
  const text = input.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text);
  if (iso) return { day: iso[3], month: iso[2], year: iso[1] };

  const separated = /^(\d{2})\s*([./-])\s*(\d{2})\s*\2\s*(\d{4})$/u.exec(text);
  if (separated) return { day: separated[1], month: separated[3], year: separated[4] };

  const digits = /^(\d{2})(\d{2})(\d{4})$/u.exec(text);
  return digits ? { day: digits[1], month: digits[2], year: digits[3] } : undefined;
}

export function formatBirthDate(input: string): string {
  const parts = birthDateParts(input);
  return parts ? `${parts.day}/${parts.month}/${parts.year}` : input;
}

export function checkBirthDate(input: string, today: Date): 'valid' | 'invalid' | 'underage' {
  const parts = birthDateParts(input);
  if (!parts) return 'invalid';
  const day = Number(parts.day);
  const month = Number(parts.month);
  const year = Number(parts.year);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);

  if (
    year < 1 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return 'invalid';
  }

  const birthDay = year * 10000 + month * 100 + day;
  const todayDate = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  if (birthDay > todayDate) return 'invalid';
  return birthDay + minimumAge * 10000 <= todayDate ? 'valid' : 'underage';
}
