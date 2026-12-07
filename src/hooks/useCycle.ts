import { useMemo } from 'react'
import { format, addDays, parseISO, differenceInDays } from 'date-fns'
import { useDb } from './useDb'
import {
  avgPeriodLength,
  cycleBaseline,
  cycleVariability,
  observedRange,
  predictCycle,
  suspectedMissedPeriods,
  type CycleBaseline,
  type CyclePrediction,
} from '../lib/cycleCalc'
import { confirmOvulation, averageLutealLength } from '../lib/cycleDetection'
import type { Cycle } from '../db/database'

export function useCycle(): {
  prediction: CyclePrediction | null
  cycles: Cycle[]
  avgCycleLen: number
  avgPeriodLen: number
  lastPeriodStart: string | null
  cycleCount: number
  baseline: CycleBaseline
  sangrandoAgora: boolean
  faixaObservada: { min: number; max: number } | null
  periodosSuspeitos: number
} {
  const { allLogs, settings, cycles } = useDb()

  // Single source of truth for "how long is her cycle, and how do we know?".
  // The source travels with the number so the UI never shows a bare 28 that
  // actually came from the onboarding form (or from nothing at all).
  const baseline = useMemo(() => {
    const informado = settings['comprimentoCiclo']
      ? parseInt(settings['comprimentoCiclo'], 10)
      : null
    return cycleBaseline(cycles, Number.isFinite(informado as number) ? informado : null)
  }, [cycles, settings])

  const avgCycleLen = baseline.dias

  const faixaObservada = useMemo(() => observedRange(cycles), [cycles])
  const periodosSuspeitos = useMemo(() => suspectedMissedPeriods(cycles), [cycles])

  const avgPeriodLen = useMemo(() => avgPeriodLength(cycles) || 5, [cycles])

  // Flow logged today or yesterday. Single definition, shared with the screens,
  // so what the prediction believes and what Hoje shows can't disagree.
  const sangrandoAgora = useMemo(() => {
    const hoje = format(new Date(), 'yyyy-MM-dd')
    return allLogs.some((l) => {
      if (!l.fluxo?.intensidade) return false
      const d = differenceInDays(parseISO(hoje), parseISO(l.data))
      return d >= 0 && d <= 1
    })
  }, [allLogs])

  const variability = useMemo(() => cycleVariability(cycles), [cycles])

  const lastPeriodStart = useMemo(() => {
    if (cycles.length > 0) {
      const sorted = [...cycles].sort((a, b) => (a.dataInicio > b.dataInicio ? -1 : 1))
      return sorted[0].dataInicio
    }
    return settings['ultimoPeriodo'] ?? null
  }, [cycles, settings])

  // 2. Person's own luteal-phase length from confirmed ovulations (falls back to 14).
  const lutealLen = useMemo(() => averageLutealLength(cycles, allLogs), [cycles, allLogs])

  // 3. Try to confirm THIS cycle's ovulation from symptothermal data.
  const confirmedOvulation = useMemo(() => {
    if (!lastPeriodStart) return null
    const cycleEnd = format(addDays(parseISO(lastPeriodStart), avgCycleLen + 7), 'yyyy-MM-dd')
    const ov = confirmOvulation(allLogs, lastPeriodStart, cycleEnd)
    if (!ov || !ov.method) return null
    return { date: ov.date, method: ov.method, confirmed: ov.confirmed }
  }, [allLogs, lastPeriodStart, avgCycleLen])

  const prediction = useMemo(() => {
    if (!lastPeriodStart) return null
    // Count only completed cycles for confidence.
    const completed = cycles.filter((c) => c.comprimento != null).length
    return predictCycle(lastPeriodStart, avgCycleLen, avgPeriodLen, completed, {
      lutealLength: lutealLen ?? undefined,
      variability,
      faixaObservada,
      confirmedOvulation,
      sangrandoAgora,
    })
  }, [lastPeriodStart, avgCycleLen, avgPeriodLen, cycles, lutealLen, variability, faixaObservada, confirmedOvulation, sangrandoAgora])

  return {
    prediction,
    cycles,
    avgCycleLen,
    avgPeriodLen,
    lastPeriodStart,
    cycleCount: cycles.filter((c) => c.comprimento != null).length,
    baseline,
    sangrandoAgora,
    faixaObservada,
    periodosSuspeitos,
  }
}
