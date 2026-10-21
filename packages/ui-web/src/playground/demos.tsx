'use client';

import { useState, type ReactNode } from 'react';
import { Money as MoneyValue } from '@pravah/kernel';
import {
  Calendar as CalendarIcon,
  Download,
  Mail,
  Plus,
  Receipt,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { Button } from '../components/button';
import { Calendar, type DateRange } from '../components/calendar';
import { Combobox, type ComboboxOption } from '../components/combobox';
import { CommandPalette, type CommandGroup } from '../components/command-palette';
import { DataTable, createDataTableColumns } from '../components/data-table';
import { DatePicker, DateRangePicker } from '../components/date-picker';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/dialog';
import { ConfirmDialog } from '../components/alert-dialog';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from '../components/drawer';
import { FileDropzone } from '../components/file-dropzone';
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  useZodForm,
} from '../components/form';
import { Input } from '../components/input';
import { MoneyInput } from '../components/money-input';
import { NumberInput } from '../components/number-input';
import { OtpInput } from '../components/otp-input';
import { Pagination, LoadMore } from '../components/pagination';
import { PhoneInput } from '../components/phone-input';
import { Rating } from '../components/rating';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../components/sheet';
import { Slider } from '../components/slider';
import { Switch } from '../components/switch';
import { TagInput } from '../components/tag-input';
import { Toaster, toast } from '../components/toaster';
import { ThemeProvider, ThemeToggle } from '../components/theme';
import { memoryStorage } from '../lib/storage';
import { useConfetti } from '../components/confetti';
import { LiveDrawReveal } from '../motion/live-draw-reveal';
import { ScratchCard } from '../motion/scratch-card';
import { SpinWheel } from '../motion/spin-wheel';
import { AppShell } from '../layout/app-shell';
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '../layout/sidebar';
import { z } from 'zod';
import { Badge } from '../components/badge';
import { Stepper } from '../components/stepper';

/** Deterministic "today" so the playground renders identically on every visit. */
export const PLAYGROUND_TODAY = new Date(2026, 9, 21);

export const money = (minor: number) => MoneyValue.of(minor, 'INR');

export function StatefulInput({
  initial = '',
  ...props
}: { initial?: string } & Omit<React.ComponentProps<typeof Input>, 'value' | 'onChange'>) {
  const [value, setValue] = useState(initial);
  return <Input value={value} onChange={(event) => setValue(event.target.value)} {...props} />;
}

export function NumberDemo({
  stepper,
  unit,
  initial = 3,
}: {
  stepper?: boolean;
  unit?: string;
  initial?: number | null;
}) {
  const [value, setValue] = useState<number | null>(initial);
  return (
    <NumberInput
      aria-label="Quantity"
      value={value}
      onValueChange={setValue}
      min={0}
      max={99}
      stepper={stepper}
      unit={unit}
    />
  );
}

export function MoneyDemo({
  initial = null,
  invalid,
  disabled,
}: {
  initial?: string | null;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <div className="grid gap-1">
      <MoneyInput
        aria-label="Amount"
        value={value}
        onValueChange={setValue}
        invalid={invalid}
        disabled={disabled}
        placeholder="0.00"
      />
      <span className="text-muted-foreground text-xs">minor units: {value ?? '—'}</span>
    </div>
  );
}

export function PhoneDemo({
  initial = null,
  invalid,
}: {
  initial?: string | null;
  invalid?: boolean;
}) {
  const [value, setValue] = useState<string | null>(initial);
  const [valid, setValid] = useState(false);
  return (
    <div className="grid gap-1">
      <PhoneInput
        aria-label="Phone"
        value={value}
        onValueChange={(next, meta) => {
          setValue(next);
          setValid(meta.valid);
        }}
        invalid={invalid}
        placeholder="98765 43210"
      />
      <span className="text-muted-foreground text-xs">
        {value ?? '—'} {value ? (valid ? '✓ valid' : '✗ invalid') : ''}
      </span>
    </div>
  );
}

export function OtpDemo({
  invalid,
  disabled,
  secret,
  initial = '',
}: {
  invalid?: boolean;
  disabled?: boolean;
  secret?: boolean;
  initial?: string;
}) {
  const [value, setValue] = useState(initial);
  return (
    <OtpInput
      value={value}
      onValueChange={setValue}
      invalid={invalid}
      disabled={disabled}
      secret={secret}
      onComplete={(code) => toast.success(`Code ${code} entered`)}
    />
  );
}

