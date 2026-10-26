import type { ReactNode } from 'react';
import {
  ArrowRight,
  Bell,
  Check,
  Copy,
  Download,
  Gift,
  IndianRupee,
  Mail,
  Receipt,
  Search,
  Settings2,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../components/accordion';
import { Avatar, AvatarFallback, AvatarGroup, AvatarImage } from '../components/avatar';
import { Badge } from '../components/badge';
import { Breadcrumbs } from '../components/breadcrumb';
import { Button } from '../components/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../components/card';
import { AreaChart, BarChart, DonutChart, Sparkline } from '../components/charts';
import { Checkbox } from '../components/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../components/collapsible';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '../components/context-menu';
import { CountdownTimer } from '../components/countdown-timer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../components/dropdown-menu';
import { EmptyState } from '../components/empty-state';
import { ErrorState } from '../components/error-state';
import { IconButton } from '../components/icon-button';
import { Input } from '../components/input';
import { Kbd } from '../components/kbd';
import { Label } from '../components/label';
import { Money } from '../components/money';
import { PageHeader } from '../components/page-header';
import { Popover, PopoverContent, PopoverTrigger } from '../components/popover';
import { Progress } from '../components/progress';
import { QrCodeImage } from '../components/qr-code-image';
import { RadioCard, RadioGroup, RadioGroupItem } from '../components/radio-group';
import { Rating } from '../components/rating';
import { ScrollArea } from '../components/scroll-area';
import { Section } from '../components/section';
import { SimpleSelect } from '../components/select';
import { Separator } from '../components/separator';
import { Skeleton, SkeletonText } from '../components/skeleton';
import { Spinner } from '../components/spinner';
import { Switch } from '../components/switch';
import { StatCard } from '../components/stat-card';
import { Stepper } from '../components/stepper';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/table';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/tabs';
import { Textarea } from '../components/textarea';
import { Timeline } from '../components/timeline';
import { Tooltip, TooltipContent, TooltipTrigger } from '../components/tooltip';
import { Container } from '../layout/container';
import { Grid, Stack } from '../layout/grid';
import { AnimatedNumber } from '../motion/animated-number';
import { NumberTicker } from '../motion/number-ticker';
import { PageTransition } from '../motion/page-transition';
import { ScrollReveal } from '../motion/scroll-reveal';
import { SharedLayoutCard } from '../motion/shared-layout-card';
import { VoucherCard } from '../motion/voucher-card';
import {
  AsyncComboboxDemo,
  CalendarDemo,
  ComboboxDemo,
  ConfirmDemo,
  DatePickerDemo,
  DateRangeDemo,
  DialogDemo,
  DrawDemo,
  DrawerDemo,
  FilesDemo,
  FormDemo,
  Frame,
  LoadMoreDemo,
  MoneyDemo,
  NumberDemo,
  OtpDemo,
  PaginationDemo,
  PaletteDemo,
  PhoneDemo,
  RatingDemo,
  ScratchDemo,
  SheetDemo,
  ShellDemo,
  SliderDemo,
  StatefulInput,
  SwitchDemo,
  TableDemo,
  TagsDemo,
  ThemeDemo,
  ToastDemo,
  WheelDemo,
} from './demos';
import { PLAYGROUND_TODAY, money, sampleFile } from './fixtures';

export interface PlaygroundState {
  label: string;
  render: () => ReactNode;
}

export interface PlaygroundEntry {
  id: string;
  name: string;
  group: PlaygroundGroup;
  states: readonly PlaygroundState[];
}

export const playgroundGroups = [
  'Actions',
  'Inputs',
  'Display',
  'Navigation',
  'Overlays',
  'Data',
  'Motion',
  'Layout',
] as const;
export type PlaygroundGroup = (typeof playgroundGroups)[number];

const entry = (
  id: string,
  name: string,
  group: PlaygroundGroup,
  states: readonly PlaygroundState[],
): PlaygroundEntry => ({ id, name, group, states });

const QR_DATA_URL =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 21 21" shape-rendering="crispEdges"><rect width="21" height="21" fill="#fff"/><path fill="#000" d="M0 0h7v1H0zM0 1h1v1H0zM6 1h1v1H6zM0 2h1v1H0zM2 2h3v1H2zM6 2h1v1H6zM0 3h1v1H0zM2 3h3v1H2zM6 3h1v1H6zM0 4h1v1H0zM2 4h3v1H2zM6 4h1v1H6zM0 5h1v1H0zM6 5h1v1H6zM0 6h7v1H0zM14 0h7v1h-7zM14 1h1v1h-1zM20 1h1v1h-1zM14 2h1v1h-1zM16 2h3v1h-3zM20 2h1v1h-1zM14 3h1v1h-1zM16 3h3v1h-3zM20 3h1v1h-1zM14 4h1v1h-1zM16 4h3v1h-3zM20 4h1v1h-1zM14 5h1v1h-1zM20 5h1v1h-1zM14 6h7v1h-7zM0 14h7v1H0zM0 15h1v1H0zM6 15h1v1H6zM0 16h1v1H0zM2 16h3v1H2zM6 16h1v1H6zM0 17h1v1H0zM2 17h3v1H2zM6 17h1v1H6zM0 18h1v1H0zM2 18h3v1H2zM6 18h1v1H6zM0 19h1v1H0zM6 19h1v1H6zM0 20h7v1H0zM9 1h1v1H9zM9 3h2v1H9zM10 5h1v1h-1zM8 8h2v1H8zM12 8h3v1h-3zM17 8h2v1h-2zM9 10h3v1H9zM14 10h2v1h-2zM19 10h2v1h-2zM8 12h1v1H8zM11 12h2v1h-2zM15 12h4v1h-4zM9 14h2v1H9zM13 14h1v1h-1zM16 15h3v1h-3zM10 16h3v1h-3zM14 17h2v1h-2zM18 17h3v1h-3zM9 18h1v1H9zM12 19h3v1h-3zM17 20h2v1h-2z"/></svg>',
  );

const chartData = [
  { month: 'Apr', revenue: 420000, expenses: 310000 },
  { month: 'May', revenue: 510000, expenses: 320000 },
  { month: 'Jun', revenue: 480000, expenses: 350000 },
  { month: 'Jul', revenue: 620000, expenses: 360000 },
  { month: 'Aug', revenue: 700000, expenses: 390000 },
  { month: 'Sep', revenue: 660000, expenses: 410000 },
];

