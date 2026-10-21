// Utilities
export { cn } from './lib/cn';
export { mergeLabels } from './lib/labels';
export { localStorageAdapter, memoryStorage, type StorageAdapter } from './lib/storage';
export {
  PREFERS_DARK_QUERY,
  PREFERS_REDUCED_MOTION_QUERY,
  useMediaQuery,
  usePrefersReducedMotion,
} from './lib/use-media-query';
export { useTicker } from './lib/use-ticker';
export {
  formatCompactIndian,
  formatMoneyDraft,
  formatNumber,
  groupingForLocale,
  minorUnitsToMoneyDraft,
  moneyDraftToMinorUnits,
  parseNumberDraft,
  sanitizeMoneyDraft,
  sanitizeNumberDraft,
  type GroupingStyle,
  type MoneyDraft,
} from './lib/number-format';
export { isEditableTarget, matchesShortcut, shortcutKeys } from './lib/keyboard';

// Actions
export { Button, buttonVariants, type ButtonProps } from './components/button';
export { IconButton, type IconButtonProps } from './components/icon-button';

// Inputs
export { Input, inputVariants, type InputProps } from './components/input';
export { Textarea, type TextareaProps } from './components/textarea';
export {
  NumberInput,
  type NumberInputLabels,
  type NumberInputProps,
} from './components/number-input';
export { MoneyInput, type MoneyInputProps } from './components/money-input';
export {
  DEFAULT_PHONE_COUNTRIES,
  PhoneInput,
  type PhoneCountry,
  type PhoneInputProps,
} from './components/phone-input';
export { OtpInput, type OtpInputLabels, type OtpInputProps } from './components/otp-input';
export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  SimpleSelect,
  type SelectOption,
  type SelectTriggerProps,
  type SimpleSelectProps,
} from './components/select';
export {
  Combobox,
  type ComboboxLabels,
  type ComboboxOption,
  type ComboboxProps,
  type MultiComboboxProps,
  type SingleComboboxProps,
} from './components/combobox';
export { Checkbox, type CheckboxProps } from './components/checkbox';
export {
  RadioCard,
  RadioGroup,
  RadioGroupItem,
  type RadioGroupItemProps,
  type RadioGroupProps,
} from './components/radio-group';
export { Switch, type SwitchProps } from './components/switch';
export { Slider, type SliderProps } from './components/slider';
export { Label, type LabelProps } from './components/label';
export { TagInput, type TagInputLabels, type TagInputProps } from './components/tag-input';
export {
  FileDropzone,
  formatBytes,
  partitionFiles,
  type FileDropzoneLabels,
  type FileDropzoneProps,
  type FileRejection,
  type FileRejectionReason,
} from './components/file-dropzone';
export { Rating, type RatingLabels, type RatingProps } from './components/rating';
export {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormRootMessage,
  applyDomainError,
  domainErrorMessage,
  useFieldArray,
  useFormContext,
  useFormField,
  useFormState,
  useWatch,
  useZodForm,
  type ErrorTranslator,
  type FieldPath,
  type FieldValues,
  type FormMessageProps,
  type FormProps,
  type FormSchema,
  type UseFormReturn,
  type UseZodFormOptions,
} from './components/form';
export {
  Calendar,
  type CalendarLabels,
  type CalendarProps,
  type DateRange,
  type RangeCalendarProps,
  type SingleCalendarProps,
} from './components/calendar';
export {
  DatePicker,
  DateRangePicker,
  type DatePickerLabels,
  type DatePickerProps,
  type DateRangePickerProps,
} from './components/date-picker';

// Display
export {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  cardVariants,
  type CardProps,
} from './components/card';
export { Badge, badgeVariants, type BadgeProps } from './components/badge';
export {
  Avatar,
  AvatarFallback,
  AvatarGroup,
  AvatarImage,
  initialsOf,
  type AvatarGroupProps,
  type AvatarProps,
} from './components/avatar';
export { Kbd, type KbdProps } from './components/kbd';
export { Separator, type SeparatorProps } from './components/separator';
export {
  Skeleton,
  SkeletonText,
  type SkeletonProps,
  type SkeletonTextProps,
} from './components/skeleton';
export { Spinner, type SpinnerProps } from './components/spinner';
export { Progress, type ProgressProps } from './components/progress';
export { Money, type MoneyProps } from './components/money';
export { QrCodeImage, type QrCodeImageProps } from './components/qr-code-image';
export {
  CountdownTimer,
  getCountdownParts,
  type CountdownParts,
  type CountdownTimerLabels,
  type CountdownTimerProps,
} from './components/countdown-timer';
export { EmptyState, type EmptyStateProps } from './components/empty-state';
export { ErrorState, type ErrorStateLabels, type ErrorStateProps } from './components/error-state';
export { PageHeader, type PageHeaderProps } from './components/page-header';
export { Section, type SectionProps } from './components/section';
export { KpiCard, StatCard, type StatCardProps, type StatDelta } from './components/stat-card';
export {
  Stepper,
  type StepStatus,
  type StepperLabels,
  type StepperProps,
  type StepperStep,
} from './components/stepper';
export {
  Timeline,
  type TimelineItem,
  type TimelineProps,
  type TimelineTone,
} from './components/timeline';
export {
  Breadcrumb,
  BreadcrumbEllipsis,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
  Breadcrumbs,
  type BreadcrumbCrumb,
  type BreadcrumbLinkProps,
  type BreadcrumbProps,
} from './components/breadcrumb';