const currencies: ComboboxOption[] = [
  { value: 'inr', label: 'Indian Rupee', description: 'INR · ₹', group: 'Popular' },
  { value: 'usd', label: 'US Dollar', description: 'USD · $', group: 'Popular' },
  { value: 'eur', label: 'Euro', description: 'EUR · €', group: 'Others' },
  {
    value: 'gbp',
    label: 'Pound Sterling',
    description: 'GBP · £',
    group: 'Others',
    disabled: true,
  },
  { value: 'aed', label: 'UAE Dirham', description: 'AED', group: 'Others' },
];

export function ComboboxDemo({
  multi,
  invalid,
  disabled,
  loading,
  initial,
}: {
  multi?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  loading?: boolean;
  initial?: string | null;
}) {
  const [single, setSingle] = useState<string | null>(initial ?? null);
  const [many, setMany] = useState<string[]>(initial ? [initial, 'usd'] : []);
  if (multi)
    return (
      <Combobox
        multi
        aria-label="Currencies"
        options={currencies}
        value={many}
        onValueChange={setMany}
        invalid={invalid}
        disabled={disabled}
        loading={loading}
      />
    );
  return (
    <Combobox
      aria-label="Currency"
      options={currencies}
      value={single}
      onValueChange={setSingle}
      invalid={invalid}
      disabled={disabled}
      loading={loading}
    />
  );
}

export function AsyncComboboxDemo() {
  const [value, setValue] = useState<string | null>(null);
  const [options, setOptions] = useState<ComboboxOption[]>([]);
  const [loading, setLoading] = useState(false);
  return (
    <Combobox
      aria-label="Customer"
      options={options}
      value={value}
      onValueChange={setValue}
      loading={loading}
      labels={{ placeholder: 'Search customers…', empty: 'Type to search' }}
      onSearch={(query) => {
        setLoading(true);
        return new Promise<void>((resolve) => {
          setTimeout(() => {
            setOptions(
              query
                ? ['Asha Traders', 'Bombay Bakers', 'Chai Point', 'Delhi Dairy']
                    .filter((name) => name.toLowerCase().includes(query.toLowerCase()))
                    .map((name) => ({ value: name, label: name }))
                : [],
            );
            setLoading(false);
            resolve();
          }, 400);
        });
      }}
    />
  );
}

export function SwitchDemo({
  label,
  description,
  initial = false,
  disabled,
  small,
}: {
  label?: string;
  description?: string;
  initial?: boolean;
  disabled?: boolean;
  small?: boolean;
}) {
  const [checked, setChecked] = useState(initial);
  return (
    <Switch
      label={label}
      description={description}
      checked={checked}
      onCheckedChange={setChecked}
      disabled={disabled}
      size={small ? 'sm' : 'md'}
      aria-label={label ? undefined : 'Toggle'}
    />
  );
}

export function SliderDemo({
  range,
  disabled,
  showValue,
}: {
  range?: boolean;
  disabled?: boolean;
  showValue?: boolean;
}) {
  const [value, setValue] = useState<number[]>(range ? [20, 80] : [40]);
  return (
    <Slider
      value={value}
      onValueChange={setValue}
      disabled={disabled}
      showValue={showValue}
      thumbLabels={range ? ['Minimum', 'Maximum'] : ['Discount']}
      formatValue={(v) => `${v}%`}
    />
  );
}

export function TagsDemo({
  initial = ['gst', 'retail'],
  max,
}: {
  initial?: string[];
  max?: number;
}) {
  const [tags, setTags] = useState<string[]>(initial);
  return (
    <TagInput
      value={tags}
      onChange={setTags}
      max={max}
      validate={(tag) => (tag.length > 12 ? 'Keep tags under 12 characters' : null)}
    />
  );
}

export function RatingDemo({ initial = 3 }: { initial?: number }) {
  const [value, setValue] = useState(initial);
  return <Rating value={value} onChange={setValue} />;
}

