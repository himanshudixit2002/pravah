import { useFormatter } from 'next-intl';

export type DateFormat = 'short' | 'long' | 'dateTime' | 'time';

/**
 * A date or instant in the request's language and time zone (Asia/Kolkata unless configured
 * otherwise), through next-intl's named formats. Synchronous, so it renders in Server and Client
 * Components alike.
 */
export function DateText({
  value,
  format = 'dateTime',
  className,
}: {
  readonly value: string | Date;
  readonly format?: DateFormat;
  readonly className?: string;
}) {
  const formatter = useFormatter();
  const date = typeof value === 'string' ? new Date(value) : value;
  return (
    <time dateTime={date.toISOString()} className={className}>
      {formatter.dateTime(date, format)}
    </time>
  );
}