const donutData = [
  { name: 'UPI', value: 58 },
  { name: 'Cards', value: 22 },
  { name: 'Cash', value: 14 },
  { name: 'Wallet', value: 6 },
];

const expiry = new Date(PLAYGROUND_TODAY.getTime() + 3 * 86_400_000 + 5 * 3_600_000);

/**
 * Every component in every state. `apps/web` renders this on `/design`, once per theme, without
 * knowing component internals.
 */
export const playgroundCatalog: PlaygroundEntry[] = [
  entry('button', 'Button', 'Actions', [
    {
      label: 'Variants',
      render: () => (
        <Frame>
          <Button>Default</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="outline">Outline</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="destructive">Destructive</Button>
          <Button variant="link">Link</Button>
          <Button variant="accent">Accent</Button>
        </Frame>
      ),
    },
    {
      label: 'Sizes',
      render: () => (
        <Frame>
          <Button size="sm">Small</Button>
          <Button size="md">Medium</Button>
          <Button size="lg">Large</Button>
          <Button size="icon" aria-label="Download">
            <Download />
          </Button>
        </Frame>
      ),
    },
    {
      label: 'With icons',
      render: () => (
        <Frame>
          <Button leadingIcon={<Receipt />}>New invoice</Button>
          <Button variant="outline" trailingIcon={<ArrowRight />}>
            Continue
          </Button>
        </Frame>
      ),
    },
    {
      label: 'Loading',
      render: () => (
        <Frame>
          <Button loading loadingLabel="Saving">
            Save
          </Button>
          <Button variant="outline" loading>
            Export
          </Button>
          <Button size="sm" loading>
            Send
          </Button>
        </Frame>
      ),
    },
    {
      label: 'Disabled',
      render: () => (
        <Frame>
          <Button disabled>Default</Button>
          <Button variant="outline" disabled>
            Outline
          </Button>
          <Button variant="destructive" disabled>
            Delete
          </Button>
        </Frame>
      ),
    },
    { label: 'Full width', render: () => <Button fullWidth>Pay ₹1,250.00</Button> },
    {
      label: 'As link',
      render: () => (
        <Button asChild variant="link">
          <a href="#invoices">Open invoices</a>
        </Button>
      ),
    },
  ]),
  entry('icon-button', 'IconButton', 'Actions', [
    {
      label: 'Sizes',
      render: () => (
        <Frame>
          <IconButton label="Copy" size="sm">
            <Copy />
          </IconButton>
          <IconButton label="Copy">
            <Copy />
          </IconButton>
          <IconButton label="Copy" size="lg">
            <Copy />
          </IconButton>
        </Frame>
      ),
    },
    {
      label: 'Variants',
      render: () => (
        <Frame>
          <IconButton label="Notifications" variant="outline">
            <Bell />
          </IconButton>
          <IconButton label="Settings" variant="secondary">
            <Settings2 />
          </IconButton>
          <IconButton label="Delete" variant="destructive">
            <Receipt />
          </IconButton>
        </Frame>
      ),
    },
    {
      label: 'Disabled and loading',
      render: () => (
        <Frame>
          <IconButton label="Copy" disabled>
            <Copy />
          </IconButton>
          <IconButton label="Copy" loading>
            <Copy />
          </IconButton>
        </Frame>
      ),
    },
  ]),
  entry('input', 'Input', 'Inputs', [
    {
      label: 'Default',
      render: () => <StatefulInput placeholder="Customer name" aria-label="Customer name" />,
    },
    {
      label: 'With label',
      render: () => (
        <div className="grid gap-2">
          <Label htmlFor="pg-input-gst" required>
            GSTIN
          </Label>
          <StatefulInput id="pg-input-gst" placeholder="22AAAAA0000A1Z5" />
        </div>
      ),
    },
    {
      label: 'Prefix and suffix',
      render: () => (
        <Frame className="grid gap-3">
          <StatefulInput prefix={<Search />} placeholder="Search invoices" aria-label="Search" />
          <StatefulInput
            prefix={<IndianRupee />}
            suffix={<span>INR</span>}
            placeholder="0.00"
            aria-label="Amount"
          />
        </Frame>
      ),
    },
    {
      label: 'Sizes',
      render: () => (
        <Frame className="grid gap-3">
          <StatefulInput size="sm" placeholder="Small" aria-label="Small" />
          <StatefulInput size="md" placeholder="Medium" aria-label="Medium" />
          <StatefulInput size="lg" placeholder="Large" aria-label="Large" />
        </Frame>
      ),
    },
    {
      label: 'Error',
      render: () => (
        <StatefulInput
          invalid
          initial="not-an-email"
          aria-label="Email"
          aria-describedby="pg-input-error"
        />
      ),
    },
    {
      label: 'Success',
      render: () => (
        <StatefulInput state="success" initial="priya@chaipoint.in" aria-label="Email" />
      ),
    },
    {
      label: 'Disabled and read-only',
      render: () => (
        <Frame className="grid gap-3">
          <Input disabled value="Disabled" readOnly aria-label="Disabled" />
          <Input readOnly value="Read only" aria-label="Read only" />
        </Frame>
      ),
    },
  ]),
  entry('textarea', 'Textarea', 'Inputs', [
    {
      label: 'Default',
      render: () => <Textarea placeholder="Notes for the customer" aria-label="Notes" />,
    },
    {
      label: 'Auto-resize with count',
      render: () => (
        <Textarea
          autoResize
          showCount
          maxLength={120}
          defaultValue="Thanks for shopping with us!"
          aria-label="Notes"
        />
      ),
    },
    {
      label: 'Error',
      render: () => <Textarea invalid defaultValue="Too long…" aria-label="Notes" />,
    },
    {
      label: 'Disabled',
      render: () => <Textarea disabled defaultValue="Disabled" aria-label="Notes" />,
    },
  ]),
  entry('number-input', 'NumberInput', 'Inputs', [
    { label: 'Default', render: () => <NumberDemo /> },
    { label: 'Stepper with unit', render: () => <NumberDemo stepper unit="kg" /> },
    { label: 'Empty', render: () => <NumberDemo initial={null} stepper /> },
  ]),
  entry('money-input', 'MoneyInput', 'Inputs', [
    { label: 'Empty', render: () => <MoneyDemo /> },
    { label: 'With value', render: () => <MoneyDemo initial="12345650" /> },
    { label: 'Error', render: () => <MoneyDemo initial="50" invalid /> },
    { label: 'Disabled', render: () => <MoneyDemo initial="99900" disabled /> },
  ]),
  entry('phone-input', 'PhoneInput', 'Inputs', [
    { label: 'Empty (+91)', render: () => <PhoneDemo /> },
    { label: 'Valid', render: () => <PhoneDemo initial="+919876543210" /> },
    { label: 'Error', render: () => <PhoneDemo initial="+9112" invalid /> },
  ]),
  entry('otp-input', 'OtpInput', 'Inputs', [
    { label: 'Empty', render: () => <OtpDemo /> },
    { label: 'Partially filled', render: () => <OtpDemo initial="123" /> },
    { label: 'Error', render: () => <OtpDemo initial="123456" invalid /> },
    { label: 'Secret', render: () => <OtpDemo initial="1234" secret /> },
    { label: 'Disabled', render: () => <OtpDemo initial="123456" disabled /> },
  ]),
  entry('select', 'Select', 'Inputs', [
    {
      label: 'Default',
      render: () => (
        <SimpleSelect
          aria-label="Plan"
          placeholder="Choose a plan"
          options={[
            { value: 'free', label: 'Free' },
            { value: 'growth', label: 'Growth', description: '₹999 / month' },
            { value: 'pro', label: 'Pro', description: '₹2,499 / month' },
          ]}
        />
      ),
    },
    {
      label: 'With value',
      render: () => (
        <SimpleSelect
          aria-label="Plan"
          defaultValue="growth"
          options={[
            { value: 'free', label: 'Free' },
            { value: 'growth', label: 'Growth' },
            { value: 'pro', label: 'Pro', disabled: true },
          ]}
        />
      ),
    },
    {
      label: 'Sizes',
      render: () => (
        <Frame className="grid gap-3">
          <SimpleSelect
            aria-label="Small"
            size="sm"
            placeholder="Small"
            options={[{ value: 'a', label: 'A' }]}
          />
          <SimpleSelect
            aria-label="Large"
            size="lg"
            placeholder="Large"
            options={[{ value: 'a', label: 'A' }]}
          />
        </Frame>
      ),
    },
    {
      label: 'Error',
      render: () => (
        <SimpleSelect
          aria-label="Plan"
          invalid
          placeholder="Required"
          options={[{ value: 'a', label: 'A' }]}
        />
      ),
    },
    {
      label: 'Disabled',
      render: () => (
        <SimpleSelect
          aria-label="Plan"
          disabled
          placeholder="Disabled"
          options={[{ value: 'a', label: 'A' }]}
        />
      ),
    },
  ]),
  entry('combobox', 'Combobox', 'Inputs', [
    { label: 'Single', render: () => <ComboboxDemo /> },
    { label: 'With value', render: () => <ComboboxDemo initial="inr" /> },
    { label: 'Multi', render: () => <ComboboxDemo multi initial="inr" /> },
    { label: 'Async options', render: () => <AsyncComboboxDemo /> },
    { label: 'Loading', render: () => <ComboboxDemo loading /> },
    { label: 'Error', render: () => <ComboboxDemo invalid /> },
    { label: 'Disabled', render: () => <ComboboxDemo disabled initial="usd" /> },
  ]),
  entry('checkbox', 'Checkbox', 'Inputs', [
    {
      label: 'States',
      render: () => (
        <Frame>
          <Checkbox aria-label="Unchecked" />
          <Checkbox defaultChecked aria-label="Checked" />
          <Checkbox checked="indeterminate" aria-label="Indeterminate" />
          <Checkbox disabled aria-label="Disabled" />
          <Checkbox disabled defaultChecked aria-label="Disabled checked" />
          <Checkbox invalid aria-label="Invalid" />
        </Frame>
      ),
    },
    {
      label: 'With label',
      render: () => (
        <Checkbox
          label="Send a copy to the customer"
          description="Uses the email on the invoice."
          defaultChecked
        />
      ),
    },
  ]),
  entry('radio-group', 'RadioGroup', 'Inputs', [
    {
      label: 'Vertical',
      render: () => (
        <RadioGroup defaultValue="upi">
          <RadioGroupItem value="upi" label="UPI" description="Instant, no fees" />
          <RadioGroupItem value="card" label="Card" />
          <RadioGroupItem value="cash" label="Cash" disabled />
        </RadioGroup>
      ),
    },
    {
      label: 'Horizontal',
      render: () => (
        <RadioGroup orientation="horizontal" defaultValue="b2c">
          <RadioGroupItem value="b2c" label="B2C" />
          <RadioGroupItem value="b2b" label="B2B" />
        </RadioGroup>
      ),
    },
    {
      label: 'Cards',
      render: () => (
        <RadioGroup defaultValue="growth" className="gap-2">
          <RadioCard
            value="free"
            title="Free"
            description="Up to 50 invoices a month"
            icon={<Receipt />}
          />
          <RadioCard
            value="growth"
            title="Growth"
            description="Unlimited invoices, GST reports"
            icon={<Trophy />}
          />
          <RadioCard
            value="pro"
            title="Pro"
            description="Multi-branch, accountant workspace"
            icon={<Users />}
            disabled
          />
        </RadioGroup>
      ),
    },
    {
      label: 'Error',
      render: () => (
        <RadioGroup invalid>
          <RadioGroupItem value="a" label="Option A" />
          <RadioGroupItem value="b" label="Option B" />
        </RadioGroup>
      ),
    },
  ]),
  entry('switch', 'Switch', 'Inputs', [
    {
      label: 'States',
      render: () => (
        <Frame>
          <SwitchDemo />
          <SwitchDemo initial />
          <Switch disabled aria-label="Disabled" />
          <Switch disabled defaultChecked aria-label="Disabled on" />
          <SwitchDemo initial small />
        </Frame>
      ),
    },
    {
      label: 'With label',
      render: () => (
        <SwitchDemo
          label="Accept online payments"
          description="Customers can pay invoices with UPI and cards."
          initial
        />
      ),
    },
  ]),
  entry('slider', 'Slider', 'Inputs', [
    { label: 'Single', render: () => <SliderDemo showValue /> },
    { label: 'Range', render: () => <SliderDemo range showValue /> },
    { label: 'Disabled', render: () => <SliderDemo disabled /> },
  ]),
  entry('label', 'Label', 'Inputs', [
    {
      label: 'Variants',
      render: () => (
        <Frame className="grid gap-3">
          <Label>Default</Label>
          <Label required>Required</Label>
          <Label hint="(optional)">With hint</Label>
        </Frame>
      ),
    },
  ]),
  entry('tag-input', 'TagInput', 'Inputs', [
    { label: 'With tags', render: () => <TagsDemo /> },
    { label: 'Empty', render: () => <TagsDemo initial={[]} /> },
    { label: 'Limit reached', render: () => <TagsDemo initial={['a', 'b', 'c']} max={3} /> },
  ]),
  entry('file-dropzone', 'FileDropzone', 'Inputs', [
    { label: 'Empty', render: () => <FilesDemo /> },
    {
      label: 'With files and progress',
      render: () => (
        <FilesDemo
          initial={[
            sampleFile('invoice.pdf', 240_000, 'application/pdf'),
            sampleFile('logo.png', 48_000, 'image/png'),
          ]}
        />
      ),
    },
  ]),
  entry('rating', 'Rating', 'Inputs', [
    {
      label: 'Read-only',
      render: () => (
        <Frame>
          <Rating value={4.3} showValue count={128} />
          <Rating value={2.5} size="sm" />
          <Rating value={5} size="lg" />
        </Frame>
      ),
    },
    { label: 'Input', render: () => <RatingDemo /> },
    { label: 'Disabled', render: () => <Rating value={3} onChange={() => undefined} disabled /> },
  ]),
  entry('form', 'Form', 'Inputs', [
    { label: 'Default', render: () => <FormDemo /> },
    { label: 'With errors', render: () => <FormDemo submitted /> },
  ]),
  entry('calendar', 'Calendar', 'Inputs', [
    { label: 'Single with min date', render: () => <CalendarDemo /> },
    { label: 'Range, two months', render: () => <CalendarDemo mode="range" months={2} /> },
  ]),
  entry('date-picker', 'DatePicker', 'Inputs', [
    { label: 'Empty', render: () => <DatePickerDemo /> },
    { label: 'With value', render: () => <DatePickerDemo initial={new Date(2026, 9, 28)} /> },
    { label: 'Error', render: () => <DatePickerDemo invalid /> },
    {
      label: 'Disabled',
      render: () => <DatePickerDemo initial={new Date(2026, 9, 28)} disabled />,
    },
    {
      label: 'Range with presets',
      render: () => (
        <DateRangeDemo initial={{ from: new Date(2026, 9, 1), to: new Date(2026, 9, 21) }} />
      ),
    },
    { label: 'Range empty', render: () => <DateRangeDemo /> },
  ]),
  entry('card', 'Card', 'Display', [
    {
      label: 'Default',
      render: () => (
        <Card>
          <CardHeader>
            <CardTitle>Chai Point</CardTitle>
            <CardDescription>Koramangala · Open until 9 pm</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm">Masala chai, filter coffee and fresh bun maska.</p>
          </CardContent>
          <CardFooter>
            <Button size="sm">Follow</Button>
            <Button size="sm" variant="ghost">
              Share
            </Button>
          </CardFooter>
        </Card>
      ),
    },
    {
      label: 'Hover lift',
      render: () => (
        <Card hoverLift padding="md" interactive tabIndex={0}>
          <CardTitle>Hover me</CardTitle>
          <CardDescription>Lifts 2px with a larger shadow.</CardDescription>
        </Card>
      ),
    },
    {
      label: 'Padding sizes',
      render: () => (
        <Grid cols={{ base: 1, sm: 3 }}>
          <Card padding="sm">Small</Card>
          <Card padding="md">Medium</Card>
          <Card padding="lg">Large</Card>
        </Grid>
      ),
    },
  ]),
  entry('badge', 'Badge', 'Display', [
    {
      label: 'Variants',
      render: () => (
        <Frame>
          <Badge>Default</Badge>
          <Badge variant="secondary">Secondary</Badge>
          <Badge variant="outline">Outline</Badge>
          <Badge variant="success" dot>
            Paid
          </Badge>
          <Badge variant="warning" dot>
            Due
          </Badge>
          <Badge variant="destructive" dot>
            Overdue
          </Badge>
          <Badge variant="info">Info</Badge>
          <Badge variant="accent" icon={<Gift />}>
            Reward
          </Badge>
        </Frame>
      ),
    },
    {
      label: 'Sizes',
      render: () => (
        <Frame>
          <Badge size="sm">Small</Badge>
          <Badge size="md">Medium</Badge>
          <Badge size="lg">Large</Badge>
        </Frame>
      ),
    },
  ]),
  entry('avatar', 'Avatar', 'Display', [
    {
      label: 'Sizes',
      render: () => (
        <Frame>
          {(['xs', 'sm', 'md', 'lg', 'xl'] as const).map((size) => (
            <Avatar key={size} size={size}>
              <AvatarFallback>PS</AvatarFallback>
            </Avatar>
          ))}
        </Frame>
      ),
    },
    {
      label: 'Image with fallback',
      render: () => (
        <Frame>
          <Avatar>
            <AvatarImage
              src="data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="
              alt="Priya Sharma"
            />
            <AvatarFallback>PS</AvatarFallback>
          </Avatar>
          <Avatar>
            <AvatarImage src="/missing.png" alt="Rahul Verma" />
            <AvatarFallback>RV</AvatarFallback>
          </Avatar>
        </Frame>
      ),
    },
    {
      label: 'Group',
      render: () => (
        <AvatarGroup max={3}>
          {['PS', 'RV', 'AI', 'MK', 'ZD'].map((initials) => (
            <Avatar key={initials} size="sm">
              <AvatarFallback>{initials}</AvatarFallback>
            </Avatar>
          ))}
        </AvatarGroup>
      ),
    },
  ]),
  entry('kbd', 'Kbd', 'Display', [
    {
      label: 'Shortcuts',
      render: () => (
        <Frame>
          <Kbd shortcut="mod+k" />
          <Kbd shortcut="shift+enter" />
          <Kbd>Esc</Kbd>
        </Frame>
      ),
    },
  ]),
  entry('separator', 'Separator', 'Display', [
    {
      label: 'Horizontal and vertical',
      render: () => (
        <div className="grid gap-4">
          <Separator />
          <div className="flex h-8 items-center gap-3">
            <span>Invoices</span>
            <Separator orientation="vertical" />
            <span>Customers</span>
          </div>
          <Separator>or</Separator>
        </div>
      ),
    },
  ]),
  entry('skeleton', 'Skeleton', 'Display', [
    {
      label: 'Shapes',
      render: () => (
        <div className="flex items-center gap-4">
          <Skeleton shape="circle" className="size-12" />
          <div className="flex-1">
            <SkeletonText lines={3} />
          </div>
          <Skeleton className="h-20 w-32" />
        </div>
      ),
    },
  ]),
  entry('spinner', 'Spinner', 'Display', [
    {
      label: 'Sizes and tones',
      render: () => (
        <Frame>
          <Spinner size="xs" />
          <Spinner size="sm" />
          <Spinner />
          <Spinner size="lg" tone="primary" />
          <Spinner size="xl" tone="muted" />
        </Frame>
      ),
    },
  ]),
  entry('progress', 'Progress', 'Display', [
    {
      label: 'Values',
      render: () => (
        <div className="grid gap-4">
          <Progress value={25} label="Uploading" showValue />
          <Progress value={70} tone="success" size="sm" />
          <Progress value={90} tone="warning" size="lg" />
          <Progress value={100} tone="accent" />
        </div>
      ),
    },
    { label: 'Indeterminate', render: () => <Progress label="Generating report" /> },
  ]),
  entry('money', 'Money', 'Display', [
    {
      label: 'Formats',
      render: () => (
        <Frame className="grid gap-2 text-sm">
          <Money value={money(12345650)} />
          <Money value={money(12345650)} trimZeroFraction codeInsteadOfSymbol />
          <Money value={money(100000000)} locale="en-US" />
          <Money value={{ amount: '-250000', currency: 'INR' }} signed />
          <Money value={money(250000)} signed emphasis="strong" />
          <Money value={money(9999900)} emphasis="hero" />
        </Frame>
      ),
    },
  ]),
  entry('qr-code-image', 'QrCodeImage', 'Display', [
    {
      label: 'Default',
      render: () => (
        <QrCodeImage src={QR_DATA_URL} alt="Voucher code PRV-4821" caption="PRV-4821" />
      ),
    },
    {
      label: 'Loading',
      render: () => <QrCodeImage src={null} alt="Loading voucher" loading size={120} />,
    },
  ]),
  entry('countdown-timer', 'CountdownTimer', 'Display', [
    { label: 'Boxes', render: () => <CountdownTimer target={expiry} /> },
    {
      label: 'Compact and clock',
      render: () => (
        <Frame>
          <CountdownTimer target={expiry} variant="compact" />
          <CountdownTimer target={expiry} variant="clock" />
        </Frame>
      ),
    },
    { label: 'Expired', render: () => <CountdownTimer target={new Date(2020, 0, 1)} /> },
  ]),
  entry('empty-state', 'EmptyState', 'Display', [
    {
      label: 'Default',
      render: () => (
        <EmptyState
          title="No invoices yet"
          description="Create your first invoice and share it on WhatsApp in under a minute."
          action={<Button leadingIcon={<Receipt />}>New invoice</Button>}
          secondaryAction={<Button variant="ghost">Import</Button>}
        />
      ),
    },
    {
      label: 'Small',
      render: () => (
        <EmptyState
          size="sm"
          icon={<Search />}
          title="No results"
          description="Try a different search."
        />
      ),
    },
    {
      label: 'Large',
      render: () => (
        <EmptyState
          size="lg"
          icon={<Gift />}
          title="No campaigns running"
          description="Launch a voucher campaign to bring customers back."
          action={<Button variant="accent">Create campaign</Button>}
        />
      ),
    },
  ]),
  entry('error-state', 'ErrorState', 'Display', [
    {
      label: 'With retry',
      render: () => (
        <ErrorState onRetry={() => new Promise((resolve) => setTimeout(resolve, 800))} />
      ),
    },
    {
      label: 'With detail',
      render: () => (
        <ErrorState
          size="sm"
          title="Could not sync"
          description="The ledger service is unreachable."
          detail="FetchError: ECONNREFUSED 10.0.0.4:5432"
        />
      ),
    },
  ]),
  entry('page-header', 'PageHeader', 'Display', [
    {
      label: 'Full',
      render: () => (
        <PageHeader
          title="Invoices"
          description="Everything you have billed, with GST breakup and payment status."
          breadcrumbs={
            <Breadcrumbs
              items={[
                { label: 'Dashboard', href: '#' },
                { label: 'Sales', href: '#' },
                { label: 'Invoices' },
              ]}
            />
          }
          badge={<Badge variant="secondary">142</Badge>}
          actions={
            <>
              <Button variant="outline" leadingIcon={<Download />}>
                Export
              </Button>
              <Button leadingIcon={<Receipt />}>New invoice</Button>
            </>
          }
        />
      ),
    },
    { label: 'Minimal', render: () => <PageHeader title="Settings" /> },
  ]),
  entry('section', 'Section', 'Display', [
    {
      label: 'Plain',
      render: () => (
        <Section
          title="Tax settings"
          description="Rates applied to new line items."
          actions={
            <Button size="sm" variant="outline">
              Edit
            </Button>
          }
        >
          <p className="text-sm text-muted-foreground">GST 18% · Composition scheme off</p>
        </Section>
      ),
    },
    {
      label: 'Card',
      render: () => (
        <Section variant="card" title="Branches" headingLevel={3}>
          <p className="text-sm">Koramangala, Indiranagar</p>
        </Section>
      ),
    },
  ]),
  entry('stat-card', 'StatCard / KpiCard', 'Display', [
    {
      label: 'Grid',
      render: () => (
        <Grid cols={{ base: 1, sm: 2, lg: 4 }}>
          <StatCard
            label="Revenue (MTD)"
            value={<Money value={money(428000000)} trimZeroFraction />}
            delta={{ value: 12.4, caption: 'vs last month' }}
            icon={<IndianRupee />}
            sparkline={<Sparkline data={[3, 5, 4, 6, 8, 7, 9, 11]} label="Revenue trend" />}
          />
          <StatCard
            label="Invoices"
            value={142}
            delta={{ value: -3.1, caption: 'vs last month' }}
            icon={<Receipt />}
          />
          <StatCard
            label="Refund rate"
            value={2.1}
            format={(v) => `${v.toFixed(1)}%`}
            delta={{ value: -0.4, invert: true }}
            icon={<Wallet />}
          />
          <StatCard
            label="New customers"
            value={38}
            delta={{ value: 0 }}
            icon={<Users />}
            hint="This week"
          />
        </Grid>
      ),
    },
    {
      label: 'Tones',
      render: () => (
        <Grid cols={{ base: 1, sm: 2 }}>
          <StatCard
            tone="primary"
            label="Wallet balance"
            value={<Money value={money(1250000)} trimZeroFraction />}
            icon={<Wallet />}
          />
          <StatCard tone="accent" label="Rewards given" value={1280} icon={<Gift />} />
        </Grid>
      ),
    },
    {
      label: 'Loading',
      render: () => (
        <Grid cols={{ base: 1, sm: 2 }}>
          <StatCard label="Revenue" value={0} loading />
          <StatCard label="Invoices" value={0} loading icon={<Receipt />} />
        </Grid>
      ),
    },
  ]),
  entry('stepper', 'Stepper', 'Display', [
    {
      label: 'Horizontal',
      render: () => (
        <Stepper
          steps={[
            { id: '1', title: 'Business', description: 'Name and GSTIN' },
            { id: '2', title: 'Branches' },
            { id: '3', title: 'Team' },
            { id: '4', title: 'Go live' },
          ]}
          activeIndex={1}
          onStepClick={() => undefined}
        />
      ),
    },
    {
      label: 'Vertical with error',
      render: () => (
        <Stepper
          orientation="vertical"
          steps={[
            { id: '1', title: 'Upload invoice' },
            {
              id: '2',
              title: 'Verify amount',
              status: 'error',
              description: 'Amount does not match',
            },
            { id: '3', title: 'Claim voucher' },
          ]}
          activeIndex={1}
        />
      ),
    },
  ]),
  entry('timeline', 'Timeline', 'Display', [
    {
      label: 'Stacked',
      render: () => (
        <Timeline
          items={[
            {
              id: '1',
              title: 'Invoice created',
              time: '10:02',
              tone: 'primary',
              icon: <Receipt />,
            },
            {
              id: '2',
              title: 'Sent on WhatsApp',
              description: 'to +91 98765 43210',
              time: '10:03',
              icon: <Mail />,
            },
            {
              id: '3',
              title: 'Paid via UPI',
              description: '₹1,250.00 received',
              time: '14:20',
              tone: 'success',
              icon: <Check />,
            },
          ]}
        />
      ),
    },
    {
      label: 'Split layout',
      render: () => (
        <Timeline
          layout="split"
          items={[
            { id: '1', title: 'Campaign launched', time: '1 Oct' },
            { id: '2', title: 'Draw scheduled', time: '15 Oct', tone: 'info' },
            {
              id: '3',
              title: 'Winner declared',
              time: '21 Oct',
              tone: 'warning',
              icon: <Trophy />,
            },
          ]}
        />
      ),
    },
  ]),
  entry('breadcrumb', 'Breadcrumb', 'Display', [
    {
      label: 'Trail',
      render: () => (
        <Breadcrumbs
          items={[
            { label: 'Dashboard', href: '#' },
            { label: 'Sales', href: '#' },
            { label: 'Invoices', href: '#' },
            { label: 'INV-0042' },
          ]}
        />
      ),
    },
  ]),
  entry('tabs', 'Tabs', 'Navigation', [
    {
      label: 'Pill',
      render: () => (
        <Tabs defaultValue="all">
          <TabsList>
            <TabsTrigger value="all">All</TabsTrigger>
            <TabsTrigger value="paid">Paid</TabsTrigger>
            <TabsTrigger value="due">Due</TabsTrigger>
            <TabsTrigger value="void" disabled>
              Void
            </TabsTrigger>
          </TabsList>
          <TabsContent value="all">All invoices</TabsContent>
          <TabsContent value="paid">Paid invoices</TabsContent>
          <TabsContent value="due">Due invoices</TabsContent>
        </Tabs>
      ),
    },
    {
      label: 'Underline',
      render: () => (
        <Tabs defaultValue="overview">
          <TabsList variant="underline">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="ledger">Ledger</TabsTrigger>
            <TabsTrigger value="gst">GST</TabsTrigger>
          </TabsList>
          <TabsContent value="overview">Overview</TabsContent>
          <TabsContent value="ledger">Ledger</TabsContent>
          <TabsContent value="gst">GST</TabsContent>
        </Tabs>
      ),
    },
    {
      label: 'Segment, full width',
      render: () => (
        <Tabs defaultValue="month">
          <TabsList variant="segment" fullWidth>
            <TabsTrigger value="week">Week</TabsTrigger>
            <TabsTrigger value="month">Month</TabsTrigger>
            <TabsTrigger value="year">Year</TabsTrigger>
          </TabsList>
        </Tabs>
      ),
    },
  ]),
  entry('accordion', 'Accordion', 'Navigation', [
    {
      label: 'Single',
      render: () => (
        <Accordion type="single" collapsible defaultValue="a">
          <AccordionItem value="a">
            <AccordionTrigger>How do customers claim a voucher?</AccordionTrigger>
            <AccordionContent>
              They scan the invoice QR or enter the invoice number in the app.
            </AccordionContent>
          </AccordionItem>
          <AccordionItem value="b">
            <AccordionTrigger>Can I run two campaigns at once?</AccordionTrigger>
            <AccordionContent>Yes, on the Growth plan and above.</AccordionContent>
          </AccordionItem>
          <AccordionItem value="c" disabled>
            <AccordionTrigger>Disabled item</AccordionTrigger>
            <AccordionContent>Hidden</AccordionContent>
          </AccordionItem>
        </Accordion>
      ),
    },
  ]),
  entry('collapsible', 'Collapsible', 'Navigation', [
    {
      label: 'Default',
      render: () => (
        <Collapsible defaultOpen>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm">
              Show GST breakup
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <div className="mt-2 rounded-md bg-muted p-3 text-sm">CGST ₹112.50 · SGST ₹112.50</div>
          </CollapsibleContent>
        </Collapsible>
      ),
    },
  ]),
  entry('scroll-area', 'ScrollArea', 'Navigation', [
    {
      label: 'Vertical',
      render: () => (
        <ScrollArea className="h-40 w-64 rounded-md border border-border p-3">
          <div className="grid gap-2 text-sm">
            {Array.from({ length: 20 }, (_, i) => (
              <span key={i}>Line item {i + 1}</span>
            ))}
          </div>
        </ScrollArea>
      ),
    },
    {
      label: 'Horizontal',
      render: () => (
        <ScrollArea orientation="horizontal" className="w-full rounded-md border border-border p-3">
          <div className="flex w-max gap-3">
            {Array.from({ length: 12 }, (_, i) => (
              <Card key={i} padding="sm" className="w-40">
                Product {i + 1}
              </Card>
            ))}
          </div>
        </ScrollArea>
      ),
    },
  ]),
  entry('pagination', 'Pagination / LoadMore', 'Navigation', [
    { label: 'Middle page', render: () => <PaginationDemo /> },
    { label: 'First page, few pages', render: () => <PaginationDemo pageCount={3} initial={1} /> },
    { label: 'Load more', render: () => <LoadMoreDemo /> },
    { label: 'All loaded', render: () => <LoadMoreDemo done /> },
  ]),
  entry('tooltip', 'Tooltip', 'Overlays', [
    {
      label: 'Sides',
      render: () => (
        <Frame>
          {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
            <Tooltip key={side}>
              <TooltipTrigger asChild>
                <Button variant="outline" size="sm">
                  {side}
                </Button>
              </TooltipTrigger>
              <TooltipContent side={side}>Tooltip on {side}</TooltipContent>
            </Tooltip>
          ))}
        </Frame>
      ),
    },
  ]),
  entry('popover', 'Popover', 'Overlays', [
    {
      label: 'Default',
      render: () => (
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline">Open popover</Button>
          </PopoverTrigger>
          <PopoverContent>
            <div className="grid gap-2">
              <p className="text-sm font-medium">Quick discount</p>
              <StatefulInput initial="10" suffix={<span>%</span>} aria-label="Discount" />
              <Button size="sm">Apply</Button>
            </div>
          </PopoverContent>
        </Popover>
      ),
    },
  ]),
  entry('dropdown-menu', 'DropdownMenu', 'Overlays', [
    {
      label: 'Default',
      render: () => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline">Actions</Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Invoice</DropdownMenuLabel>
            <DropdownMenuItem shortcut="mod+d">
              <Download /> Download PDF
            </DropdownMenuItem>
            <DropdownMenuItem>
              <Mail /> Send reminder
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              <Copy /> Duplicate
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive">
              <Receipt /> Void invoice
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ]),
  entry('context-menu', 'ContextMenu', 'Overlays', [
    {
      label: 'Right-click area',
      render: () => (
        <ContextMenu>
          <ContextMenuTrigger className="flex h-32 items-center justify-center rounded-lg border border-dashed border-border text-sm text-muted-foreground">
            Right-click here
          </ContextMenuTrigger>
          <ContextMenuContent>
            <ContextMenuItem shortcut="mod+c">
              <Copy /> Copy
            </ContextMenuItem>
            <ContextMenuItem>
              <Download /> Download
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem variant="destructive">Delete</ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
      ),
    },
  ]),
  entry('dialog', 'Dialog', 'Overlays', [{ label: 'Default', render: () => <DialogDemo /> }]),
  entry('alert-dialog', 'AlertDialog / ConfirmDialog', 'Overlays', [
    { label: 'Destructive confirm', render: () => <ConfirmDemo /> },
  ]),
  entry('sheet', 'Sheet', 'Overlays', [
    {
      label: 'Sides',
      render: () => (
        <Frame>
          <SheetDemo side="right" />
          <SheetDemo side="left" />
          <SheetDemo side="top" />
          <SheetDemo side="bottom" />
        </Frame>
      ),
    },
  ]),
  entry('drawer', 'Drawer', 'Overlays', [{ label: 'Bottom drawer', render: () => <DrawerDemo /> }]),
  entry('toaster', 'Toaster', 'Overlays', [{ label: 'Kinds', render: () => <ToastDemo /> }]),
  entry('command-palette', 'CommandPalette', 'Overlays', [
    { label: 'Groups, shortcuts, async provider', render: () => <PaletteDemo /> },
  ]),
  entry('table', 'Table', 'Data', [
    {
      label: 'Primitives',
      render: () => (
        <Table>
          <TableCaption>Recent payments</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Date</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Amount</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>21 Oct</TableCell>
              <TableCell>Chai Point</TableCell>
              <TableCell className="text-right">
                <Money value={money(125000)} />
              </TableCell>
            </TableRow>
            <TableRow data-state="selected">
              <TableCell>20 Oct</TableCell>
              <TableCell>Asha Traders</TableCell>
              <TableCell className="text-right">
                <Money value={money(980000)} />
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      ),
    },
    {
      label: 'Compact',
      render: () => (
        <Table density="compact">
          <TableHeader>
            <TableRow>
              <TableHead>SKU</TableHead>
              <TableHead>Stock</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {['A-100', 'A-101', 'A-102'].map((sku, i) => (
              <TableRow key={sku}>
                <TableCell>{sku}</TableCell>
                <TableCell>{12 - i}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ),
    },
  ]),
  entry('data-table', 'DataTable', 'Data', [
    { label: 'Sorting, selection, column toggle', render: () => <TableDemo selection /> },
    { label: 'Loading', render: () => <TableDemo loading /> },
    { label: 'Empty', render: () => <TableDemo empty /> },
    { label: 'Error', render: () => <TableDemo error /> },
    { label: 'Virtualised (500 rows)', render: () => <TableDemo virtualize /> },
  ]),
  entry('charts', 'Charts', 'Data', [
    {
      label: 'Area',
      render: () => (
        <AreaChart
          data={chartData}
          xKey="month"
          series={[
            { key: 'revenue', label: 'Revenue' },
            { key: 'expenses', label: 'Expenses' },
          ]}
          formatValue={(v) => money(v).format({ trimZeroFraction: true })}
        />
      ),
    },
    {
      label: 'Bar stacked',
      render: () => (
        <BarChart
          data={chartData}
          xKey="month"
          series={[
            { key: 'revenue', label: 'Revenue' },
            { key: 'expenses', label: 'Expenses' },
          ]}
          stacked
        />
      ),
    },
    {
      label: 'Bar vertical',
      render: () => (
        <BarChart
          layout="vertical"
          data={chartData.slice(0, 4)}
          xKey="month"
          series={[{ key: 'revenue', label: 'Revenue' }]}
        />
      ),
    },
    {
      label: 'Donut',
      render: () => (
        <DonutChart
          data={donutData}
          nameKey="name"
          valueKey="value"
          centerValue="₹4.2L"
          centerLabel="Collected"
          formatValue={(v) => `${v}%`}
        />
      ),
    },
    {
      label: 'Sparkline',
      render: () => (
        <div className="w-48">
          <Sparkline data={[4, 6, 5, 8, 7, 10, 9, 12]} label="Orders this week" />
        </div>
      ),
    },
    { label: 'Loading', render: () => <AreaChart data={[]} xKey="month" series={[]} loading /> },
  ]),
  entry('theme', 'ThemeToggle', 'Display', [
    {
      label: 'Menu and switch',
      render: () => (
        <Frame>
          <ThemeDemo variant="menu" />
          <ThemeDemo variant="switch" />
        </Frame>
      ),
    },
  ]),
  entry('animated-number', 'AnimatedNumber / NumberTicker', 'Motion', [
    {
      label: 'Counters',
      render: () => (
        <Frame className="flex gap-8 font-display text-4xl font-bold">
          <AnimatedNumber value={1284500} prefix="₹" />
          <AnimatedNumber value={98.6} format={(v) => v.toFixed(1)} suffix="%" />
          <NumberTicker value={2048} />
        </Frame>
      ),
    },
  ]),
  entry('scroll-reveal', 'ScrollReveal', 'Motion', [
    {
      label: 'Rise on view',
      render: () => (
        <ScrollReveal>
          <Card padding="md">
            <CardTitle>Revealed</CardTitle>
            <CardDescription>Fades and rises when scrolled into view.</CardDescription>
          </Card>
        </ScrollReveal>
      ),
    },
    {
      label: 'Staggered list',
      render: () => (
        <ScrollReveal stagger>
          <Grid cols={{ base: 1, sm: 3 }}>
            {['Invoices', 'Customers', 'Campaigns'].map((name) => (
              <ScrollReveal key={name}>
                <Card padding="sm">{name}</Card>
              </ScrollReveal>
            ))}
          </Grid>
        </ScrollReveal>
      ),
    },
  ]),
  entry('page-transition', 'PageTransition / SharedLayoutCard', 'Motion', [
    {
      label: 'Route wrapper',
      render: () => (
        <PageTransition routeKey="/design">
          <Card padding="md">Route content fades and rises on navigation.</Card>
        </PageTransition>
      ),
    },
    {
      label: 'Shared layout card',
      render: () => (
        <SharedLayoutCard layoutId="pg-shared" className="p-4">
          Same layoutId on list and detail views morphs between them (needs MotionProvider
          features=&quot;max&quot;).
        </SharedLayoutCard>
      ),
    },
  ]),
  entry('voucher-card', 'VoucherCard', 'Motion', [
    {
      label: 'Tiers',
      render: () => (
        <Grid cols={{ base: 1, lg: 3 }}>
          <VoucherCard
            tier="bronze"
            title="₹50 off"
            issuer="Chai Point"
            subtitle="On orders above ₹299"
            code="CHAI50"
            expiry={<CountdownTimer target={expiry} variant="compact" />}
            qr={<QrCodeImage src={QR_DATA_URL} alt="Voucher QR" size={72} />}
          />
          <VoucherCard
            tier="silver"
            title="Free coffee"
            issuer="Chai Point"
            status="claimed"
            code="COFFEE1"
            qr={<QrCodeImage src={QR_DATA_URL} alt="Voucher QR" size={72} />}
          />
          <VoucherCard
            tier="gold"
            title="₹500 off"
            issuer="Asha Traders"
            subtitle="Diwali special"
            code="DIWALI500"
            back="Valid at all branches until 31 Oct."
            qr={<QrCodeImage src={QR_DATA_URL} alt="Voucher QR" size={72} />}
          />
        </Grid>
      ),
    },
    {
      label: 'Statuses',
      render: () => (
        <Grid cols={{ base: 1, lg: 3 }}>
          <VoucherCard title="₹200 off" issuer="Chai Point" status="redeemed" code="X" />
          <VoucherCard title="₹200 off" issuer="Chai Point" status="expired" code="X" />
          <VoucherCard title="₹200 off" issuer="Chai Point" status="locked" code="X" />
        </Grid>
      ),
    },
    {
      label: 'Flipped',
      render: () => (
        <VoucherCard
          title="₹200 off"
          issuer="Chai Point"
          code="CHAI200"
          defaultFlipped
          qr={<QrCodeImage src={QR_DATA_URL} alt="Voucher QR" size={72} />}
        />
      ),
    },
  ]),
  entry('scratch-card', 'ScratchCard', 'Motion', [
    { label: 'Interactive', render: () => <ScratchDemo /> },
    { label: 'Revealed', render: () => <ScratchDemo revealed /> },
  ]),
  entry('spin-wheel', 'SpinWheel', 'Motion', [
    { label: 'Interactive', render: () => <WheelDemo /> },
    { label: 'Settled on index 2', render: () => <WheelDemo auto /> },
  ]),
  entry('live-draw-reveal', 'LiveDrawReveal', 'Motion', [
    { label: 'Interactive', render: () => <DrawDemo /> },
    { label: 'Auto start', render: () => <DrawDemo autoStart /> },
  ]),
  entry('app-shell', 'AppShell + Sidebar', 'Layout', [
    { label: 'Dashboard shell', render: () => <ShellDemo /> },
  ]),
  entry('container', 'Container', 'Layout', [
    {
      label: 'Sizes',
      render: () => (
        <div className="grid gap-2">
          {(['sm', 'md', 'lg', 'xl'] as const).map((size) => (
            <Container
              key={size}
              size={size}
              className="rounded-md bg-muted py-2 text-center text-xs"
            >
              {size}
            </Container>
          ))}
        </div>
      ),
    },
  ]),
  entry('grid', 'Grid / Stack', 'Layout', [
    {
      label: 'Responsive columns',
      render: () => (
        <Grid cols={{ base: 1, sm: 2, lg: 4 }}>
          {Array.from({ length: 4 }, (_, i) => (
            <Card key={i} padding="sm">
              Cell {i + 1}
            </Card>
          ))}
        </Grid>
      ),
    },
    {
      label: 'Auto-fit',
      render: () => (
        <Grid minColumnWidth={160}>
          {Array.from({ length: 5 }, (_, i) => (
            <Card key={i} padding="sm">
              Auto {i + 1}
            </Card>
          ))}
        </Grid>
      ),
    },
    {
      label: 'Stack',
      render: () => (
        <Stack direction="row" gap="sm" align="center" wrap>
          <Badge>One</Badge>
          <Badge variant="secondary">Two</Badge>
          <Badge variant="outline">Three</Badge>
        </Stack>
      ),
    },
  ]),
];
