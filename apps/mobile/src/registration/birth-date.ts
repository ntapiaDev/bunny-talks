const minimumAge = 18;

export function checkBirthDate(input: string, today: Date): 'valid' | 'invalid' | 'underage' {
  const parts = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(input);
  if (!parts) return 'invalid';
  const day = Number(parts[1]);
  const month = Number(parts[2]);
  const year = Number(parts[3]);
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
