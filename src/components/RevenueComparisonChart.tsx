import { useMemo } from 'react'
import { format } from 'date-fns'
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { EVENT_BLOCK_IDS_BY_CODE } from '../config/cogwork'
import { useKnownTerms } from '../hooks/useEvents'
import { isPeriodCode } from '../utils/periods'
import {
  buildRevenueComparison,
  percentDiff,
  valueAtWeek,
  type ComparisonKey,
  type ComparisonTerm,
  type TermSeries,
} from '../utils/revenueComparison'
import type { Booking } from '../types/cogwork'

interface RevenueComparisonChartProps {
  /** Bokningar för alla kända terminer (useAllTermsBookings). */
  bookings: Booking[]
  loading?: boolean
  /** Vald termins periodkod, t.ex. "HT26". Tom sträng = "Alla terminer". */
  selectedCode: string
  eventIdToBlockId: Map<string, string | null>
  /** Kategorifiltret på Dashboard gäller inte diagrammet. */
  categoryFilterActive?: boolean
}

const LINE_STYLE: Record<ComparisonKey, { stroke: string; width: number; dash?: string; label: string }> = {
  selected: { stroke: 'var(--chart-compare-selected)', width: 2.5, label: 'vald' },
  previous: { stroke: 'var(--chart-compare-previous)', width: 1.5, label: 'förra terminen' },
  lastYear: { stroke: 'var(--chart-compare-lastyear)', width: 1.5, dash: '5 4', label: 'förra året' },
}

const kr = (value: number) => `${value.toLocaleString('sv-SE')} kr`
const formatPercent = (pct: number) => `${pct > 0 ? '+' : pct < 0 ? '−' : '±'}${Math.abs(pct).toLocaleString('sv-SE')} %`
const axisKr = (value: number) => (value === 0 ? '0' : `${Math.round(value / 1000).toLocaleString('sv-SE')} tkr`)

