import { DatabaseZap, Eye, EyeOff, HardDrive, Moon, Sun } from 'lucide-react'
import type { SensitivePreferenceStatus } from '../../app/useAppPreferences'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { MutationStatusAnnouncement } from '../ui/MutationButtonContent'
import { ToggleButton } from '../ui/ToggleButton'
import { SettingsCard, SettingsRow } from './SettingsRow'

export interface AppPreferencesCardProps {
  darkMode: boolean
  themePreference?: boolean | null
  onSetTheme?: (value: boolean | null) => void
  darkModeSyncing: boolean
  darkModePending: boolean
  hideSensitive: boolean
  hideSensitiveSyncing: boolean
  hideSensitivePending: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  onToggleHideSensitive?: () => void
  onClearLocalFinancialData?: () => void
}

const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'day', label: 'Day' },
  { value: 'night', label: 'Night' },
]

function sensitiveModeLabel(status: SensitivePreferenceStatus | undefined) {
  if (status === 'pending') return 'Sensitive mode, checking privacy settings'
  if (status === 'unavailable') return 'Sensitive mode, privacy setting unavailable'
  return 'Sensitive mode'
}

/** Theme, privacy masking and this device's stored data. */
export function AppPreferencesCard(props: AppPreferencesCardProps) {
  const theme = props.themePreference === null ? 'system' : (props.themePreference ?? props.darkMode) ? 'night' : 'day'
  const sensitiveUnresolved = props.sensitivePreferenceStatus !== undefined && props.sensitivePreferenceStatus !== 'resolved'

  return (
    <SettingsCard headingId="settings-app-preferences-heading" title="App Preferences">
      <div className="space-y-1">
        <SettingsRow
          icon={props.darkMode ? <Moon className="size-4" /> : <Sun className="size-4" />}
          title="Theme"
          control={(
            <>
              {/* A select is as wide as its label unless told otherwise, so without w-full it sat at the
                  start of this box, short of the edge the controls under it end on. */}
              <div className="w-36">
                <CustomSelect
                  ariaLabel="Theme"
                  className="w-full"
                  align="right"
                  value={theme}
                  onChange={value => props.onSetTheme?.(value === 'system' ? null : value === 'night')}
                  disabled={props.darkModeSyncing || props.darkModePending || !props.onSetTheme}
                  options={THEME_OPTIONS}
                />
              </div>
              <MutationStatusAnnouncement state={props.darkModeSyncing ? 'saving' : props.darkModePending ? 'pending' : null} entityLabel="theme" />
            </>
          )}
        />
        <SettingsRow
          icon={props.hideSensitive ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          title="Sensitive mode"
          description="Hide amounts across the app."
          control={(
            <ToggleButton
              active={props.hideSensitive}
              onClick={() => props.onToggleHideSensitive?.()}
              label={sensitiveModeLabel(props.sensitivePreferenceStatus)}
              disabled={props.hideSensitiveSyncing || props.hideSensitivePending || sensitiveUnresolved}
              mutationStatus={{ isSyncing: props.hideSensitiveSyncing, isPending: props.hideSensitivePending }}
              mutationEntityLabel="sensitive mode"
            />
          )}
        />
        <SettingsRow
          icon={<HardDrive className="size-4" />}
          title="Local data"
          description="Remove cached data and offline drafts."
          control={(
            <Button variant="secondary" size="sm" onClick={props.onClearLocalFinancialData} aria-label="Clear local data">
              <DatabaseZap className="size-3.5" aria-hidden="true" /> Clear
            </Button>
          )}
        />
      </div>
    </SettingsCard>
  )
}
