/* Steve appearance and date controls adapted for the DeepSeek Harness host. */
import { useEffect, useId, useRef, useState } from 'react';
import type { AccountPreferences, AccountTheme } from '../../shared/account';
import type { HourCycle } from '../../shared/contracts';
import { Check, Monitor, Moon, Sun } from './icons';
import { Button, Loading, Notice } from './ui';
import { SearchPicker } from './search-picker';
import { TimeZonePicker } from './time-zone-picker';
import { usePageData } from '../hooks/use-page-data';
import { errorMessage } from '../lib/api';
import { desktopOptionsAvailable, openDesktopOptions } from '../lib/desktop-options';
import { savePreferences } from '../lib/preferences';
import { localeRegion } from '../../shared/date-locale';
import {
  dateFormatFrom,
  formatCalendarDate,
  formatClockTime,
  dayKey,
  formatTime,
  regionLocale,
  regions,
  useBrowserRegion,
  usesTwelveHourClock,
} from '../lib/date-format';

const clocks: Array<{ value: HourCycle; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: 'h12', label: '12-hour' },
  { value: 'h23', label: '24-hour' },
];
const regionLabels = {
  choose: 'Choose region',
  search: 'Search regions',
  placeholder: 'Search country or region',
  clear: 'Clear region search',
  list: 'Regions',
  empty: 'No regions found.',
};
function ThemePreview({ theme }: { theme: AccountTheme }) {
  return (
    <span className={`account-theme-sample ${theme}`} aria-hidden="true">
      {(theme === 'system' ? ['light', 'dark'] : [theme]).map((appearance) => (
        <span className={`account-theme-scene ${appearance}`} key={appearance}>
          <i>
            <em />
            <em />
            <em />
          </i>
          <span>
            <b />
            <b />
            <b />
            <em />
          </span>
        </span>
      ))}
    </span>
  );
}

export function GeneralPreferences({ theme, onTheme }: {
  theme: AccountTheme;
  onTheme(theme: AccountTheme): Promise<void>;
}) {
  const {
    data,
    loading,
    error: loadError,
    refresh,
  } = usePageData<AccountPreferences>('/api/preferences');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const controller = useRef<AbortController | null>(null);
  const active = useRef(true);
  const id = useId();
  const detected = useBrowserRegion();
  const [example] = useState(() => new Date());
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      controller.current?.abort();
    };
  }, []);
  async function save(change: Partial<AccountPreferences>) {
    if (controller.current) return;
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    try {
      await savePreferences(change, request.signal);
    } catch (cause) {
      if (!request.signal.aborted) setError(errorMessage(cause));
    } finally {
      if (controller.current === request) {
        controller.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  }
  const region = data ? (localeRegion(data.locale) ?? 'auto') : 'auto';
  const names = new Intl.DisplayNames(['en'], { type: 'region' });
  const regionOptions = [
    {
      value: 'auto',
      label: `Automatic (${names.of(detected) ?? detected})`,
      keywords: `location ${detected}`,
    },
    ...[...new Set([region, detected, ...regions])]
      .filter((value) => value !== 'auto')
      .map((value) => ({ value, label: names.of(value) ?? value, keywords: value }))
      .sort((a, b) => a.label.localeCompare(b.label, 'en')),
  ];
  const format = data ? dateFormatFrom(data) : null;
  const zones = format
    ? [...new Set([format.timeZone, ...(Intl.supportedValuesOf?.('timeZone') ?? [])])].sort()
    : [];
  return (
    <>
      <section className="account-region" aria-labelledby={`${id}-appearance`}>
        <h3 id={`${id}-appearance`}>Appearance</h3>
        <div className="account-theme-previews" role="group" aria-label="Theme">
          {(['system', 'light', 'dark'] as AccountTheme[]).map((value) => {
            const Icon = value === 'system' ? Monitor : value === 'light' ? Sun : Moon;
            const label = value[0].toUpperCase() + value.slice(1);
            return (
              <button
                key={value}
                type="button"
                aria-label={`${label} theme`}
                aria-pressed={theme === value}
                disabled={busy}
                onClick={() => {
                  setError('');
                  setBusy(true);
                  void onTheme(value).catch(
                    (cause) => {
                      if (active.current) setError(errorMessage(cause));
                    },
                  ).finally(() => { if (active.current) setBusy(false); });
                }}
              >
                <ThemePreview theme={value} />
                <span className="account-theme-label">
                  <Icon size={18} aria-hidden="true" />
                  {label}
                  <span className="account-theme-check">
                    {theme === value && <Check size={14} aria-hidden="true" />}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

      </section>
      <section className="account-region" aria-labelledby={`${id}-date`}>
        <header className="settings-subheading">
          <h3 id={`${id}-date`}>Date & time</h3>
          {format && (
            <time
              className="settings-date-example"
              dateTime={example.toISOString()}
              aria-label="Date and time example"
            >
              <span>{formatCalendarDate(dayKey(example, format), format)}</span>
              <span>{formatTime(example, format)}</span>
            </time>
          )}
        </header>
        {data && format ? (
          <>
            <div className="account-preference-row">
              <label id={`${id}-region`}>Region</label>
              <SearchPicker
                value={region}
                options={regionOptions}
                labels={regionLabels}
                labelledBy={`${id}-region`}
                disabled={busy}
                onChange={(value) => {
                  if (value !== region)
                    void save({ locale: value === 'auto' ? null : regionLocale(value) });
                }}
              />
            </div>
            <p className="field-hint">Date and number formatting.</p>
            <div className="account-preference-row">
              <span id={`${id}-clock`}>Clock</span>
              <div className="settings-segmented" role="group" aria-labelledby={`${id}-clock`}>
                {clocks.map((option) => (
                  <Button
                    key={option.value}
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    aria-pressed={data.hourCycle === option.value}
                    onClick={() => {
                      if (data.hourCycle !== option.value) void save({ hourCycle: option.value });
                    }}
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            </div>
            <div className="account-preference-row">
              <span id={`${id}-zone`}>Time zone</span>
              <TimeZonePicker
                value={format.timeZone}
                zones={zones}
                labelledBy={`${id}-zone`}
                disabled={busy}
                onChange={(timeZone) => {
                  if (timeZone !== data.timeZone) void save({ timeZone });
                }}
              />
            </div>
            <p className="field-hint">Used for displaying times and for quiet hours.</p>
            {data.timeZone && <div className="account-settings-actions"><Button type="button" variant="ghost" size="sm" disabled={busy}
              onClick={() => void save({ timeZone: null })}>Use device time zone</Button></div>}
          </>
        ) : loading ? (
          <Loading />
        ) : (
          <Notice>
            {loadError || 'Date and time settings could not be loaded.'}
            <Button variant="ghost" size="sm" onClick={() => void refresh()}>
              Try again
            </Button>
          </Notice>
        )}
      </section>
      {desktopOptionsAvailable() && <section className="account-region">
        <h3>This computer</h3>
        <p className="field-hint">Start Steve at sign-in or keep this computer awake while Steve is open.</p>
        <div className="account-settings-actions">
          <Button size="sm" variant="outline" onClick={openDesktopOptions}>Desktop preferences</Button>
        </div>
      </section>}
      {error && <Notice>{error}</Notice>}
    </>
  );
}