export function RevenueComparisonChart({
  bookings,
  loading,
  selectedCode,
  eventIdToBlockId,
  categoryFilterActive,
}: RevenueComparisonChartProps) {
  const knownTerms = useKnownTerms()
  const termIdByCode = useMemo(() => {
    const map: Record<string, string> = {}
    for (const term of knownTerms) if (isPeriodCode(term.code)) map[term.code] = String(term.id)
    return { ...map, ...EVENT_BLOCK_IDS_BY_CODE }
  }, [knownTerms])

  const today = format(new Date(), 'yyyy-MM-dd')
  const comparison = useMemo(
    () => (isPeriodCode(selectedCode)
      ? buildRevenueComparison({ selectedCode, bookings, eventIdToBlockId, termIdByCode, today })
      : null),
    [selectedCode, bookings, eventIdToBlockId, termIdByCode, today],
  )

  const title = 'Intäkter jämfört (aviserat, ackumulerat)'

  if (loading && bookings.length === 0) {
    return (
      <div className="card p-5 lg:col-span-2">
        <div className="h-5 w-64 bg-slate-100 rounded animate-pulse mb-6" />
        <div className="h-64 bg-slate-50 rounded animate-pulse" />
      </div>
    )
  }

  if (!comparison) {
    return (
      <div className="card p-5 lg:col-span-2">
        <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
        <p className="mt-3 text-sm text-slate-500">Välj en termin för att jämföra.</p>
      </div>
    )
  }

  const { terms, points, maxWeek, referenceWeek, unassignedCount } = comparison
  const selected = terms.find((t) => t.key === 'selected')
  const visibleTerms = terms.filter((t) => t.series)
  const missingTerms = terms.filter((t) => !t.series)
  const todayWeek = selected?.series?.todayWeek ?? null
  const undatedCount = visibleTerms.reduce((sum, t) => sum + (t.series?.undatedCount ?? 0), 0)

  return (
    <div className="card p-5 lg:col-span-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 mb-4">
        <h2 className="text-sm font-semibold text-slate-700">{title}</h2>
        {missingTerms.length > 0 && (
          <p className="text-xs text-slate-500">
            {missingTerms.map((t) => `Ingen data för ${t.code}`).join(' · ')}
          </p>
        )}
      </div>

      {visibleTerms.length === 0 ? (
        <div className="flex items-center justify-center h-48 text-sm text-slate-500">
          Inga godkända bokningar att visa.
        </div>
      ) : (
        <div className="h-80">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 22, right: 16, bottom: 0, left: 4 }}>
              <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
              <XAxis
                dataKey="week"
                type="number"
                domain={[0, maxWeek]}
                ticks={weekTicks(maxWeek)}
                allowDecimals={false}
                tickFormatter={(w: number) => `v${w}`}
                tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                tickLine={false}
                axisLine={{ stroke: 'var(--chart-grid)' }}
              />
              <YAxis
                tickFormatter={axisKr}
                tick={{ fill: 'var(--chart-axis)', fontSize: 11 }}
                tickLine={false}
                axisLine={false}
                width={72}
              />
              <Tooltip
                content={({ active, label }) => <ComparisonTooltip active={active} label={label} terms={terms} todayWeek={todayWeek} />}
                cursor={{ stroke: 'var(--chart-axis)', strokeWidth: 1, strokeOpacity: 0.4 }}
              />
              <Legend
                verticalAlign="bottom"
                align="left"
                wrapperStyle={{ paddingTop: 8 }}
                payload={visibleTerms.map((t) => ({
                  id: t.key,
                  value: `${t.code} (${LINE_STYLE[t.key].label})`,
                  type: 'plainline' as const,
                  color: LINE_STYLE[t.key].stroke,
                  payload: { strokeDasharray: LINE_STYLE[t.key].dash ?? '0' },
                }))}
                formatter={(value) => (
                  <span className="text-xs text-slate-600 dark:text-[var(--dark-text-secondary)]">{value}</span>
                )}
              />
              {todayWeek != null && (
                <ReferenceLine
                  x={todayWeek}
                  stroke="var(--chart-axis)"
                  strokeDasharray="4 4"
                  label={{ value: 'Idag', position: 'top', fill: 'var(--chart-axis)', fontSize: 11 }}
                />
              )}
              {/* Ritordning: jämförelser först så att vald termin hamnar överst. */}
              {(['lastYear', 'previous', 'selected'] as ComparisonKey[])
                .filter((key) => visibleTerms.some((t) => t.key === key))
                .map((key) => (
                  <Line
                    key={key}
                    dataKey={key}
                    name={key}
                    type="monotone"
                    stroke={LINE_STYLE[key].stroke}
                    strokeWidth={LINE_STYLE[key].width}
                    strokeDasharray={LINE_STYLE[key].dash}
                    dot={false}
                    activeDot={{ r: 3 }}
                    connectNulls={false}
                    isAnimationActive={false}
                  />
                ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}

      <ComparisonTable terms={terms} referenceWeek={referenceWeek} todayIsReference={todayWeek != null} />

      <div className="mt-3 space-y-1 text-xs text-slate-500">
        <p>
          X-axeln är veckor från terminens första bekräftade bokning.{' '}
          {visibleTerms.map((t) => weekZeroText(t.code, t.series!)).join(' · ')}
        </p>
        <p>Procent i tabell och tooltip = vald termin jämfört med den andra terminen samma vecka.</p>
        <p>
          Bara aviserat belopp kan visas över tid: bokningarna saknar betalningsdatum. Mottaget visas som totalsumma i tabellen.
        </p>
        {categoryFilterActive && <p>Diagrammet visar alla kategorier.</p>}
        {undatedCount > 0 && (
          <p>{undatedCount} godkända bokningar saknar skapat-datum och räknas i vecka 0.</p>
        )}
        {unassignedCount > 0 && (
          <p>{unassignedCount} bokningar kunde inte knytas till en termin och ingår inte.</p>
        )}
      </div>
    </div>
  )
}

/** Jämna veckosteg på x-axeln: 1, 2 eller 4 veckor beroende på längd. */
function weekTicks(maxWeek: number): number[] {
  const step = maxWeek <= 12 ? 1 : maxWeek <= 26 ? 2 : 4
  const ticks: number[] = []
  for (let w = 0; w <= maxWeek; w += step) ticks.push(w)
  return ticks
}

function weekZeroText(code: string, series: TermSeries): string {
  return series.weekZeroSource === 'release'
    ? `${code}: vecka 0 = ${series.weekZero} (releasedatum)`
    : `${code}: vecka 0 = ${series.weekZero}`
}

function ComparisonTooltip({
  active,
  label,
  terms,
  todayWeek,
}: {
  active?: boolean
  label?: string | number
  terms: ComparisonTerm[]
  todayWeek: number | null
}) {
  if (!active || label == null) return null
  const week = Number(label)
  const selected = terms.find((t) => t.key === 'selected')
  const selectedValue = valueAtWeek(selected?.series, week)
  const comparisons = terms.filter((t) => t.key !== 'selected' && t.series)

  return (
    <div
      className="rounded-lg px-3 py-2 text-xs shadow-lg"
      style={{ background: 'var(--chart-tooltip-bg)', color: 'var(--chart-tooltip-text)' }}
    >
      <p className="font-semibold mb-1">Vecka {week}{week === todayWeek ? ' · idag' : ''}</p>
      {selected?.series && selectedValue != null && (
        <p className="tabular-nums">{selected.code}: {kr(selectedValue)}</p>
      )}
      {comparisons.map((t) => {
        const value = valueAtWeek(t.series, week)
        if (value == null) return null
        const pct = percentDiff(selectedValue, value)
        return (
          <p key={t.key} className="tabular-nums opacity-90">
            {t.code} samma vecka: {kr(value)}{pct != null ? ` (${formatPercent(pct)})` : ''}
          </p>
        )
      })}
    </div>
  )
}

function ComparisonTable({
  terms,
  referenceWeek,
  todayIsReference,
}: {
  terms: ComparisonTerm[]
  referenceWeek: number | null
  todayIsReference: boolean
}) {
  const byKey = (key: ComparisonKey) => terms.find((t) => t.key === key)
  const columns: { key: ComparisonKey; heading: string }[] = [
    { key: 'selected', heading: 'Vald' },
    { key: 'previous', heading: 'Förra terminen' },
    { key: 'lastYear', heading: 'Förra året' },
  ]
  const atReference = (series: TermSeries | null | undefined) =>
    referenceWeek == null ? undefined : valueAtWeek(series, referenceWeek)

  const rows: { label: string; value: (s: TermSeries | null | undefined) => number | undefined; unit: 'kr' | 'st'; colored?: boolean }[] = [
    {
      label: referenceWeek == null
        ? 'Aviserat idag (samma vecka)'
        : todayIsReference ? `Aviserat idag (vecka ${referenceWeek})` : `Aviserat vid vecka ${referenceWeek}`,
      value: atReference,
      unit: 'kr',
      colored: true,
    },
    { label: 'Aviserat totalt (hela terminen)', value: (s) => s?.aviserat, unit: 'kr' },
    { label: 'Mottaget totalt', value: (s) => s?.mottaget, unit: 'kr' },
    { label: 'Antal godkända (platser)', value: (s) => s?.acceptedCount, unit: 'st' },
  ]

  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500 border-b border-slate-100 dark:border-white/5">
            <th className="py-2 pr-4 font-medium" />
            {columns.map((c) => (
              <th key={c.key} className="py-2 px-3 font-medium text-right whitespace-nowrap">
                {c.heading}
                {byKey(c.key) && <span className="ml-1 text-slate-400">{byKey(c.key)!.code}</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const selectedValue = row.value(byKey('selected')?.series)
            return (
              <tr key={row.label} className="border-b last:border-b-0 border-slate-100 dark:border-white/5">
                <td className="py-2 pr-4 text-slate-600 whitespace-nowrap">{row.label}</td>
                {columns.map((c) => {
                  const term = byKey(c.key)
                  const value = row.value(term?.series)
                  const pct = c.key === 'selected' ? null : percentDiff(selectedValue, value)
                  const tone = row.colored && pct != null && pct !== 0
                    ? pct > 0 ? 'text-[#1e4025] dark:text-[var(--dark-positive)]' : 'text-[#b4234f] dark:text-[var(--dark-warning)]'
                    : 'text-slate-500'
                  return (
                    <td key={c.key} className="py-2 px-3 text-right tabular-nums whitespace-nowrap text-brand-dark dark:text-[var(--dark-text-primary)]">
                      {value == null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <>
                          {row.unit === 'kr' ? kr(value) : value.toLocaleString('sv-SE')}
                          {pct != null && <span className={`ml-1.5 text-xs ${tone}`}>{formatPercent(pct)}</span>}
                        </>
                      )}
                    </td>
                  )
                })}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
