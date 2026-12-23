import { createContext, useContext } from 'react'
import { DEFAULT_SETTINGS, type Settings } from '~/lib/shared/scheduling'

export const SettingsContext = createContext(DEFAULT_SETTINGS)
export const useSettings = () => useContext(SettingsContext)

/** Puts saved settings into effect everywhere. */
export const ApplySettings = createContext<(settings: Settings) => void>(() => {})
export const useApplySettings = () => useContext(ApplySettings)

/** Opens the `?` sheet from any button. */
export const HelpContext = createContext<() => void>(() => {})
export const useOpenHelp = () => useContext(HelpContext)
