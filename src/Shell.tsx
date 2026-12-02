import { useEffect, useState } from 'react'
import { BookOpen, ChartColumn, ChevronRight, Globe, Lightbulb, LibraryBig, PenLine, Search as SearchIcon, UserRound } from 'lucide-react'
import { db, assetUrl, type Recent } from './db'
import { go, useMe } from './App'
import Search from './Search'

// Kerangka halaman utama: sidebar di layar lebar, tab bar di bawah di HP.
// Editor, pembaca & cetak tidak memakai kerangka ini (layar penuh untuk fokus).
export type Section = 'shelf' | 'library' | 'inbox' | 'log' | 'account' | null

const NAV: { id: Exclude<Section, null>; label: string; short: string; path: string; Icon: typeof BookOpen }[] = [
  { id: 'shelf', label: 'My shelf', short: 'Shelf', path: '/', Icon: LibraryBig },
  { id: 'library', label: 'Library', short: 'Library', path: '/library', Icon: Globe },
  { id: 'inbox', label: 'Ideas inbox', short: 'Ideas', path: '/inbox', Icon: Lightbulb },
  { id: 'log', label: 'Writing log', short: 'Log', path: '/log', Icon: ChartColumn },
]

// buka pencarian dari mana saja (mis. kotak cari di rak)
export const openSearch = () => dispatchEvent(new Event('shiori:search'))

export default function Shell({ section, children }: { section: Section; children: React.ReactNode }) {
  const me = useMe()
  const [searching, setSearching] = useState(false)
  const [recent, setRecent] = useState<Recent | null>(null)

  useEffect(() => {
    db.recent().then(setRecent, () => {})
    const open = () => setSearching(true)
    // ⌘K / Ctrl+K atau "/" membuka pencarian
    const key = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')
      if (((e.metaKey || e.ctrlKey) && e.key === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault()
        setSearching(true)
      }
    }
    addEventListener('shiori:search', open)
    addEventListener('keydown', key)
    return () => {
      removeEventListener('shiori:search', open)
      removeEventListener('keydown', key)
    }
  }, [])

  return (
    <div className="shell">
      <aside className="sidebar">
        <button className="logo" onClick={() => go('/')}>
          <img src="icon.png" alt="" />
          <span>
            Shiori <em>栞</em>
          </span>
        </button>
        <nav className="side-nav">
          {NAV.map(({ id, label, path, Icon }) => (
            <button key={id} className={section === id ? 'on' : ''} onClick={() => go(path)}>
              <Icon />
              {label}
            </button>
          ))}
          <button onClick={() => setSearching(true)}>
            <SearchIcon />
            Search
            <kbd>⌘K</kbd>
          </button>
        </nav>

        <div className="side-foot">
          {recent && (
            <button className="continue" onClick={() => go(`/write/${recent.chapterId}`)} title="Continue writing">
              <span className="continue-label">Continue writing</span>
              <span className="continue-cover" style={{ '--c': recent.color } as React.CSSProperties}>
                {recent.coverAssetId ? <img src={assetUrl(recent.coverAssetId)} alt="" /> : <span>{recent.bookTitle || 'Untitled'}</span>}
              </span>
              <strong>{recent.chapterTitle || 'Untitled'}</strong>
              <span className="muted small">{recent.bookTitle || 'Untitled'}</span>
              <span className="continue-go">
                <PenLine /> Write
              </span>
            </button>
          )}
          <button className={`me ${section === 'account' ? 'on' : ''}`} onClick={() => go('/account')}>
            <span className="avatar">{me.username.slice(0, 1).toUpperCase()}</span>
            <span className="me-name">@{me.username}</span>
            <ChevronRight />
          </button>
        </div>
      </aside>

      <main className="shell-main">{children}</main>

      <nav className="tabbar">
        {NAV.map(({ id, short, path, Icon }) => (
          <button key={id} className={section === id ? 'on' : ''} onClick={() => go(path)}>
            <Icon />
            <span>{short}</span>
          </button>
        ))}
        <button className={section === 'account' ? 'on' : ''} onClick={() => go('/account')}>
          <UserRound />
          <span>Me</span>
        </button>
      </nav>

      {searching && <Search onClose={() => setSearching(false)} />}
    </div>
  )
}
