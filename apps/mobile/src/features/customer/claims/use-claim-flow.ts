import { useState } from 'react';
import { type UserFacingError } from '@/hooks/useErrorMessage';
import { useCustomerSources } from '../data/CustomerSourcesProvider';
import { type ClaimDetail } from '../data/rewards';
import { useCustomerErrorMessage } from '../shared/use-customer-error';
import { useSubmitClaim, type ClaimRequest } from './use-claims';

export interface ClaimFlow {
  /** False while rewards is not wired: the screens say so instead of submitting. */
  readonly available: boolean;
  readonly submitting: boolean;
  readonly result: ClaimDetail | null;
  readonly error: UserFacingError | null;
  readonly claim: (request: ClaimRequest) => void;
  readonly closeResult: () => void;
  readonly clearError: () => void;
}

/** Submit a claim and hold its result for the result sheet (shared by Scan and manual entry). */
export function useClaimFlow(): ClaimFlow {
  const { rewards } = useCustomerSources();
  const submit = useSubmitClaim();
  const describe = useCustomerErrorMessage();
  const [result, setResult] = useState<ClaimDetail | null>(null);
  const [error, setError] = useState<UserFacingError | null>(null);
  return {
    available: rewards !== null,
    submitting: submit.isPending,
    result,
    error,
    claim: (request) => {
      if (submit.isPending) return;
      setError(null);
      submit.mutate(request, {
        onSuccess: setResult,
        onError: (failure) => {
          setError(describe(failure));
        },
      });
    },
    closeResult: () => {
      setResult(null);
    },
    clearError: () => {
      setError(null);
    },
  };
}