export function CalendarDemo({
  mode = 'single',
  months = 1,
}: {
  mode?: 'single' | 'range';
  months?: 1 | 2;
}) {
  const [date, setDate] = useState<Date | null>(new Date(2026, 9, 24));
  const [range, setRange] = useState<DateRange>({
    from: new Date(2026, 9, 5),
    to: new Date(2026, 9, 12),
  });
  if (mode === 'range')
    return (
      <Calendar
        mode="range"
        value={range}
        onValueChange={setRange}
        numberOfMonths={months}
        today={PLAYGROUND_TODAY}
      />
    );
  return (
    <Calendar
      mode="single"
      value={date}
      onValueChange={setDate}
      min={new Date(2026, 9, 3)}
      today={PLAYGROUND_TODAY}
    />
  );
}

export function DatePickerDemo({
  initial,
  invalid,
  disabled,
}: {
  initial?: Date | null;
  invalid?: boolean;
  disabled?: boolean;
}) {
  const [date, setDate] = useState<Date | null>(initial ?? null);
  return (
    <DatePicker
      aria-label="Due date"
      value={date}
      onValueChange={setDate}
      invalid={invalid}
      disabled={disabled}
      today={PLAYGROUND_TODAY}
      className="max-w-xs"
    />
  );
}

export function DateRangeDemo({ initial }: { initial?: DateRange }) {
  const [range, setRange] = useState<DateRange>(initial ?? { from: null, to: null });
  return (
    <DateRangePicker
      aria-label="Report period"
      value={range}
      onValueChange={setRange}
      today={PLAYGROUND_TODAY}
      className="max-w-sm"
      presets={[
        {
          label: 'This month',
          range: () => ({ from: new Date(2026, 9, 1), to: new Date(2026, 9, 31) }),
        },
        {
          label: 'Last 7 days',
          range: () => ({ from: new Date(2026, 9, 14), to: PLAYGROUND_TODAY }),
        },
      ]}
    />
  );
}

export function FilesDemo({ initial = [] }: { initial?: File[] }) {
  const [files, setFiles] = useState<File[]>(initial);
  return (
    <FileDropzone
      files={files}
      accept={['image/*', '.pdf']}
      maxSizeBytes={2 * 1024 * 1024}
      maxFiles={3}
      onFilesAccepted={(accepted) => setFiles((current) => [...current, ...accepted])}
      onRemove={(_, index) => setFiles((current) => current.filter((__, i) => i !== index))}
      progress={{ 'invoice.pdf': 60 }}
    />
  );
}

export function sampleFile(name: string, size: number, type: string): File {
  return new File([new Uint8Array(size)], name, { type });
}

const invoiceSchema = z.object({
  customer: z.string().min(2, 'Enter the customer name'),
  email: z.string().email('Enter a valid email'),
  notes: z.string().max(120, 'Keep notes under 120 characters').optional(),
});

export function FormDemo({ submitted }: { submitted?: boolean }) {
  const form = useZodForm({
    schema: invoiceSchema,
    defaultValues: { customer: submitted ? 'A' : '', email: submitted ? 'nope' : '', notes: '' },
  });
  return (
    <Form
      form={form}
      onSubmit={(values) => {
        toast.success(`Invoice for ${values.customer} saved`);
      }}
      className="max-w-md"
    >
      <FormField
        control={form.control}
        name="customer"
        render={({ field }) => (
          <FormItem>
            <FormLabel required>Customer</FormLabel>
            <FormControl>
              <Input placeholder="Chai Point" {...field} />
            </FormControl>
            <FormDescription>As it should appear on the invoice.</FormDescription>
            <FormMessage />
          </FormItem>
        )}
      />
      <FormField
        control={form.control}
        name="email"
        render={({ field }) => (
          <FormItem>
            <FormLabel required>Email</FormLabel>
            <FormControl>
              <Input type="email" placeholder="owner@chaipoint.in" prefix={<Mail />} {...field} />
            </FormControl>
            <FormMessage />
          </FormItem>
        )}
      />
      <div className="flex gap-2">
        <Button type="submit">Save invoice</Button>
        <Button type="button" variant="ghost" onClick={() => form.reset()}>
          Reset
        </Button>
        {submitted ? (
          <Button type="button" variant="outline" onClick={() => void form.trigger()}>
            Validate
          </Button>
        ) : null}
      </div>
    </Form>
  );
}

