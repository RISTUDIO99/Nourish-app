export type HomeCardKind =
  | 'thanksgiving'
  | 'christmas'
  | 'new-year'
  | 'fourth-of-july'
  | 'monthly';

export type HomeCardSelection = {
  kind: HomeCardKind;
  filename: string;
};

function getCardKind(date: Date): HomeCardKind {
  const month = date.getMonth();
  const day = date.getDate();

  if (month === 10) return 'thanksgiving';
  if (month === 11 && day >= 1 && day <= 26) return 'christmas';
  if ((month === 11 && day >= 28) || (month === 0 && day <= 2)) return 'new-year';
  if (month === 6 && day >= 1 && day <= 5) return 'fourth-of-july';
  return 'monthly';
}

function padMonth(month: number) {
  return String(month).padStart(2, '0');
}

function getYearStampedDefault(
  filenames: readonly string[],
  year: number,
): string | undefined {
  const defaults = filenames
    .map((filename) => {
      const match = /^home-card-default-(\d{4})\.webp$/.exec(filename);
      return match ? { filename, year: Number(match[1]) } : null;
    })
    .filter((entry): entry is { filename: string; year: number } => !!entry)
    .sort((left, right) => left.year - right.year);

  return defaults.filter((entry) => entry.year <= year).at(-1)?.filename
    ?? defaults[0]?.filename;
}

export function selectHomeCard(
  date: Date,
  filenames: readonly string[],
): HomeCardSelection | null {
  const kind = getCardKind(date);
  const year = date.getFullYear();
  const monthlyFilename = `home-card-monthly-${padMonth(date.getMonth() + 1)}-${year}.webp`;
  const seasonalFilename =
    kind === 'monthly' ? null : `home-card-${kind}-${year}.webp`;
  const fallbackFilename = getYearStampedDefault(filenames, year);
  const candidates = [
    ...(seasonalFilename ? [seasonalFilename] : []),
    monthlyFilename,
    `home-card-default-${year}.webp`,
    ...(fallbackFilename ? [fallbackFilename] : []),
  ];
  const filename = candidates.find((candidate) => filenames.includes(candidate));

  if (!filename) return null;
  return { kind, filename };
}

export function resolveHomeCardDate(
  override: string | undefined,
  development: boolean,
  now: Date = new Date(),
): Date {
  if (!development || !override || !/^\d{4}-\d{2}-\d{2}$/.test(override)) return now;

  const [year, month, day] = override.split('-').map(Number);
  const parsed = new Date(year, month - 1, day, 12);
  if (
    parsed.getFullYear() !== year ||
    parsed.getMonth() !== month - 1 ||
    parsed.getDate() !== day
  ) {
    return now;
  }

  return parsed;
}
