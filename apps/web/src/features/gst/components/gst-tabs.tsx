'use client';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@pravah/ui-web/components/tabs';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { useTableUrl } from '@/components/data-table/data-table-shell';

export const GST_TABS = ['gstr1', 'gstr3b', 'hsn', 'checklist'] as const;
export type GstTab = (typeof GST_TABS)[number];

/** GSTR-1, GSTR-3B, HSN summary and the filing checklist; the open tab is kept in the URL. */
export function GstTabs({
  active,
  panels,
}: {
  readonly active: GstTab;
  readonly panels: Readonly<Record<GstTab, ReactNode>>;
}) {
  const t = useTranslations('dashboard.gst.tabs');
  const { update } = useTableUrl();
  return (
    <Tabs
      value={active}
      onValueChange={(tab) => update({ filters: { tab: tab === 'gstr1' ? null : tab } })}
    >
      <TabsList className="max-w-full overflow-x-auto">
        {GST_TABS.map((tab) => (
          <TabsTrigger key={tab} value={tab}>
            {t(tab)}
          </TabsTrigger>
        ))}
      </TabsList>
      {GST_TABS.map((tab) => (
        <TabsContent key={tab} value={tab} className="pt-4">
          {panels[tab]}
        </TabsContent>
      ))}
    </Tabs>
  );
}
