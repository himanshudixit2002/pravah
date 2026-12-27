import { getTranslations } from 'next-intl/server';
import { PageShell } from '@/components/page-shell';
import { loadPractice } from '@/features/company/accountant/load-practice';
import { PracticeView } from '@/features/company/accountant/practice-view';

/**
 * `/accountant`: the practice view. Every business the user keeps books for, with the flags that
 * need an accountant (open past periods, unreconciled banks, approvals, drafts) and shortcuts to
 * the books and to an adjusting entry.
 */
export default async function AccountantClientsPage() {
  const [{ clients }, t] = await Promise.all([
    loadPractice(),
    getTranslations('dashboard.accountant'),
  ]);
  return (
    <PageShell title={t('title')} description={t('description')}>
      <PracticeView clients={clients} />
    </PageShell>
  );
}