export function DialogDemo({ defaultOpen }: { defaultOpen?: boolean }) {
  return (
    <Dialog defaultOpen={defaultOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">Open dialog</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename branch</DialogTitle>
          <DialogDescription>This name shows on invoices and the storefront.</DialogDescription>
        </DialogHeader>
        <StatefulInput initial="Koramangala" aria-label="Branch name" />
        <DialogFooter>
          <Button variant="ghost">Cancel</Button>
          <Button>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDemo() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  return (
    <>
      <Button variant="destructive" onClick={() => setOpen(true)}>
        Void invoice
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Void this invoice?"
        description="A reversal entry is posted to the ledger. This cannot be undone."
        confirmLabel="Void invoice"
        destructive
        loading={loading}
        onConfirm={async () => {
          setLoading(true);
          await new Promise((resolve) => setTimeout(resolve, 800));
          setLoading(false);
          setOpen(false);
          toast.success('Invoice voided');
        }}
      />
    </>
  );
}

export function SheetDemo({ side = 'right' }: { side?: 'left' | 'right' | 'top' | 'bottom' }) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button variant="outline">Open {side} sheet</Button>
      </SheetTrigger>
      <SheetContent side={side}>
        <SheetHeader>
          <SheetTitle>Filters</SheetTitle>
          <SheetDescription>Narrow down the invoice list.</SheetDescription>
        </SheetHeader>
        <SwitchDemo label="Only unpaid" />
        <SwitchDemo label="Include drafts" />
      </SheetContent>
    </Sheet>
  );
}

export function DrawerDemo() {
  return (
    <Drawer>
      <DrawerTrigger asChild>
        <Button variant="outline">Open drawer</Button>
      </DrawerTrigger>
      <DrawerContent>
        <DrawerHeader>
          <DrawerTitle>Claim voucher</DrawerTitle>
          <DrawerDescription>Scan the invoice QR or enter the invoice number.</DrawerDescription>
        </DrawerHeader>
        <StatefulInput aria-label="Invoice number" placeholder="INV-2026-0042" />
        <Button className="mt-4">Claim</Button>
      </DrawerContent>
    </Drawer>
  );
}

export function ToastDemo() {
  return (
    <div className="flex flex-wrap gap-2">
      <Toaster />
      <Button variant="outline" onClick={() => toast('Saved as draft')}>
        Default
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.success('Invoice sent', { description: 'INV-0042 to Chai Point' })}
      >
        Success
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          toast.error('Payment failed', {
            description: 'Gateway timed out',
            action: { label: 'Retry', onClick: () => undefined },
          })
        }
      >
        Error
      </Button>
      <Button
        variant="outline"
        onClick={() => toast.warning('Stock is low', { description: '3 units left' })}
      >
        Warning
      </Button>
      <Button variant="outline" onClick={() => toast.info('New review received')}>
        Info
      </Button>
      <Button
        variant="outline"
        onClick={() =>
          void toast.promise(new Promise((resolve) => setTimeout(resolve, 1500)), {
            loading: 'Generating PDF…',
            success: 'PDF ready',
            error: 'Could not generate',
          })
        }
      >
        Promise
      </Button>
    </div>
  );
}

export function PaletteDemo() {
  const [open, setOpen] = useState(false);
  const groups: CommandGroup[] = [
    {
      id: 'actions',
      heading: 'Actions',
      items: [
        {
          id: 'invoice',
          label: 'Create invoice',
          icon: <Receipt />,
          shortcut: 'mod+i',
          onSelect: () => toast('Create invoice'),
        },
        {
          id: 'customer',
          label: 'Add customer',
          icon: <Users />,
          onSelect: () => toast('Add customer'),
        },
      ],
    },
    {
      id: 'go',
      heading: 'Go to',
      items: [
        {
          id: 'store',
          label: 'Storefront',
          icon: <Store />,
          keywords: ['shop', 'showcase'],
          onSelect: () => toast('Storefront'),
        },
        { id: 'wallet', label: 'Wallet', icon: <Wallet />, onSelect: () => toast('Wallet') },
      ],
    },
  ];
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        Open palette (⌘K)
      </Button>
      <CommandPalette
        open={open}
        onOpenChange={setOpen}
        groups={groups}
        providers={[
          (query) =>
            Promise.resolve({
              id: 'search',
              heading: 'Customers',
              items: ['Asha Traders', 'Bombay Bakers']
                .filter((n) => n.toLowerCase().includes(query.toLowerCase()))
                .map((n) => ({ id: n, label: n, onSelect: () => toast(n) })),
            }),
        ]}
      />
    </>
  );
}

