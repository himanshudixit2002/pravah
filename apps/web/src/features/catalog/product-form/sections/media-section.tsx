'use client';

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from '@dnd-kit/sortable';
import { CATALOG_LIMITS } from '@pravah/catalog';
import { Badge } from '@pravah/ui-web/components/badge';
import { Button } from '@pravah/ui-web/components/button';
import { useFieldArray, useFormContext, useWatch } from '@pravah/ui-web/components/form';
import { IconButton } from '@pravah/ui-web/components/icon-button';
import { Input } from '@pravah/ui-web/components/input';
import { Section } from '@pravah/ui-web/components/section';
import { GripVertical, ImageIcon, Star, Trash2 } from 'lucide-react';
import Image from 'next/image';
import { useTranslations } from 'next-intl';
import { useErrorText } from '../../shared/use-error-text';
import type { MediaRow, ProductFormValues } from '../form-model';
import { MediaUploader, type UploadRules } from '../media-uploader';

interface TileProps {
  readonly item: MediaRow;
  readonly index: number;
  readonly isPrimary: boolean;
  readonly onMakePrimary: () => void;
  readonly onRemove: () => void;
  readonly onAltText: (value: string) => void;
}

function MediaTile({ item, index, isPrimary, onMakePrimary, onRemove, onAltText }: TileProps) {
  const t = useTranslations('dashboard.catalog.editor.media');
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: item.fileId });
  const label = item.altText.trim() || t('imageNumber', { number: index + 1 });
  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
        transition,
      }}
      className={`group relative flex flex-col gap-2 rounded-lg border bg-card p-2 ${
        isDragging ? 'z-10 opacity-80 shadow-lg' : ''
      } ${isPrimary ? 'border-primary' : 'border-border'}`}
    >
      <div className="relative aspect-square overflow-hidden rounded-md bg-muted">
        {item.previewUrl ? (
          <Image
            src={item.previewUrl}
            alt={label}
            fill
            sizes="(min-width: 1024px) 160px, 45vw"
            className="object-cover"
            unoptimized={item.previewUrl.startsWith('blob:')}
          />
        ) : (
          <div className="flex size-full items-center justify-center text-muted-foreground">
            <ImageIcon aria-hidden="true" className="size-8" />
          </div>
        )}
        {isPrimary ? (
          <Badge variant="default" size="sm" className="absolute top-2 left-2 gap-1">
            <Star aria-hidden="true" className="size-3" />
            {t('primary')}
          </Badge>
        ) : null}
        <button
          ref={setActivatorNodeRef}
          type="button"
          className="absolute top-2 right-2 flex size-8 cursor-grab touch-none items-center justify-center rounded-md bg-background/90 text-foreground shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          aria-label={t('drag', { name: label })}
          {...attributes}
          {...listeners}
        >
          <GripVertical aria-hidden="true" className="size-4" />
        </button>
      </div>
      <Input
        size="sm"
        value={item.altText}
        onChange={(event) => onAltText(event.target.value)}
        placeholder={t('altText')}
        aria-label={t('altTextFor', { number: index + 1 })}
        maxLength={300}
      />
      <div className="flex items-center justify-between gap-1">
        {isPrimary || item.kind !== 'image' ? (
          <span className="text-xs text-muted-foreground">
            {isPrimary ? t('primaryHint') : t('video')}
          </span>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={onMakePrimary}>
            {t('makePrimary')}
          </Button>
        )}
        <IconButton
          type="button"
          variant="ghost"
          size="sm"
          label={t('remove', { name: label })}
          onClick={onRemove}
        >
          <Trash2 />
        </IconButton>
      </div>
    </li>
  );
}

export interface MediaSectionProps {
  readonly orgSlug: string;
  readonly uploadRules: UploadRules;
  readonly disabled?: boolean | undefined;
}

/**
 * Product images: upload (several at once), drag to reorder (pointer or keyboard: space to lift,
 * arrows to move), alt text, and the primary image the storefront and lists show.
 */
export function MediaSection({ orgSlug, uploadRules, disabled }: MediaSectionProps) {
  const t = useTranslations('dashboard.catalog.editor.media');
  const errorText = useErrorText();
  const { control, setValue } = useFormContext<ProductFormValues>();
  const { fields, append, remove, move, update } = useFieldArray({ control, name: 'media', keyName: 'key' });
  const media = useWatch({ control, name: 'media' });
  const primaryFileId = useWatch({ control, name: 'primaryFileId' });
  const effectivePrimary =
    media.find((item) => item.fileId === primaryFileId && item.kind === 'image')?.fileId ??
    media.find((item) => item.kind === 'image')?.fileId ??
    null;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: string | number) => {
    const index = media.findIndex((item) => item.fileId === id);
    return media[index]?.altText.trim() || t('imageNumber', { number: index + 1 });
  };
  const positionOf = (id: string | number) => media.findIndex((item) => item.fileId === id) + 1;
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('announce.start', { name: nameOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over ? t('announce.over', { name: nameOf(active.id), position: positionOf(over.id) }) : undefined,
    onDragEnd: ({ active, over }) =>
      over ? t('announce.end', { name: nameOf(active.id), position: positionOf(over.id) }) : undefined,
    onDragCancel: ({ active }) => t('announce.cancel', { name: nameOf(active.id) }),
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = media.findIndex((item) => item.fileId === active.id);
    const to = media.findIndex((item) => item.fileId === over.id);
    if (from !== -1 && to !== -1) move(from, to);
  };

  const removeAt = (index: number) => {
    const item = media[index];
    if (item?.previewUrl?.startsWith('blob:')) URL.revokeObjectURL(item.previewUrl);
    remove(index);
    if (item && item.fileId === primaryFileId) setValue('primaryFileId', null, { shouldDirty: true });
  };

  return (
    <Section
      variant="card"
      title={t('title')}
      description={t('description', { max: CATALOG_LIMITS.maxMedia })}
      aria-describedby="media-errors"
    >
      {fields.length > 0 ? (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={onDragEnd}
          accessibility={{
            announcements,
            screenReaderInstructions: { draggable: t('announce.instructions') },
          }}
        >
          <SortableContext items={media.map((item) => item.fileId)} strategy={rectSortingStrategy}>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {fields.map((field, index) => {
                const item = media[index] ?? field;
                return (
                  <MediaTile
                    key={field.key}
                    item={item}
                    index={index}
                    isPrimary={item.fileId === effectivePrimary}
                    onMakePrimary={() =>
                      setValue('primaryFileId', item.fileId, { shouldDirty: true })
                    }
                    onRemove={() => removeAt(index)}
                    onAltText={(altText) => update(index, { ...item, altText })}
                  />
                );
              })}
            </ul>
          </SortableContext>
        </DndContext>
      ) : null}
      <MediaUploader
        orgSlug={orgSlug}
        rules={uploadRules}
        remaining={CATALOG_LIMITS.maxMedia - media.length}
        disabled={disabled}
        onUploaded={(file, previewUrl) =>
          append({ fileId: file.id, kind: 'image', altText: '', previewUrl })
        }
      />
      <div id="media-errors">
        <MediaErrors errorText={errorText} />
      </div>
    </Section>
  );
}

/** The media list's own error (for example "add an image before publishing"). */
function MediaErrors({ errorText }: { readonly errorText: (code: string) => string | undefined }) {
  const { formState } = useFormContext<ProductFormValues>();
  const error = formState.errors.media;
  const message = error?.message ?? error?.root?.message;
  if (!message) return null;
  return (
    <p role="alert" className="text-xs font-medium text-destructive">
      {errorText(String(error?.type ?? '')) ?? message}
    </p>
  );
}

