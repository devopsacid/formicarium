import { LOCALES, setLocale, t } from '../i18n/index.ts';
import { useLocale } from '../i18n/use-locale.ts';
import { releaseFocus, type FocusHandlers } from '../release-focus.ts';

/** EN / SK switch: a pressed-state button group; the choice is applied and saved by the app. */
/** `keepFocus`: inside the menu, where focus must stay on the pressed button. */
export function LanguageSwitch(props: { handlers?: FocusHandlers; keepFocus?: boolean }) {
  const active = useLocale();
  return (
    <div class="language" id="language-switch" role="group" aria-labelledby="language-label">
      <span id="language-label" class="language-label">
        {t('lang.group')}
      </span>
      {LOCALES.map(({ id, label, name }) => (
        <button
          type="button"
          id={`lang-${id}`}
          key={id}
          lang={id}
          title={name}
          aria-pressed={active === id}
          onClick={(e) => {
            if (props.keepFocus !== true) releaseFocus(e, props.handlers);
            setLocale(id);
          }}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
