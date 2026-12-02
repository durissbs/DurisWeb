export const selectClass =
  'flex h-9 w-full rounded-md border border-input bg-ink-sunken px-3 py-1 text-base text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm'

export function localTime(time: string): string {
  return new Date(time).toLocaleTimeString()
}

export function dayLabel(value: string): string {
  return new Date(`${value}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}
