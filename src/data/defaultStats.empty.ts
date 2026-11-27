import type { ReadingStatsData } from '../types/reader';

/**
 * Estadísticas de arranque de la build de tienda: sin historial.
 *
 * `src/utils/readingStats.ts` arma una semana de ejemplo (y cuatro semanas de
 * historial) para que la web no abra las estadísticas en cero. Esos minutos
 * nadie los leyó, así que no pueden viajar en el AAB: Vite resuelve
 * `#default-stats` a este módulo con `--mode store` y las cifras sólo salen de
 * la lectura real. La meta diaria se mantiene en 30, el valor de fábrica.
 */
export function buildDefaultStats(): ReadingStatsData {
  return {dailyGoalMinutes: 30, logs: {}, monthlyHistory: []};
}
