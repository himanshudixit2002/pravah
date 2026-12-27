'use client';

import { Button } from '@pravah/ui-web/components/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { Textarea } from '@pravah/ui-web/components/textarea';
import { Bold, Heading2, Italic, Link2, List, ListOrdered } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { applyFormat, Markdown, type MarkdownFormat } from './markdown';

export interface MarkdownEditorProps {
  readonly id?: string | undefined;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly maxLength: number;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

const TOOLS: readonly { format: MarkdownFormat; icon: ReactNode }[] = [
  { format: 'bold', icon: <Bold /> },
  { format: 'italic', icon: <Italic /> },
  { format: 'heading', icon: <Heading2 /> },
  { format: 'bullets', icon: <List /> },
  { format: 'numbers', icon: <ListOrdered /> },
  { format: 'link', icon: <Link2 /> },
];

/**
 * A plain textarea with a formatting toolbar and a preview tab: merchants write simple Markdown
 * (the storefront renders the same dialect) without learning its syntax.
 */
export function MarkdownEditor({
  id,
  value,
  onChange,
  onBlur,
  maxLength,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
}: MarkdownEditorProps) {
    const t = useTranslations('dashboard.catalog.editor.description');
    const local = useRef<HTMLTextAreaElement | null>(null);

    const format = (kind: MarkdownFormat) => {
      const textarea = local.current;
      const start = textarea?.selectionStart ?? value.length;
      const end = textarea?.selectionEnd ?? value.length;
      const next = applyFormat(value, start, end, kind);
      if (next.value.length > maxLength) return;
      onChange(next.value);
      requestAnimationFrame(() => {
        textarea?.focus();
        textarea?.setSelectionRange(next.selectionStart, next.selectionEnd);
      });
    };

    return (
      <Tabs defaultValue="write" className="gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <TabsList>
            <TabsTrigger value="write">{t('write')}</TabsTrigger>
            <TabsTrigger value="preview">{t('preview')}</TabsTrigger>
          </TabsList>
          <div role="toolbar" aria-label={t('toolbar')} className="flex flex-wrap gap-1">
            {TOOLS.map((tool) => (
              <Button
                key={tool.format}
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t(`tools.${tool.format}`)}
                title={t(`tools.${tool.format}`)}
                onClick={() => format(tool.format)}
              >
                {tool.icon}
              </Button>
            ))}
          </div>
        </div>
        <TabsContent value="write">
          <Textarea
            ref={local}
            id={id}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onBlur={onBlur}
            rows={8}
            maxLength={maxLength}
            showCount
            placeholder={t('placeholder')}
            aria-invalid={invalid ? true : undefined}
            aria-describedby={describedBy}
          />
          <p className="mt-1 text-xs text-muted-foreground">{t('hint')}</p>
        </TabsContent>
        <TabsContent value="preview">
          <div className="min-h-40 rounded-md border border-border bg-card p-4 text-sm">
            {value.trim() === '' ? (
              <p className="text-muted-foreground">{t('empty')}</p>
            ) : (
              <Markdown source={value} />
            )}
          </div>
        </TabsContent>
      </Tabs>
    );
}
