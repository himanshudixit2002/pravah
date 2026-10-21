/**
 * Semantic NativeWind class pairs. The Tailwind preset exposes each semantic color as
 * `<name>` (light) and `<name>-dark`, so every surface needs both variants; naming them once here
 * keeps component code readable and the two themes in lockstep.
 */
export const tw = {
  background: 'bg-background dark:bg-background-dark',
  card: 'bg-card dark:bg-card-dark',
  popover: 'bg-popover dark:bg-popover-dark',
  muted: 'bg-muted dark:bg-muted-dark',
  secondary: 'bg-secondary dark:bg-secondary-dark',
  primary: 'bg-primary dark:bg-primary-dark',
  accent: 'bg-accent dark:bg-accent-dark',
  destructive: 'bg-destructive dark:bg-destructive-dark',
  success: 'bg-success dark:bg-success-dark',
  warning: 'bg-warning dark:bg-warning-dark',
  info: 'bg-info dark:bg-info-dark',
  text: 'text-foreground dark:text-foreground-dark',
  textMuted: 'text-muted-foreground dark:text-muted-foreground-dark',
  textPrimary: 'text-primary dark:text-primary-dark',
  textAccent: 'text-accent dark:text-accent-dark',
  textDestructive: 'text-destructive dark:text-destructive-dark',
  textSuccess: 'text-success dark:text-success-dark',
  textWarning: 'text-warning dark:text-warning-dark',
  textInfo: 'text-info dark:text-info-dark',
  textOnPrimary: 'text-primary-foreground dark:text-primary-foreground-dark',
  textOnAccent: 'text-accent-foreground dark:text-accent-foreground-dark',
  textOnDestructive: 'text-destructive-foreground dark:text-destructive-foreground-dark',
  textOnSuccess: 'text-success-foreground dark:text-success-foreground-dark',
  textOnWarning: 'text-warning-foreground dark:text-warning-foreground-dark',
  textOnInfo: 'text-info-foreground dark:text-info-foreground-dark',
  textOnSecondary: 'text-secondary-foreground dark:text-secondary-foreground-dark',
  border: 'border-border dark:border-border-dark',
  borderInput: 'border-input dark:border-input-dark',
  borderRing: 'border-ring dark:border-ring-dark',
  borderPrimary: 'border-primary dark:border-primary-dark',
  borderDestructive: 'border-destructive dark:border-destructive-dark',
  divider: 'bg-border dark:bg-border-dark',
} as const;
