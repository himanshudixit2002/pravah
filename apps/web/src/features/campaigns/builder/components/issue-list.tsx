'use client';

import { CircleAlert } from 'lucide-react';
import { type BuilderIssue } from '../model/validate';
import { type BuilderText } from './use-builder-text';

/** The problems of one node or field, announced to screen readers through `aria-describedby`. */
export function IssueList({
  id,
  issues,
  text,
}: {
  readonly id: string;
  readonly issues: readonly BuilderIssue[];
  readonly text: BuilderText;
}) {
  if (issues.length === 0) return null;
  return (
    <ul id={id} className="space-y-1">
      {issues.map((issue, index) => (
        <li
          key={`${issue.code}-${issue.param ?? ''}-${index}`}
          className="flex items-start gap-1.5 text-xs text-destructive"
        >
          <CircleAlert aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          <span>{text.issueMessage(issue)}</span>
        </li>
      ))}
    </ul>
  );
}
