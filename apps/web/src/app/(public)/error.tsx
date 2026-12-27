'use client';

import { RouteError, type RouteErrorProps } from '@/components/states/route-error';

export default function PublicError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
