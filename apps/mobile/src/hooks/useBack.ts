import { useRouter } from 'expo-router';

/**
 * Back for screens that can be the first screen (opened from a link): pop when there is history,
 * otherwise go to the home route, which sends each person to the right home.
 */
export function useBack(): () => void {
  const router = useRouter();
  return () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };
}