interface InvoiceRow {
  id: string;
  number: string;
  customer: string;
  status: 'paid' | 'due' | 'overdue';
  total: number;
}

const col = createDataTableColumns<InvoiceRow>();
export const invoiceColumns = col.columns([
  col.accessor('number', { header: 'Invoice' }),
  col.accessor('customer', { header: 'Customer' }),
  col.accessor('status', {
    header: 'Status',
    cell: (info) => {
      const status = info.getValue();
      return (
        <Badge
          variant={status === 'paid' ? 'success' : status === 'overdue' ? 'destructive' : 'warning'}
          dot
        >
          {status}
        </Badge>
      );
    },
  }),
  col.accessor('total', {
    header: 'Total',
    cell: (info) => <span className="tabular-nums">{money(info.getValue()).format()}</span>,
  }),
]);

const FALLBACK_ROW: InvoiceRow = {
  id: '0',
  number: 'INV-0000',
  customer: 'Chai Point',
  status: 'paid',
  total: 0,
};

export const invoiceRows: InvoiceRow[] = Array.from({ length: 12 }, (_, i) => ({
  id: String(i + 1),
  number: `INV-00${(i + 1).toString().padStart(2, '0')}`,
  customer: ['Chai Point', 'Asha Traders', 'Bombay Bakers', 'Delhi Dairy'][i % 4] ?? 'Chai Point',
  status: (['paid', 'due', 'overdue'] as const)[i % 3] ?? 'paid',
  total: (i + 1) * 125_000,
}));

export function TableDemo({
  loading,
  error,
  empty,
  virtualize,
  selection,
}: {
  loading?: boolean;
  error?: boolean;
  empty?: boolean;
  virtualize?: boolean;
  selection?: boolean;
}) {
  const rows = empty
    ? []
    : virtualize
      ? Array.from({ length: 500 }, (_, i) => ({
          ...(invoiceRows[i % 12] ?? FALLBACK_ROW),
          id: String(i),
          number: `INV-${(i + 1).toString().padStart(4, '0')}`,
        }))
      : invoiceRows;
  return (
    <DataTable
      columns={invoiceColumns}
      data={rows}
      getRowId={(row) => row.id}
      loading={loading}
      error={error ? 'The invoices service timed out.' : undefined}
      onRetry={
        error
          ? () => {
              toast('Retrying…');
            }
          : undefined
      }
      enableRowSelection={selection}
      showColumnToggle
      virtualize={virtualize}
      height={360}
      caption="Invoices"
    />
  );
}

export function PaginationDemo({
  pageCount = 12,
  initial = 5,
}: {
  pageCount?: number;
  initial?: number;
}) {
  const [page, setPage] = useState(initial);
  return (
    <Pagination
      page={page}
      pageCount={pageCount}
      onPageChange={setPage}
      total={pageCount * 20}
      pageSize={20}
    />
  );
}

export function LoadMoreDemo({ done }: { done?: boolean }) {
  const [loaded, setLoaded] = useState(done ? 60 : 20);
  const [loading, setLoading] = useState(false);
  return (
    <LoadMore
      hasMore={loaded < 60}
      loading={loading}
      loaded={loaded}
      total={60}
      onLoadMore={() => {
        setLoading(true);
        setTimeout(() => {
          setLoaded((n) => Math.min(60, n + 20));
          setLoading(false);
        }, 600);
      }}
    />
  );
}

export function ThemeDemo({ variant }: { variant: 'menu' | 'switch' }) {
  return (
    <ThemeProvider storage={memoryStorage()} defaultTheme="light">
      <ThemeToggle variant={variant} />
    </ThemeProvider>
  );
}

