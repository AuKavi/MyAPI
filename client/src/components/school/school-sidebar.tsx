import { useEffect, useRef, useState } from 'react'
import {
  Atom,
  ChevronsLeft,
  ChevronsRight,
  FlaskConical,
  MoreHorizontal,
  Pencil,
  SquarePen,
  Trash2,
} from 'lucide-react'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import type { ConversationSummary } from '@/lib/playground-conversations'
import { SCHOOL_TUTORS, SCHOOL_TUTOR_ORDER, type SchoolTutorId } from '@/lib/school'
import { useI18n } from '@/i18n'

const LAYER =
  'absolute inset-y-0 start-0 flex flex-col transition-[opacity,visibility] duration-200 ease-out motion-reduce:transition-none'

export function SchoolTutorIcon({ tutor, className = 'size-4' }: { tutor: SchoolTutorId; className?: string }) {
  if (tutor === 'physicsgpt') return <Atom className={className} />
  if (tutor === 'chemgpt') return <FlaskConical className={className} />
  return (
    <svg viewBox="0 0 20 20" fill="none" className={className} aria-hidden="true">
      <path
        d="M3.5 11.2 6.2 15.8 9.8 5.2H16.5"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function SchoolSidebar({
  conversations,
  conversationTutors,
  activeId,
  activeTutor,
  open,
  onToggle,
  onSelectTutor,
  onNew,
  onSelect,
  onRename,
  onDelete,
}: {
  conversations: ConversationSummary[]
  conversationTutors: Record<number, SchoolTutorId>
  activeId: number | null
  activeTutor: SchoolTutorId
  open: boolean
  onToggle: () => void
  onSelectTutor: (tutor: SchoolTutorId) => void
  onNew: () => void
  onSelect: (id: number) => void
  onRename: (id: number, title: string) => void
  onDelete: (id: number) => void
}) {
  const { t } = useI18n()
  const [renamingId, setRenamingId] = useState<number | null>(null)
  const [armedDeleteId, setArmedDeleteId] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const renameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (renamingId !== null) renameRef.current?.select()
  }, [renamingId])

  const startRename = (conversation: ConversationSummary) => {
    setRenamingId(conversation.id)
    setDraft(conversation.title)
  }

  const commitRename = () => {
    if (renamingId === null) return
    const title = draft.trim()
    const previous = conversations.find(c => c.id === renamingId)
    setRenamingId(null)
    if (title && title !== previous?.title) onRename(renamingId, title)
  }

  return (
    <div
      className={`relative shrink-0 overflow-hidden border-e bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none ${
        open ? 'w-60' : 'w-11'
      }`}
    >
      {/* Collapsed rail: expand, new chat, plus direct tutor icons */}
      <div
        className={`${LAYER} w-11 items-center gap-1 py-3 ${
          open ? 'invisible opacity-0' : 'visible opacity-100'
        }`}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggle}
          aria-label={t('playgroundSessions.showSidebar')}
          title={t('playgroundSessions.showSidebar')}
        >
          <ChevronsRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onNew}
          aria-label={t('school.newProblem')}
          title={t('school.newProblem')}
        >
          <SquarePen className="size-4" />
        </Button>
        <div className="my-1.5 h-px w-6 bg-border/60" />
        {SCHOOL_TUTOR_ORDER.map(id => {
          const cfg = SCHOOL_TUTORS[id]
          const isSelected = activeTutor === id
          return (
            <Button
              key={id}
              variant="ghost"
              size="icon-sm"
              onClick={() => onSelectTutor(id)}
              aria-label={cfg.name}
              aria-pressed={isSelected}
              title={cfg.name}
              className={
                isSelected
                  ? 'bg-sky-600 text-white hover:bg-sky-700 hover:text-white'
                  : 'text-muted-foreground hover:text-foreground'
              }
            >
              <SchoolTutorIcon tutor={id} className="size-4" />
            </Button>
          )
        })}
      </div>

      {/* Expanded rail */}
      <div
        className={`${LAYER} w-60 ${open ? 'visible opacity-100' : 'invisible opacity-0'}`}
      >
        <div className="flex shrink-0 flex-col gap-2 border-b border-border/40 px-2.5 pt-1.5 pb-2.5">
          <div className="flex items-center justify-between">
            <span className="px-1 text-xs font-medium text-muted-foreground">
              {t('school.tutorsHeading')}
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onToggle}
              aria-label={t('playgroundSessions.hideSidebar')}
              title={t('playgroundSessions.hideSidebar')}
            >
              <ChevronsLeft className="size-4" />
            </Button>
          </div>

          <div className="space-y-1" role="radiogroup" aria-label={t('school.tutorsHeading')}>
            {SCHOOL_TUTOR_ORDER.map(id => {
              const cfg = SCHOOL_TUTORS[id]
              const selected = activeTutor === id
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  onClick={() => onSelectTutor(id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                    selected
                      ? 'bg-sky-600 text-white shadow-xs'
                      : 'text-foreground hover:bg-muted/70'
                  }`}
                >
                  <span
                    className={`flex size-6 shrink-0 items-center justify-center rounded-md ${
                      selected
                        ? 'bg-white/20 text-white'
                        : 'bg-sky-500/10 text-sky-600 dark:text-sky-400'
                    }`}
                  >
                    <SchoolTutorIcon tutor={id} className="size-3.5" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium leading-tight">
                      {cfg.name}
                    </span>
                    <span
                      className={`block truncate text-[11px] leading-tight ${
                        selected ? 'text-white/80' : 'text-muted-foreground'
                      }`}
                    >
                      {t(cfg.sidebarSubtitleKey)}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>

          <Button
            variant="outline"
            size="sm"
            className="w-full justify-center gap-2"
            onClick={onNew}
          >
            <SquarePen className="size-4" />
            <span className="truncate">{t('school.newProblem')}</span>
          </Button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {conversations.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              {t('school.historyEmpty')}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {conversations.map(conversation => {
                const isActive = conversation.id === activeId
                const armed = armedDeleteId === conversation.id
                const rowTutor = conversation.tutor ?? conversationTutors[conversation.id] ?? 'mathgpt'
                return (
                  <li key={conversation.id}>
                    {renamingId === conversation.id ? (
                      <input
                        ref={renameRef}
                        value={draft}
                        onChange={e => setDraft(e.target.value)}
                        onBlur={commitRename}
                        onKeyDown={e => {
                          if (e.key === 'Enter') { e.preventDefault(); commitRename() }
                          if (e.key === 'Escape') { e.preventDefault(); setRenamingId(null) }
                        }}
                        aria-label={t('playgroundSessions.renamePlaceholder')}
                        placeholder={t('playgroundSessions.renamePlaceholder')}
                        className="w-full rounded-lg border bg-background px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-ring/50"
                      />
                    ) : (
                      <div
                        className={`group flex items-center gap-0.5 rounded-lg pr-0.5 transition-colors ${
                          isActive ? 'bg-muted' : 'hover:bg-muted/60'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => onSelect(conversation.id)}
                          onDoubleClick={() => startRename(conversation)}
                          className="min-w-0 flex-1 px-2 py-1.5 text-left"
                        >
                          <span className="block truncate text-sm">
                            {conversation.title || t('playgroundSessions.untitled')}
                          </span>
                          <span className="block truncate text-[11px] text-muted-foreground">
                            {SCHOOL_TUTORS[rowTutor].name}
                          </span>
                        </button>
                        <DropdownMenu
                          onOpenChange={isOpen => { if (!isOpen) setArmedDeleteId(null) }}
                        >
                          <DropdownMenuTrigger
                            className={`${buttonVariants({ variant: 'ghost', size: 'icon-xs' })} shrink-0 opacity-0 transition-opacity focus-visible:opacity-100 group-hover:opacity-100 data-popup-open:opacity-100 data-pressed:opacity-100`}
                            aria-label={t('playgroundSessions.actions')}
                            title={t('playgroundSessions.actions')}
                          >
                            <MoreHorizontal className="size-3.5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            <DropdownMenuItem onClick={() => startRename(conversation)}>
                              <Pencil />
                              {t('playgroundSessions.rename')}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              variant="destructive"
                              closeOnClick={armed}
                              onClick={() => {
                                if (armed) { setArmedDeleteId(null); onDelete(conversation.id) }
                                else setArmedDeleteId(conversation.id)
                              }}
                            >
                              <Trash2 />
                              {armed ? t('common.confirm') : t('common.delete')}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
