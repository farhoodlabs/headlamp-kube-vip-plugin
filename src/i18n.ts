import { useTranslation } from '@kinvolk/headlamp-plugin/lib';
import { useMemo, useSyncExternalStore } from 'react';
import { english, Translate } from './messages';

/** The SDK loads locales asynchronously, including when the host changes languages. */
export function useText(): Translate {
  const { i18n } = useTranslation('kube-vip');
  const language = useSyncExternalStore(
    notify => {
      i18n?.on('languageChanged', notify);
      return () => i18n?.off('languageChanged', notify);
    },
    () => i18n?.language
  );
  return useMemo(() => {
    if (!i18n || !language) return english;
    const translate = i18n.getFixedT(language);
    return (key, values) => translate(key, { ...values, keySeparator: false, nsSeparator: false });
  }, [i18n, language]);
}
