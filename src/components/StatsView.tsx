import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookCheck,
  BookOpen,
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  RotateCcw,
} from 'lucide-react';
import type {
  BookItem,
  ReaderSettings,
  ReadingProgress,
  ReadingStatsData,
  ReadingTheme,
} from '../types/reader';
import { triggerHaptic } from '../utils/haptics';
import {
  calculateStreakDays,
  getCompletedBooksSeries,
  getFourWeeksChartSeries,
  getWeeklyChartSeries,
} from '../utils/readingStats';
import { THEME_TOKENS } from '../utils/themeTokens';
import { fill, getUIStrings } from '../i18n/translations';

interface StatsViewProps {
  books: BookItem[];
  progressMap: Record<string, ReadingProgress>;
  stats: ReadingStatsData;
  settings: ReaderSettings;
  onUpdateGoal: (minutes: number) => void;
  onLogSession: (minutes: number, pages?: number) => void;
  onToggleBookCompleted: (bookId: string) => void;
  onOpenBook: (book: BookItem) => void;
  onResetStats: () => void;
}

interface ChartPalette {
  axis: string;
  grid: string;
  barGoalMet: string;
  barBelowGoal: string;
  areaStroke: string;
  areaFill: string;
  reference: string;
  tooltipBg: string;
  tooltipBorder: string;
  tooltipText: string;
}

const CHART_PALETTES: Record<ReadingTheme, ChartPalette> = {
  eink: {
    axis: '#5C5A52',
    grid: '#DCD9CE',
    barGoalMet: '#181816',
    barBelowGoal: '#A5A296',
    areaStroke: '#181816',
    areaFill: '#181816',
    reference: '#78716C',
    tooltipBg: '#F3F2EC',
    tooltipBorder: '#181816',
    tooltipText: '#181816',
  },
  sepia: {
    axis: '#6B5946',
    grid: '#DFD2BA',
    barGoalMet: '#7C3F16',
    barBelowGoal: '#BFA98A',
    areaStroke: '#7C3F16',
    areaFill: '#9A5B2C',
    reference: '#8C6D4E',
    tooltipBg: '#EFE6D4',
    tooltipBorder: '#7C3F16',
    tooltipText: '#2D2318',
  },
  night: {
    axis: '#969288',
    grid: '#26292E',
    barGoalMet: '#D97706',
    barBelowGoal: '#4B4E56',
    areaStroke: '#F59E0B',
    areaFill: '#D97706',
    reference: '#9CA3AF',
    tooltipBg: '#1A1C1F',
    tooltipBorder: '#3B3F46',
    tooltipText: '#D8D4CA',
  },
  color: {
    axis: '#575752',
    grid: '#E4E4DE',
    barGoalMet: '#B45309',
    barBelowGoal: '#CBD5E1',
    areaStroke: '#0F766E',
    areaFill: '#14B8A6',
    reference: '#64748B',
    tooltipBg: '#FFFFFF',
    tooltipBorder: '#DCDCD6',
    tooltipText: '#141413',
  },
};

