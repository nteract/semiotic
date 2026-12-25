import type { PlotRequest } from "./author-view.mjs"

export interface CalendarRow { id: string; label: string; day: string; value: number; members: string[] }
export interface CalendarOptions<T extends object> {
  data: readonly T[]
  /** The field that holds a day as `YYYY-MM-DD`, or an instant: milliseconds, a `Date`, or text with its offset. */
  date: keyof T & string
  /** The field that holds the reading. Null means the day was not measured. */
  value: keyof T & string
  /** The field that identifies a row, for linking a day to the rows behind it. */
  id?: keyof T & string
  /** Required when a day has more than one reading. */
  aggregate?: "sum" | "mean" | "count"
  /** The IANA zone whose midnights divide the days. Required for instants. */
  timeZone?: string
  /** The first day of a week, from 0 for Sunday. The default is 0. */
  weekStart?: 0 | 1 | 2 | 3 | 4 | 5 | 6
  /** The first and last day shown, as `YYYY-MM-DD`. The default is the first and last row. */
  from?: string
  to?: string
  /** What the lightest and darkest days stand for. State it to compare calendars. */
  extent?: readonly [number, number]
  /** Names the weekdays and months. The default is `en`. */
  locale?: string
}
export interface CalendarView {
  mount: "mountPlot"
  kind: "plot"
  /** Every day in range without a reading. */
  missing: string[]
  request: PlotRequest<CalendarRow>
}
/** Daily readings by week and weekday, for up to 1,096 days. Build a new view when the data changes. */
export function calendarView<T extends object>(options: CalendarOptions<T>): CalendarView
