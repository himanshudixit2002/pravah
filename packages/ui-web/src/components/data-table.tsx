'use client';

import { useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import {
  columnVisibilityFeature,
  createColumnHelper,
  createSortedRowModel,
  flexRender,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ColumnVisibilityState,
  type OnChangeFn,
  type Row,
  type RowData,
  type RowSelectionState,
  type SortingState,
  type Table as TableInstance,
} from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ArrowDown, ArrowUp, ArrowUpDown, Settings2 } from 'lucide-react';
import { cn } from '../lib/cn';
import { mergeLabels } from '../lib/labels';
import { Button } from './button';
import { Checkbox } from './checkbox';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './dropdown-menu';
import { EmptyState } from './empty-state';
import { ErrorState } from './error-state';
import { Skeleton } from './skeleton';
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from './table';

/** The feature set every DataTable runs with; column defs are typed against it. */
export const dataTableFeatures = tableFeatures({
  rowSortingFeature,
  rowSelectionFeature,
  columnVisibilityFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    text: sortFn_text,
    basic: sortFn_basic,
    datetime: sortFn_datetime,
  },
});

export type DataTableFeatures = typeof dataTableFeatures;
export type DataTableColumn<TData extends RowData> = ColumnDef<DataTableFeatures, TData, unknown>;
export type DataTableInstance<TData extends RowData> = TableInstance<DataTableFeatures, TData>;

/** Typed column helper: `const col = createDataTableColumns<Invoice>(); col.accessor('total', { header: 'Total' })`. */
export function createDataTableColumns<TData extends RowData>() {
  return createColumnHelper<DataTableFeatures, TData>();
}

export interface DataTableLabels {
  empty: string;
  emptyDescription: string;
  error: string;
  retry: string;
  selectAll: string;
  selectRow: string;
  sortAscending: string;
  sortDescending: string;
  clearSort: string;
  columns: string;
  toggleColumns: string;
  selectedCount: (count: number) => string;
  loading: string;
}

const DEFAULT_LABELS: DataTableLabels = {
  empty: 'Nothing here yet',
  emptyDescription: 'When there is data, it will show up here.',
  error: 'We could not load this table',
  retry: 'Try again',
  selectAll: 'Select all rows',
  selectRow: 'Select row',
  sortAscending: 'Sort ascending',
  sortDescending: 'Sort descending',
  clearSort: 'Clear sorting',
  columns: 'Columns',
  toggleColumns: 'Toggle columns',
  selectedCount: (count) => `${count} selected`,
  loading: 'Loading rows',
};

export interface DataTableProps<TData extends RowData> extends Omit<
  HTMLAttributes<HTMLDivElement>,
  'children'
> {
  columns: readonly DataTableColumn<TData>[];
  data: readonly TData[];
  getRowId?: ((row: TData, index: number) => string) | undefined;
  /** Adds a leading checkbox column. */
  enableRowSelection?: boolean | ((row: Row<DataTableFeatures, TData>) => boolean) | undefined;
  rowSelection?: RowSelectionState | undefined;
  onRowSelectionChange?: OnChangeFn<RowSelectionState> | undefined;
  sorting?: SortingState | undefined;
  onSortingChange?: OnChangeFn<SortingState> | undefined;
  /** Sort on the server: the table stops sorting rows itself. */
  manualSorting?: boolean | undefined;
  columnVisibility?: ColumnVisibilityState | undefined;
  onColumnVisibilityChange?: OnChangeFn<ColumnVisibilityState> | undefined;
  loading?: boolean | undefined;
  /** Number of skeleton rows while loading. */
  loadingRows?: number | undefined;
  error?: ReactNode;
  onRetry?: (() => void | Promise<void>) | undefined;
  emptyState?: ReactNode;
  /** Renders rows with TanStack Virtual inside a scroll container of `height`. */
  virtualize?: boolean | undefined;
  height?: number | undefined;
  estimateRowHeight?: number | undefined;
  stickyHeader?: boolean | undefined;
  density?: 'comfortable' | 'compact' | undefined;
  onRowClick?: ((row: Row<DataTableFeatures, TData>) => void) | undefined;
  /** Toolbar slot rendered above the table; receives the table instance. */
  toolbar?: ((table: DataTableInstance<TData>) => ReactNode) | undefined;
  /** Shows a column-visibility menu in the toolbar area. */
  showColumnToggle?: boolean | undefined;
  caption?: string | undefined;
  labels?: Partial<DataTableLabels> | undefined;
}

function SortIcon({ direction }: { direction: false | 'asc' | 'desc' }) {
  if (direction === 'asc') return <ArrowUp className="size-3.5" aria-hidden="true" />;
  if (direction === 'desc') return <ArrowDown className="size-3.5" aria-hidden="true" />;
  return (
    <ArrowUpDown
      className="size-3.5 opacity-0 transition-opacity group-hover/sort:opacity-60 group-focus-visible/sort:opacity-60"
      aria-hidden="true"
    />
  );
}

