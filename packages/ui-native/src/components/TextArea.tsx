import { Input, type InputProps } from './Input';
import { Text } from './Text';

export interface TextAreaProps extends Omit<InputProps, 'multiline' | 'size'> {
  /** Visible rows before scrolling. Default 4. */
  readonly minRows?: number;
  /** Show "n / maxLength" when `maxLength` is set. Default true. */
  readonly showCount?: boolean;
}

const LINE_HEIGHT = 24;

/** Multi-line input that grows to `minRows` and reports remaining characters. */
export function TextArea({
  minRows = 4,
  showCount = true,
  maxLength,
  value,
  trailing,
  containerClassName,
  inputClassName,
  ...rest
}: TextAreaProps) {
  const count = value?.length ?? 0;
  const counter =
    showCount && maxLength !== undefined ? (
      <Text variant="caption" tone={count >= maxLength ? 'danger' : 'muted'}>
        {`${count} / ${maxLength}`}
      </Text>
    ) : null;
  return (
    <Input
      multiline
      textAlignVertical="top"
      maxLength={maxLength}
      value={value}
      trailing={trailing ?? counter}
      containerClassName={`h-auto items-start rounded-xl py-3 ${containerClassName ?? ''}`}
      inputClassName={`h-auto ${inputClassName ?? ''}`}
      inputStyle={{ minHeight: minRows * LINE_HEIGHT, paddingTop: 0, paddingBottom: 0 }}
      {...rest}
    />
  );
}
