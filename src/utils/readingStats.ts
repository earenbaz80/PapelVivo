import type {
  BookItem,
  DailyReadingLog,
  MonthlyCompletion,
  ReadingProgress,
  ReadingStatsData,
} from '../types/reader';

const SPANISH_MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

export function toLocalDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toMonthKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function buildDefaultStats(): ReadingStatsData {
  const now = new Date();
  const logs: Record<string, DailyReadingLog> = {};
  const sampleMinutes = [22, 35, 18, 44, 52, 28, 16];
  const samplePages = [14, 24, 11, 29, 36, 19, 10];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = toLocalDateKey(d);
    const idx = 6 - i;
    logs[key] = {
      date: key,
      minutes: sampleMinutes[idx],
      pagesRead: samplePages[idx],
    };
  }

  // Add earlier weeks in the last 28 days so "4 semanas" view is also rich
  const weeklyOffsets = [
    19, 31, 40, 15, 28, 45, 33,
    12, 26, 38, 29, 41, 18, 24,
    20, 34, 27, 46, 31, 22, 14,
  ];
  for (let i = 7; i < 28; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = toLocalDateKey(d);
    const mins = weeklyOffsets[i - 7] ?? 20;
    logs[key] = {
      date: key,
      minutes: mins,
      pagesRead: Math.round(mins * 0.65),
    };
  }

  const monthlyHistory: MonthlyCompletion[] = [];
  const sampleCounts = [2, 1, 3, 2, 4];
  for (let m = 5; m >= 1; m--) {
    const d = new Date(now.getFullYear(), now.getMonth() - m, 1);
    monthlyHistory.push({
      monthKey: toMonthKey(d),
      label: SPANISH_MONTHS[d.getMonth()],
      completedCount: sampleCounts[5 - m] ?? 1,
    });
  }

  return {
    dailyGoalMinutes: 30,
    logs,
    monthlyHistory,
  };
}

export function getWeeklyChartSeries(
  logs: Record<string, DailyReadingLog>,
  locale = 'es-ES',
  todayLabel = 'Hoy'
) {
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const now = new Date();
  const result: {
    date: string;
    dayLabel: string;
    minutes: number;
    pagesRead: number;
  }[] = [];

  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = toLocalDateKey(d);
    const entry = logs[key];
    result.push({
      date: key,
      dayLabel: i === 0 ? todayLabel : weekdayFormat.format(d),
      minutes: Math.round(entry?.minutes ?? 0),
      pagesRead: entry?.pagesRead ?? 0,
    });
  }
  return result;
}

export function getFourWeeksChartSeries(
  logs: Record<string, DailyReadingLog>,
  labels: [string, string, string, string] = [
    'Hace 3 sem.',
    'Hace 2 sem.',
    'Sem. pasada',
    'Esta semana',
  ]
) {
  const now = new Date();
  const buckets = labels.map((label) => ({ label, minutes: 0, pagesRead: 0 }));

  for (let i = 27; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = toLocalDateKey(d);
    const entry = logs[key];
    if (!entry) continue;
    const bucketIdx = 3 - Math.floor(i / 7);
    if (buckets[bucketIdx]) {
      buckets[bucketIdx].minutes += Math.round(entry.minutes);
      buckets[bucketIdx].pagesRead += entry.pagesRead;
    }
  }

  return buckets;
}

export function getCompletedBooksSeries(
  stats: ReadingStatsData,
  books: BookItem[],
  progressMap: Record<string, ReadingProgress>,
  locale = 'es-ES',
  currentSuffix = '(act.)'
) {
  const now = new Date();
  const currentMonthKey = toMonthKey(now);
  const currentMonthLabel = new Intl.DateTimeFormat(locale, { month: 'short' }).format(now);

  const completedBooksCount = books.filter((b) => {
    const p = progressMap[b.id];
    return p?.completed || (p?.percentage ?? 0) >= 100;
  }).length;

  const monthFormat = new Intl.DateTimeFormat(locale, { month: 'short' });
  const history = stats.monthlyHistory.map((entry) => {
    const [year, month] = entry.monthKey.split('-').map(Number);
    const date = new Date(year, (month || 1) - 1, 1);
    return { ...entry, label: monthFormat.format(date) };
  });

  return [
    ...history,
    {
      monthKey: currentMonthKey,
      label: `${currentMonthLabel} ${currentSuffix}`,
      completedCount: completedBooksCount,
    },
  ];
}

export function calculateStreakDays(logs: Record<string, DailyReadingLog>): number {
  const now = new Date();
  let streak = 0;
  for (let i = 0; i < 60; i++) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = toLocalDateKey(d);
    const mins = logs[key]?.minutes ?? 0;
    if (mins >= 5) {
      streak++;
    } else if (i === 0) {
      // Allow today not finished yet if yesterday had streak
      continue;
    } else {
      break;
    }
  }
  return streak;
}