export const StatsView: React.FC<StatsViewProps> = ({
  books,
  progressMap,
  stats,
  settings,
  onUpdateGoal,
  onLogSession,
  onToggleBookCompleted,
  onOpenBook,
  onResetStats,
}) => {
  const [timeRange, setTimeRange] = useState<'week' | 'month'>('week');
  const [customMinutes, setCustomMinutes] = useState<number>(20);
  const [showLogForm, setShowLogForm] = useState(false);

  const t = THEME_TOKENS[settings.theme];
  const cp = CHART_PALETTES[settings.theme];
  const hapticsEnabled = settings.hapticsEnabled ?? true;
  const ui = getUIStrings(settings.uiLanguage ?? 'en');
  const locale =
    settings.uiLanguage === 'de'
      ? 'de-DE'
      : settings.uiLanguage === 'fr'
        ? 'fr-FR'
        : settings.uiLanguage === 'it'
          ? 'it-IT'
          : settings.uiLanguage === 'pt'
            ? 'pt-PT'
            : settings.uiLanguage === 'en'
              ? 'en-GB'
              : 'es-ES';

  const weeklyData = useMemo(() => getWeeklyChartSeries(stats.logs, locale, ui.stToday), [stats.logs, locale, ui.stToday]);
  const fourWeekData = useMemo(() => getFourWeeksChartSeries(stats.logs, [ui.stWeek3, ui.stWeek2, ui.stLastWeek, ui.stThisWeek]),
    [stats.logs, ui.stWeek3, ui.stWeek2, ui.stLastWeek, ui.stThisWeek]
  );
  const completedSeries = useMemo(
    () => getCompletedBooksSeries(stats, books, progressMap, locale, ui.stCurrentSuffix),
    [stats, books, progressMap, locale, ui.stCurrentSuffix]
  );

  const weeklyTotalMinutes = useMemo(
    () => weeklyData.reduce((acc, d) => acc + d.minutes, 0),
    [weeklyData]
  );
  const weeklyTotalPages = useMemo(
    () => weeklyData.reduce((acc, d) => acc + d.pagesRead, 0),
    [weeklyData]
  );
  const dailyAverageMinutes = Math.round(weeklyTotalMinutes / 7);
  const formatDuration = (totalMinutes: number) => {
    const rounded = Math.round(totalMinutes);
    if (rounded < 60) return fill(ui.rdrTimeMinutes, { count: rounded });
    return fill(ui.rdrTimeHours, {
      hours: Math.floor(rounded / 60),
      minutes: rounded % 60,
    });
  };
  const streakDays = useMemo(() => calculateStreakDays(stats.logs), [stats.logs]);

  const completedBooksList = useMemo(
    () =>
      books.filter((b) => {
        const p = progressMap[b.id];
        return p?.completed || (p?.percentage ?? 0) >= 100;
      }),
    [books, progressMap]
  );

  const totalHistoricCompleted = useMemo(
    () =>
      stats.monthlyHistory.reduce((acc, m) => acc + m.completedCount, 0) +
      completedBooksList.length,
    [stats.monthlyHistory, completedBooksList.length]
  );

  const hasAnyWeeklyActivity = weeklyTotalMinutes > 0;

  return (
    <section aria-labelledby="stats-heading" className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1
            id="stats-heading"
            className="text-2xl sm:text-3xl font-semibold tracking-tight text-balance"
            style={{ fontFamily: 'var(--font-serif-editorial)' }}
          >
            {ui.stTitle}
          </h1>
          <p className={`text-sm mt-1 ${t.mutedClass}`}>
            {ui.stSubtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('tap', hapticsEnabled);
              setShowLogForm((v) => !v);
            }}
            className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-opacity hover:opacity-90 ${t.accentBgClass}`}
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{ui.stLogSession}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('tap', hapticsEnabled);
              onResetStats();
            }}
            className={`min-h-[44px] px-3.5 py-2 rounded-xl border ${t.borderClass} text-xs font-medium inline-flex items-center gap-1.5 hover:bg-current/5 cursor-pointer`}
          >
            <RotateCcw className="w-3.5 h-3.5 shrink-0" />
            <span>{ui.stClearWeek}</span>
          </button>
        </div>
      </div>

      {/* Inline Session Logger */}
      {showLogForm && (
        <div
          className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.surfaceClass} flex flex-wrap items-center justify-between gap-4`}
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold">{ui.stAddTodayTitle}</h2>
            <p className={`text-xs ${t.mutedClass}`}>
              {ui.stAddTodayBody}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {[15, 30, 45].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  triggerHaptic('success', hapticsEnabled);
                  onLogSession(preset, Math.round(preset * 0.7));
                  setShowLogForm(false);
                }}
                className={`min-h-[40px] px-3.5 rounded-lg border ${t.borderClass} ${t.bgClass} text-xs font-semibold tabular-nums hover:bg-current/5 cursor-pointer`}
              >
                +{fill(ui.rdrTimeMinutes, { count: preset })}
              </button>
            ))}
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={1}
                max={300}
                value={customMinutes}
                onChange={(e) =>
                  setCustomMinutes(Math.min(300, Math.max(1, Number(e.target.value) || 1)))
                }
                aria-label={ui.stCustomMinutes}
                className={`w-18 min-h-[40px] px-2.5 rounded-lg border ${t.borderClass} ${t.bgClass} text-xs tabular-nums text-center`}
              />
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('success', hapticsEnabled);
                  onLogSession(customMinutes, Math.round(customMinutes * 0.7));
                  setShowLogForm(false);
                }}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${t.accentBgClass}`}
              >
                {ui.stAdd}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4 Summary KPI Blocks */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.surfaceClass} space-y-1.5`}>
          <div className={`flex items-center justify-between text-xs ${t.mutedClass}`}>
            <span>{ui.stWeekTime}</span>
            <Clock className="w-4 h-4 opacity-70" />
          </div>
          <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums">
            {formatDuration(weeklyTotalMinutes)}
          </p>
          <p className={`text-xs tabular-nums ${t.mutedClass}`}>
            {fill(ui.stPagesRead, { count: weeklyTotalPages })}
          </p>
        </div>

        <div className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.surfaceClass} space-y-1.5`}>
          <div className={`flex items-center justify-between text-xs ${t.mutedClass}`}>
            <span>{ui.stDailyAvg}</span>
            <BookOpen className="w-4 h-4 opacity-70" />
          </div>
          <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums">
            {fill(ui.rdrTimeMinutes, { count: dailyAverageMinutes })}
          </p>
          <p className={`text-xs tabular-nums ${t.mutedClass}`}>
            {fill(ui.stCurrentGoal, { goal: stats.dailyGoalMinutes })}
          </p>
        </div>

        <div className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.surfaceClass} space-y-1.5`}>
          <div className={`flex items-center justify-between text-xs ${t.mutedClass}`}>
            <span>{ui.stBooksDone}</span>
            <BookCheck className="w-4 h-4 opacity-70" />
          </div>
          <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums">
            {totalHistoricCompleted}
          </p>
          <p className={`text-xs tabular-nums ${t.mutedClass}`}>
            {fill(ui.stShelfProgress, { done: completedBooksList.length, total: books.length })}
          </p>
        </div>

        <div className={`p-4 sm:p-5 rounded-2xl border ${t.borderClass} ${t.surfaceClass} space-y-1.5`}>
          <div className={`flex items-center justify-between text-xs ${t.mutedClass}`}>
            <span>{ui.stStreak}</span>
            <Flame className="w-4 h-4 opacity-70" />
          </div>
          <p className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums">
            {streakDays} {streakDays === 1 ? ui.stDayOne : ui.stDayMany}
          </p>
          <p className={`text-xs ${t.mutedClass}`}>
            {streakDays >= 5 ? ui.stStreakOnTrack : ui.stStreakNudge}
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Chart 1: Tiempo de lectura semanal */}
        <div
          className={`lg:col-span-7 p-5 sm:p-6 rounded-2xl border ${t.borderClass} ${t.surfaceClass} flex flex-col justify-between gap-5`}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-semibold tracking-tight">
                {ui.stWeeklyTitle}
              </h2>
              <p className={`text-xs mt-0.5 ${t.mutedClass}`}>
                {timeRange === 'week'
                  ? fill(ui.stWeeklySubGoal, { goal: stats.dailyGoalMinutes })
                  : ui.stWeeklySubTotal}
              </p>
            </div>

            <div className={`inline-flex p-1 rounded-xl border ${t.borderClass} ${t.bgClass}`}>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setTimeRange('week');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  timeRange === 'week' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
                }`}
              >
                {ui.stRange7}
              </button>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('tap', hapticsEnabled);
                  setTimeRange('month');
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                  timeRange === 'month' ? t.accentBgClass : 'opacity-70 hover:opacity-100'
                }`}
              >
                {ui.stRange4w}
              </button>
            </div>
          </div>

          {!hasAnyWeeklyActivity && timeRange === 'week' ? (
            <div className="h-[260px] flex flex-col items-center justify-center text-center px-4 gap-3">
              <p className={`text-sm max-w-sm ${t.mutedClass}`}>
                {ui.stEmptyWeek}
              </p>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('success', hapticsEnabled);
                  onLogSession(25, 16);
                }}
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer ${t.accentBgClass}`}
              >
                {ui.stFirstSession}
              </button>
            </div>
          ) : (
            <div className="h-[260px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                {timeRange === 'week' ? (
                  <BarChart
                    data={weeklyData}
                    margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={cp.grid} />
                    <XAxis
                      dataKey="dayLabel"
                      tick={{ fill: cp.axis, fontSize: 12 }}
                      axisLine={{ stroke: cp.grid }}
                      tickLine={false}
                    />
                    <YAxis
                      width={42}
                      tick={{ fill: cp.axis, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      unit={ui.stMinUnit}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(128,128,128,0.08)' }}
                      contentStyle={{
                        backgroundColor: cp.tooltipBg,
                        borderColor: cp.tooltipBorder,
                        color: cp.tooltipText,
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(value) => [fill(ui.stMinShort, { value: Number(value ?? 0) }), ui.stTooltipReading]}
                    />
                    <ReferenceLine
                      y={stats.dailyGoalMinutes}
                      stroke={cp.reference}
                      strokeDasharray="4 4"
                      label={{
                        value: fill(ui.stGoalLine, { goal: stats.dailyGoalMinutes }),
                        position: 'insideTopRight',
                        fill: cp.axis,
                        fontSize: 11,
                      }}
                    />
                    <Bar dataKey="minutes" radius={[6, 6, 0, 0]} maxBarSize={40}>
                      {weeklyData.map((entry) => (
                        <Cell
                          key={entry.date}
                          fill={
                            entry.minutes >= stats.dailyGoalMinutes
                              ? cp.barGoalMet
                              : cp.barBelowGoal
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                ) : (
                  <BarChart
                    data={fourWeekData}
                    margin={{ top: 12, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={cp.grid} />
                    <XAxis
                      dataKey="label"
                      tick={{ fill: cp.axis, fontSize: 12 }}
                      axisLine={{ stroke: cp.grid }}
                      tickLine={false}
                    />
                    <YAxis
                      width={46}
                      tick={{ fill: cp.axis, fontSize: 12 }}
                      axisLine={false}
                      tickLine={false}
                      unit={ui.stMinUnit}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(128,128,128,0.08)' }}
                      contentStyle={{
                        backgroundColor: cp.tooltipBg,
                        borderColor: cp.tooltipBorder,
                        color: cp.tooltipText,
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                      formatter={(value) => [fill(ui.stMinShort, { value: Number(value ?? 0) }), ui.stTooltipWeekly]}
                    />
                    <Bar
                      dataKey="minutes"
                      fill={cp.barGoalMet}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={48}
                    />
                  </BarChart>
                )}
              </ResponsiveContainer>
            </div>
          )}

          {/* Daily Goal Selector */}
          <div className={`pt-3 border-t ${t.borderClass} flex flex-wrap items-center justify-between gap-3`}>
            <span className={`text-xs ${t.mutedClass}`}>{ui.stDailyGoal}</span>
            <div className="flex items-center gap-1.5">
              {[15, 30, 45, 60].map((goal) => (
                <button
                  key={goal}
                  type="button"
                  onClick={() => {
                    triggerHaptic('tap', hapticsEnabled);
                    onUpdateGoal(goal);
                  }}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-medium tabular-nums cursor-pointer border ${
                    stats.dailyGoalMinutes === goal
                      ? `${t.accentBgClass} border-transparent`
                      : `${t.borderClass} opacity-75 hover:opacity-100`
                  }`}
                >
                  {fill(ui.rdrTimeMinutes, { count: goal })}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Chart 2: Libros terminados por mes */}
        <div
          className={`lg:col-span-5 p-5 sm:p-6 rounded-2xl border ${t.borderClass} ${t.surfaceClass} flex flex-col justify-between gap-5`}
        >
          <div>
            <h2 className="text-base sm:text-lg font-semibold tracking-tight">
              {ui.stBooksDone}
            </h2>
            <p className={`text-xs mt-0.5 ${t.mutedClass}`}>
              {ui.stCompletedSub}
            </p>
          </div>

          <div className="h-[260px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={completedSeries}
                margin={{ top: 12, right: 10, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="completedBooksGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor={cp.areaFill} stopOpacity={0.32} />
                    <stop offset="95%" stopColor={cp.areaFill} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={cp.grid} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: cp.axis, fontSize: 11 }}
                  axisLine={{ stroke: cp.grid }}
                  tickLine={false}
                />
                <YAxis
                  width={28}
                  allowDecimals={false}
                  tick={{ fill: cp.axis, fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: cp.tooltipBg,
                    borderColor: cp.tooltipBorder,
                    color: cp.tooltipText,
                    borderRadius: '12px',
                    fontSize: '12px',
                  }}
                  formatter={(value) => {
                    const count = Number(value ?? 0);
                    return [`${count} ${count === 1 ? ui.stBookOne : ui.stBookMany}`, ui.stCompletedTip];
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="completedCount"
                  stroke={cp.areaStroke}
                  strokeWidth={2.5}
                  fill="url(#completedBooksGrad)"
                  dot={{ r: 4, fill: cp.areaStroke, strokeWidth: 0 }}
                  activeDot={{ r: 6 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>

          <p className={`pt-3 border-t ${t.borderClass} text-xs ${t.mutedClass}`}>
            {ui.stCompletedHint}
          </p>
        </div>
      </div>

      {/* Book Completion & Progress Checklist */}
      <div className={`rounded-2xl border ${t.borderClass} ${t.surfaceClass} overflow-hidden`}>
        <div className={`px-5 py-4 border-b ${t.borderClass} flex items-center justify-between gap-3`}>
          <div>
            <h2 className="text-base font-semibold">{ui.stByTitle}</h2>
            <p className={`text-xs ${t.mutedClass}`}>
              {ui.stByTitleSub}
            </p>
          </div>
          <span className={`text-xs tabular-nums ${t.mutedClass}`}>
            {fill(ui.stDoneOf, { done: completedBooksList.length, total: books.length })}
          </span>
        </div>

        <ul className={`divide-y ${t.borderClass}`}>
          {books.map((book) => {
            const prog = progressMap[book.id];
            const isCompleted = Boolean(prog?.completed || (prog?.percentage ?? 0) >= 100);
            const pct = isCompleted ? 100 : prog?.percentage ?? 0;

            return (
              <li
                key={book.id}
                className="px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-4"
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onOpenBook(book)}
                    className="text-left hover:underline cursor-pointer"
                  >
                    <span className="block text-sm font-semibold truncate">{book.title}</span>
                  </button>
                  <span className={`block text-xs truncate ${t.mutedClass}`}>
                    {book.author} · {book.formatLabel} · {fill(ui.stCompletedPct, { pct })}
                  </span>
                </div>

                <div className="flex items-center gap-3 shrink-0 w-full sm:w-auto justify-between sm:justify-end">
                  <div className="w-28 h-2 rounded-full bg-current/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: isCompleted ? cp.barGoalMet : cp.axis,
                      }}
                    />
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(isCompleted ? 'tap' : 'success', hapticsEnabled);
                      onToggleBookCompleted(book.id);
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap border ${
                      isCompleted
                        ? `${t.accentBgClass} border-transparent`
                        : `${t.borderClass} hover:bg-current/5`
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{isCompleted ? ui.stFinished : ui.stMarkFinished}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
};
