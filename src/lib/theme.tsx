import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

const STORAGE_KEY = 'whelkmail.theme'
const THEME_COLORS: Record<ResolvedTheme, string> = {
  light: '#c5221f',
  dark: '#0b1220',
}

interface ThemeContextValue {
  theme: ThemePreference
  resolved: ResolvedTheme
  setTheme: (theme: ThemePreference) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function readPreference(): ThemePreference {
  if (typeof window === 'undefined') {
    return 'system'
  }
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'system'
  } catch {
    return 'system'
  }
}

function systemPrefersDark(): boolean {
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
}

function resolvePreference(theme: ThemePreference, systemDark: boolean): ResolvedTheme {
  if (theme === 'system') {
    return systemDark ? 'dark' : 'light'
  }
  return theme
}

function applyTheme(resolved: ResolvedTheme): void {
  if (typeof document === 'undefined') {
    return
  }
  document.documentElement.classList.toggle('dark', resolved === 'dark')
  // 'only light' stops browsers that darken pages themselves (DuckDuckGo on
  // Android with the system set to dark) from darkening the light theme.
  document.documentElement.style.colorScheme = resolved === 'dark' ? 'dark' : 'only light'
  const meta = document.querySelector('meta[name="theme-color"]')
  meta?.setAttribute('content', THEME_COLORS[resolved])
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemePreference>(readPreference)
  const [systemDark, setSystemDark] = useState(systemPrefersDark)
  const resolved = resolvePreference(theme, systemDark)

  useEffect(() => {
    applyTheme(resolved)
    try {
      window.localStorage.setItem(STORAGE_KEY, theme)
    } catch {
      // Private mode or a full quota: the in-memory preference still applies.
    }
  }, [resolved, theme])

  useEffect(() => {
    if (theme !== 'system') {
      return
    }
    const query = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setSystemDark(query.matches)
    update()
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [theme])

  const setTheme = useCallback((next: ThemePreference) => {
    setThemeState(next)
  }, [])

  const value = useMemo(
    () => ({ theme, resolved, setTheme }),
    [theme, resolved, setTheme],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext)
  if (!value) {
    throw new Error('useTheme must be used inside ThemeProvider')
  }
  return value
}

/**
 * Apply the stored preference before the first render.
 *
 * The stylesheet is imported by the bundle, so this runs before any painted
 * frame without needing an inline script (the CSP forbids those).
 */
export function applyInitialTheme(): void {
  applyTheme(resolvePreference(readPreference(), systemPrefersDark()))
}