// Navigation and disclosure
export { Tabs, TabsContent, TabsList, TabsTrigger, type TabsListProps } from './components/tabs';
export {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from './components/accordion';
export { Collapsible, CollapsibleContent, CollapsibleTrigger } from './components/collapsible';
export { ScrollArea, ScrollBar, type ScrollAreaProps } from './components/scroll-area';
export {
  LoadMore,
  Pagination,
  paginationRange,
  type LoadMoreLabels,
  type LoadMoreProps,
  type PaginationLabels,
  type PaginationProps,
} from './components/pagination';

// Overlays
export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from './components/tooltip';
export {
  Popover,
  PopoverAnchor,
  PopoverClose,
  PopoverContent,
  PopoverTrigger,
} from './components/popover';
export {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
  type DropdownMenuItemProps,
} from './components/dropdown-menu';
export {
  ContextMenu,
  ContextMenuCheckboxItem,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuSeparator,
  ContextMenuSub,
  ContextMenuSubContent,
  ContextMenuSubTrigger,
  ContextMenuTrigger,
} from './components/context-menu';
export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  type DialogContentProps,
} from './components/dialog';
export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
  ConfirmDialog,
  type ConfirmDialogProps,
} from './components/alert-dialog';
export {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetOverlay,
  SheetPortal,
  SheetTitle,
  SheetTrigger,
  type SheetContentProps,
} from './components/sheet';
export {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerNested,
  DrawerOverlay,
  DrawerPortal,
  DrawerTitle,
  DrawerTrigger,
  type DrawerContentProps,
  type DrawerProps,
} from './components/drawer';
export {
  Toaster,
  toast,
  type ExternalToast,
  type ToastT,
  type ToasterProps,
} from './components/toaster';
export {
  CommandPalette,
  useCommandPaletteHotkey,
  type CommandGroup,
  type CommandItem,
  type CommandPaletteLabels,
  type CommandPaletteProps,
  type CommandProvider,
} from './components/command-palette';

// Data
export {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  type TableProps,
} from './components/table';
export {
  DataTable,
  DataTableViewOptions,
  createDataTableColumns,
  dataTableFeatures,
  type DataTableColumn,
  type DataTableFeatures,
  type DataTableInstance,
  type DataTableLabels,
  type DataTableProps,
  type DataTableViewOptionsProps,
} from './components/data-table';
export type { ColumnVisibilityState, RowSelectionState, SortingState } from '@tanstack/react-table';
export {
  AreaChart,
  BarChart,
  CHART_COLORS,
  DonutChart,
  Sparkline,
  type AreaChartProps,
  type BarChartProps,
  type ChartDatum,
  type ChartLabels,
  type ChartSeries,
  type DonutChartProps,
  type SparklineProps,
} from './components/charts';

// Theme
export {
  THEME_STORAGE_KEY,
  ThemeProvider,
  ThemeToggle,
  useOptionalTheme,
  useTheme,
  type ResolvedTheme,
  type Theme,
  type ThemeProviderProps,
  type ThemeToggleLabels,
  type ThemeToggleProps,
} from './components/theme';

// Delight
export {
  fireConfetti,
  loadConfetti,
  useConfetti,
  type ConfettiPreset,
  type FireConfettiOptions,
} from './components/confetti';

// Motion
export { MotionProvider, type MotionFeatureSet, type MotionProviderProps } from './motion/provider';
export {
  fadeIn,
  hoverLift,
  pressScale,
  rise,
  scaleIn,
  slide,
  springs,
  staggerContainer,
  staggerDelays,
  staggerItem,
  transitions,
} from './motion/presets';
export { AnimatedNumber, type AnimatedNumberProps } from './motion/animated-number';
export { NumberTicker, type NumberTickerProps } from './motion/number-ticker';
export { ScrollReveal, type ScrollRevealProps } from './motion/scroll-reveal';
export { PageTransition, type PageTransitionProps } from './motion/page-transition';
export { SharedLayoutCard, type SharedLayoutCardProps } from './motion/shared-layout-card';
export {
  VoucherCard,
  type VoucherCardLabels,
  type VoucherCardProps,
  type VoucherStatus,
} from './motion/voucher-card';
export { ScratchCard, type ScratchCardLabels, type ScratchCardProps } from './motion/scratch-card';
export {
  SpinWheel,
  rotationForIndex,
  type SpinWheelLabels,
  type SpinWheelProps,
  type SpinWheelSegment,
} from './motion/spin-wheel';
export {
  LiveDrawReveal,
  type DrawWinner,
  type LiveDrawRevealLabels,
  type LiveDrawRevealProps,
} from './motion/live-draw-reveal';

// Layout
export { AppShell, type AppShellLabels, type AppShellProps } from './layout/app-shell';
export {
  SIDEBAR_STORAGE_KEY,
  SIDEBAR_WIDTH,
  SIDEBAR_WIDTH_COLLAPSED,
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
  useSidebar,
  useSidebarShortcut,
  type SidebarLabels,
  type SidebarMenuButtonProps,
  type SidebarProps,
  type SidebarProviderProps,
  type SidebarTriggerProps,
} from './layout/sidebar';
export { Container, type ContainerProps } from './layout/container';
export { Grid, Stack, type GridProps, type StackProps } from './layout/grid';

// Playground
export {
  playgroundCatalog,
  playgroundGroups,
  type PlaygroundEntry,
  type PlaygroundGroup,
  type PlaygroundState,
} from './playground/catalog';