export interface DataTableViewOptionsProps<TData extends RowData> {
  table: DataTableInstance<TData>;
  labels?: Partial<Pick<DataTableLabels, 'columns' | 'toggleColumns'>> | undefined;
}

/** Column visibility menu; reusable in custom toolbars. */
export function DataTableViewOptions<TData extends RowData>({
  table,
  labels: labelOverrides,
}: DataTableViewOptionsProps<TData>) {
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const columns = table.getAllLeafColumns().filter((column) => column.getCanHide());
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          leadingIcon={<Settings2 />}
          aria-label={labels.toggleColumns}
        >
          {labels.columns}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuLabel>{labels.toggleColumns}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {columns.map((column) => {
          const header = column.columnDef.header;
          return (
            <DropdownMenuCheckboxItem
              key={column.id}
              checked={column.getIsVisible()}
              onCheckedChange={(checked) => column.toggleVisibility(Boolean(checked))}
              onSelect={(event) => event.preventDefault()}
            >
              {typeof header === 'string' ? header : column.id}
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Sorting, column visibility, row selection, sticky header, loading/empty/error states and
 * optional virtualised rows, on TanStack Table v9. Pass controlled state to persist it.
 */
export function DataTable<TData extends RowData>({
  columns,
  data,
  getRowId,
  enableRowSelection,
  rowSelection,
  onRowSelectionChange,
  sorting,
  onSortingChange,
  manualSorting,
  columnVisibility,
  onColumnVisibilityChange,
  loading,
  loadingRows = 6,
  error,
  onRetry,
  emptyState,
  virtualize,
  height = 480,
  estimateRowHeight = 48,
  stickyHeader = true,
  density = 'comfortable',
  onRowClick,
  toolbar,
  showColumnToggle,
  caption,
  labels: labelOverrides,
  className,
  ...props
}: DataTableProps<TData>) {
  const labels = mergeLabels(DEFAULT_LABELS, labelOverrides);
  const [internalSelection, setInternalSelection] = useState<RowSelectionState>({});

  const selectionColumn: DataTableColumn<TData> | null = enableRowSelection
    ? {
        id: '__select',
        enableSorting: false,
        enableHiding: false,
        header: ({ table }) => (
          <Checkbox
            aria-label={labels.selectAll}
            checked={
              table.getIsAllRowsSelected()
                ? true
                : table.getIsSomeRowsSelected()
                  ? 'indeterminate'
                  : false
            }
            onCheckedChange={(checked) => table.toggleAllRowsSelected(checked === true)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={labels.selectRow}
            checked={row.getIsSelected()}
            disabled={!row.getCanSelect()}
            onCheckedChange={(checked) => row.toggleSelected(checked === true)}
            onClick={(event) => event.stopPropagation()}
          />
        ),
      }
    : null;

  const allColumns = selectionColumn ? [selectionColumn, ...columns] : [...columns];

  const state: {
    sorting?: SortingState;
    rowSelection?: RowSelectionState;
    columnVisibility?: ColumnVisibilityState;
  } = {};
  if (sorting !== undefined) state.sorting = sorting;
  if (columnVisibility !== undefined) state.columnVisibility = columnVisibility;
  state.rowSelection = rowSelection ?? internalSelection;

  const table = useTable({
    features: dataTableFeatures,
    columns: allColumns,
    data,
    ...(getRowId ? { getRowId } : {}),
    state,
    enableRowSelection: enableRowSelection ?? false,
    enableSortingRemoval: true,
    ...(manualSorting !== undefined ? { manualSorting } : {}),
    ...(onSortingChange ? { onSortingChange } : {}),
    ...(onColumnVisibilityChange ? { onColumnVisibilityChange } : {}),
    onRowSelectionChange: (updater) => {
      setInternalSelection(updater);
      onRowSelectionChange?.(updater);
    },
  });

  const rows = table.getRowModel().rows;
  const selectedCount = table.getSelectedRowIds().length;
  const visibleColumnCount = table.getVisibleLeafColumns().length;
  const scrollRef = useRef<HTMLDivElement>(null);
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Virtual returns unmemoisable getters by design; the compiler skips this component.
  const virtualizer = useVirtualizer({
    count: virtualize ? rows.length : 0,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 8,
  });
  const virtualRows = virtualize ? virtualizer.getVirtualItems() : [];
  const paddingTop = virtualize && virtualRows.length > 0 ? (virtualRows[0]?.start ?? 0) : 0;
  const paddingBottom =
    virtualize && virtualRows.length > 0
      ? virtualizer.getTotalSize() - (virtualRows[virtualRows.length - 1]?.end ?? 0)
      : 0;

  const renderRow = (row: Row<DataTableFeatures, TData>, style?: CSSProperties) => (
    <TableRow
      key={row.id}
      data-state={row.getIsSelected() ? 'selected' : undefined}
      onClick={onRowClick ? () => onRowClick(row) : undefined}
      onKeyDown={
        onRowClick
          ? (event) => {
              if (event.key === 'Enter' && event.target === event.currentTarget) onRowClick(row);
            }
          : undefined
      }
      tabIndex={onRowClick ? 0 : undefined}
      className={cn(onRowClick && 'focus-visible:bg-muted/60 cursor-pointer outline-none')}
      style={style}
    >
      {row.getVisibleCells().map((cell) => (
        <TableCell key={cell.id} className={cell.column.id === '__select' ? 'w-10' : undefined}>
          {flexRender(cell.column.columnDef.cell, cell.getContext())}
        </TableCell>
      ))}
    </TableRow>
  );

  const showToolbar = Boolean(toolbar) || Boolean(showColumnToggle) || selectedCount > 0;

  return (
    <div
      className={cn('flex flex-col gap-3', className)}
      aria-busy={loading ? true : undefined}
      {...props}
    >
      {showToolbar ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-muted-foreground flex items-center gap-2 text-sm">
            {selectedCount > 0 ? (
              <span aria-live="polite">{labels.selectedCount(selectedCount)}</span>
            ) : null}
            {toolbar?.(table)}
          </div>
          {showColumnToggle ? <DataTableViewOptions table={table} labels={labels} /> : null}
        </div>
      ) : null}
      <div
        ref={scrollRef}
        className={cn('border-border bg-card relative w-full overflow-auto rounded-xl border')}
        style={virtualize ? { height } : undefined}
      >
        <table data-density={density} className="w-full caption-bottom text-sm">
          {caption ? <caption className="sr-only">{caption}</caption> : null}
          <TableHeader sticky={stickyHeader}>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id} className="hover:bg-transparent">
                {headerGroup.headers.map((header) => {
                  const canSort = header.column.getCanSort();
                  const sorted = header.column.getIsSorted();
                  const next = header.column.getNextSortingOrder();
                  const sortLabel =
                    next === 'asc'
                      ? labels.sortAscending
                      : next === 'desc'
                        ? labels.sortDescending
                        : labels.clearSort;
                  return (
                    <TableHead
                      key={header.id}
                      colSpan={header.colSpan}
                      aria-sort={
                        sorted === 'asc'
                          ? 'ascending'
                          : sorted === 'desc'
                            ? 'descending'
                            : canSort
                              ? 'none'
                              : undefined
                      }
                    >
                      {header.isPlaceholder ? null : canSort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          aria-label={sortLabel}
                          className="group/sort hover:bg-muted focus-visible:ring-ring -ml-2 inline-flex h-8 items-center gap-1 rounded-md px-2 text-xs font-semibold tracking-wide uppercase transition-colors outline-none hover:text-foreground focus-visible:ring-2"
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <SortIcon direction={sorted} />
                        </button>
                      ) : (
                        flexRender(header.column.columnDef.header, header.getContext())
                      )}
                    </TableHead>
                  );
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: loadingRows }, (_, index) => (
                <TableRow key={`skeleton-${index}`} className="hover:bg-transparent">
                  {table.getVisibleLeafColumns().map((column) => (
                    <TableCell key={column.id}>
                      <Skeleton
                        shape="text"
                        className={cn(
                          'h-4',
                          column.id === '__select' ? 'size-4' : index % 2 === 0 ? 'w-3/4' : 'w-1/2',
                        )}
                      />
                    </TableCell>
                  ))}
                </TableRow>
              ))
            ) : error ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="p-0">
                  <ErrorState
                    title={labels.error}
                    description={typeof error === 'string' ? error : undefined}
                    onRetry={onRetry}
                    labels={{ retry: labels.retry }}
                    size="sm"
                    className="rounded-none border-0"
                  />
                </TableCell>
              </TableRow>
            ) : rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={visibleColumnCount} className="p-0">
                  {emptyState ?? (
                    <EmptyState
                      title={labels.empty}
                      description={labels.emptyDescription}
                      size="sm"
                      className="rounded-none border-0"
                    />
                  )}
                </TableCell>
              </TableRow>
            ) : virtualize ? (
              <>
                {paddingTop > 0 ? (
                  <tr aria-hidden="true">
                    <td style={{ height: paddingTop }} colSpan={visibleColumnCount} />
                  </tr>
                ) : null}
                {virtualRows.map((virtualRow) => {
                  const row = rows[virtualRow.index];
                  return row ? renderRow(row) : null;
                })}
                {paddingBottom > 0 ? (
                  <tr aria-hidden="true">
                    <td style={{ height: paddingBottom }} colSpan={visibleColumnCount} />
                  </tr>
                ) : null}
              </>
            ) : (
              rows.map((row) => renderRow(row))
            )}
          </TableBody>
        </table>
      </div>
      {loading ? <span className="sr-only">{labels.loading}</span> : null}
    </div>
  );
}
