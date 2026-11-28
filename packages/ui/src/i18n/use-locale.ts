import { useEffect, useState } from 'preact/hooks';
import { getLocale, onLocaleChange, type Locale } from './index.ts';

/** The active locale; the component redraws when it changes (all `t()` calls then re-read). */
export function useLocale(): Locale {
  const [locale, setLocale] = useState(getLocale());
  useEffect(() => {
    setLocale(getLocale());
    return onLocaleChange(setLocale);
  }, []);
  return locale;
}
