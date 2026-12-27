'use client';

import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { Combobox } from '@pravah/ui-web/components/combobox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pravah/ui-web/components/dropdown-menu';
import { Input } from '@pravah/ui-web/components/input';
import { Label } from '@pravah/ui-web/components/label';
import { SimpleSelect } from '@pravah/ui-web/components/select';
import { Switch } from '@pravah/ui-web/components/switch';
import { Download, FileSpreadsheet, FileText, Sheet } from 'lucide-react';
import type { Route } from 'next';
import { useTranslations } from 'next-intl';
import { useId } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';
import { RangePicker } from '@/features/accounting/components/range-picker';
import { isIsoDate, type DateRange } from '@/features/accounting/shared/dates';

export const ALL_BRANCHES = 'all';

export interface ReportToolbarProps {
  readonly mode: 'range' | 'asOf';
  readonly range: DateRange;
  readonly asOf: string;
  readonly today: string;
  readonly fiscalYearStartMonth: number;
  readonly branches: readonly { readonly id: string; readonly name: string }[];
  readonly branchId: string | null;
  /** The plan includes multi-branch consolidation (needed for "all branches" with 2+ branches). */
  readonly canConsolidate: boolean;
  readonly compare: { readonly enabled: boolean } | null;
  readonly accounts: readonly { readonly id: string; readonly label: string }[] | null;
  readonly accountId: string | null;
  readonly exports: { readonly csv: Route; readonly pdf: Route } | null;
}

/**
 * The controls above a finance report, all in the URL: period or as-of date, branch (or every
 * branch, consolidated), comparison with the previous period, the account of a general ledger,
 * and the downloads (CSV and PDF; Excel arrives with the XLSX writer).
 */
export function ReportToolbar(props: ReportToolbarProps) {
  const t = useTranslations('dashboard.reports.toolbar');
  const id = useId();
  const { update, pending } = useTableUrl();
  const branchValue = props.branchId ?? ALL_BRANCHES;
  return (
    <div className="flex flex-col gap-3 print:hidden" aria-busy={pending}>
      <div className="flex flex-wrap items-end gap-3">
        {props.mode === 'range' ? (
          <RangePicker
            range={props.range}
            today={props.today}
            fiscalYearStartMonth={props.fiscalYearStartMonth}
          />
        ) : (
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-asof`}>{t('asOf')}</Label>
            <Input
              id={`${id}-asof`}
              type="date"
              value={props.asOf}
              max={props.today}
              onChange={(event) => {
                if (isIsoDate(event.target.value))
                  update({ filters: { asOf: event.target.value } });
              }}
            />
          </div>
        )}
        {props.branches.length > 1 ? (
          <div className="grid w-full gap-1.5 sm:w-52">
            <Label htmlFor={`${id}-branch`}>{t('branch')}</Label>
            <SimpleSelect
              id={`${id}-branch`}
              value={branchValue}
              onValueChange={(value) =>
                update({ filters: { branch: value === ALL_BRANCHES ? null : value } })
              }
              options={[
                {
                  value: ALL_BRANCHES,
                  label: t('consolidated'),
                  disabled: !props.canConsolidate,
                  ...(props.canConsolidate ? {} : { description: t('consolidationLocked') }),
                },
                ...props.branches.map((branch) => ({ value: branch.id, label: branch.name })),
              ]}
            />
          </div>
        ) : null}
        {props.accounts ? (
          <div className="grid w-full gap-1.5 sm:w-72">
            <span className="text-sm font-medium" id={`${id}-account-label`}>
              {t('account')}
            </span>
            <Combobox
              aria-labelledby={`${id}-account-label`}
              options={props.accounts.map((account) => ({
                value: account.id,
                label: account.label,
              }))}
              value={props.accountId}
              onValueChange={(value) => update({ filters: { account: value } })}
              labels={{
                placeholder: t('accountPlaceholder'),
                searchPlaceholder: t('accountSearch'),
                empty: t('noAccounts'),
              }}
            />
          </div>
        ) : null}
        {props.compare ? (
          <div className="flex items-center gap-2 pb-2">
            <Switch
              id={`${id}-compare`}
              checked={props.compare.enabled}
              onCheckedChange={(checked) => update({ filters: { compare: checked ? '1' : null } })}
            />
            <Label htmlFor={`${id}-compare`} className="font-normal">
              {t('compare')}
            </Label>
          </div>
        ) : null}
        {props.exports ? (
          <div className="ms-auto pb-0.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" leadingIcon={<Download />}>
                  {t('export')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <a href={props.exports.csv} download>
                    <Sheet aria-hidden="true" />
                    {t('csv')}
                  </a>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <a href={props.exports.pdf} download>
                    <FileText aria-hidden="true" />
                    {t('pdf')}
                  </a>
                </DropdownMenuItem>
                {/* TODO(later-xlsx-export): enable once reporting's XLSX renderer ships. */}
                <DropdownMenuItem disabled>
                  <FileSpreadsheet aria-hidden="true" />
                  {t('excel')}
                  <Badge variant="secondary" size="sm" className="ms-auto">
                    {t('comingSoon')}
                  </Badge>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>
    </div>
  );
}