export function ScratchDemo({ revealed }: { revealed?: boolean }) {
  const celebrate = useConfetti();
  return (
    <ScratchCard revealed={revealed} onRevealed={() => void celebrate({ preset: 'burst' })}>
      <div className="text-center">
        <p className="text-muted-foreground text-xs font-semibold tracking-widest uppercase">
          You won
        </p>
        <p className="font-display text-primary text-3xl font-extrabold">₹100 off</p>
      </div>
    </ScratchCard>
  );
}

const wheelSegments = [
  { id: 'a', label: '₹50' },
  { id: 'b', label: '₹100' },
  { id: 'c', label: 'Coffee' },
  { id: 'd', label: 'Try again' },
  { id: 'e', label: '₹200' },
  { id: 'f', label: '10% off' },
];

export function WheelDemo({ auto }: { auto?: boolean }) {
  const [target, setTarget] = useState<number | null>(auto ? 2 : null);
  const [spin, setSpin] = useState(0);
  const celebrate = useConfetti();
  return (
    <SpinWheel
      segments={wheelSegments}
      targetIndex={target}
      spinKey={spin}
      size={280}
      onSettled={(_, segment) =>
        void celebrate({
          preset: segment.label === 'Try again' ? 'burst' : 'celebrate',
          particleCount: 40,
        })
      }
      center={
        <Button
          size="sm"
          className="rounded-full"
          onClick={() => {
            setTarget((spin + 1) % wheelSegments.length);
            setSpin((n) => n + 1);
          }}
        >
          Spin
        </Button>
      }
    />
  );
}

export function DrawDemo({ autoStart }: { autoStart?: boolean }) {
  const [start, setStart] = useState(Boolean(autoStart));
  const celebrate = useConfetti();
  return (
    <div className="flex flex-col items-center gap-4">
      {!start ? <Button onClick={() => setStart(true)}>Run the draw</Button> : null}
      <LiveDrawReveal
        start={start}
        countdownSeconds={3}
        winners={[
          { id: '1', name: 'Priya Sharma', prize: 'Grand prize · ₹10,000 voucher' },
          { id: '2', name: 'Rahul Verma', prize: '₹2,000 voucher' },
          { id: '3', name: 'Ananya Iyer', prize: '₹500 voucher' },
        ]}
        onCelebrate={() => void celebrate({ preset: 'fireworks' })}
      />
    </div>
  );
}

export function ShellDemo() {
  return (
    <div className="border-border h-[32rem] overflow-hidden rounded-xl border">
      <AppShell
        className="h-full min-h-0"
        sidebarProps={{ storage: memoryStorage(), shortcut: null }}
        sidebar={
          <Sidebar className="h-full">
            <SidebarHeader>
              <span className="font-display text-primary text-lg font-bold">Pravah</span>
            </SidebarHeader>
            <SidebarContent>
              <SidebarGroup>
                <SidebarGroupLabel>Business</SidebarGroupLabel>
                <SidebarMenu>
                  <SidebarMenuItem>
                    <SidebarMenuButton icon={<Receipt />} active>
                      Invoices
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      icon={<Users />}
                      badge={
                        <Badge variant="secondary" size="sm">
                          12
                        </Badge>
                      }
                    >
                      Customers
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                  <SidebarMenuItem>
                    <SidebarMenuButton icon={<Store />}>Storefront</SidebarMenuButton>
                  </SidebarMenuItem>
                </SidebarMenu>
              </SidebarGroup>
            </SidebarContent>
            <SidebarFooter>
              <SidebarMenuButton icon={<Wallet />}>Wallet</SidebarMenuButton>
            </SidebarFooter>
          </Sidebar>
        }
        topbar={<span className="text-sm font-medium">Invoices</span>}
      >
        <Stepper
          steps={[
            { id: '1', title: 'Details' },
            { id: '2', title: 'Items' },
            { id: '3', title: 'Review' },
          ]}
          activeIndex={1}
        />
        <div className="mt-6 flex gap-2">
          <Button leadingIcon={<Plus />}>New invoice</Button>
          <Button variant="outline" leadingIcon={<Download />}>
            Export
          </Button>
        </div>
      </AppShell>
    </div>
  );
}

export function Frame({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={className ?? 'flex flex-wrap items-center gap-3'}>{children}</div>;
}

export const calendarIcon = <CalendarIcon />;
