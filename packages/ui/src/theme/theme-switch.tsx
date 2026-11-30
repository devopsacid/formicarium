import { useEffect, useState } from 'preact/hooks';
import { t } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import { THEME_PREFS, themeController, type ThemeController, type ThemePref } from './theme.ts';

const LABEL: Record<ThemePref, 'theme.system' | 'theme.light' | 'theme.dark'> = {
  system: 'theme.system',
  light: 'theme.light',
  dark: 'theme.dark',
};

/** The saved choice; the component redraws when it changes. */
export function useThemePref(controller: ThemeController = themeController()): ThemePref {
  const [pref, setPref] = useState(controller.pref);
  useEffect(() => {
    setPref(controller.pref);
    return controller.subscribe((_theme, p) => setPref(p));
  }, [controller]);
  return pref;
}

/**
 * System / Light / Dark switch, a pressed-state button group like the language switch. Lane UX-F
 * mounts it in the ⋯ menu. The pressed button has a border and an inset bar as well as a fill
 * (`button[aria-pressed='true']` in style.css), so the state does not rest on colour alone.
 */
export function ThemeSwitch(props: {
  controller?: ThemeController;
  onChange?(pref: ThemePref): void;
}) {
  useLocale();
  const controller = props.controller ?? themeController();
  const pref = useThemePref(controller);
  return (
    <div class="theme-switch seg" id="theme-switch" role="group" aria-labelledby="theme-label">
      <span id="theme-label" class="seg-label">
        {t('theme.group')}
      </span>
      <span class="seg-buttons">
        {THEME_PREFS.map((p) => (
          <button
            type="button"
            id={`theme-${p}`}
            key={p}
            aria-pressed={pref === p}
            onClick={() => {
              controller.set(p);
              props.onChange?.(p);
            }}
          >
            {t(LABEL[p])}
          </button>
        ))}
      </span>
    </div>
  );
}
