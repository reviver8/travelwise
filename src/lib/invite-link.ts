import { createURL } from 'expo-linking';
import { Platform } from 'react-native';

export function getInviteLink(code: string) {
  const base = Platform.OS === 'web' ? window.location.origin : process.env.EXPO_PUBLIC_APP_URL;
  if (base) {
    try {
      const url = new URL('join', base.endsWith('/') ? base : `${base}/`);
      if (url.protocol === 'https:' || url.protocol === 'http:') {
        url.searchParams.set('code', code);
        return url.href;
      }
    } catch {
      // An invalid optional public URL still allows sharing a native app link.
    }
  }
  return createURL('join', { queryParams: { code } });
}
