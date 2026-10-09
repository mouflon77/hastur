import { Share2 } from 'lucide-react'
import { useState } from 'react'
import { cn } from '#/lib/cn'

/** Copy or share the public alphanumeric address for one story. */
export function ShareStory({
  code,
  className,
}: {
  code: string
  className?: string
}) {
  const [note, setNote] = useState<string | null>(null)
  if (!code) return null
  return (
    <button
      type="button"
      aria-label="Share this story"
      title={note ?? 'Share this story'}
      onClick={(event) => {
        event.stopPropagation()
        event.preventDefault()
        const url = `${window.location.origin}/s/${code}`
        void (async () => {
          if (typeof navigator.share === 'function') {
            try {
              await navigator.share({ url })
              return
            } catch (error) {
              if (error instanceof DOMException && error.name === 'AbortError') return
            }
          }
          try {
            await navigator.clipboard.writeText(url)
            setNote('Link copied')
            window.setTimeout(() => setNote(null), 1600)
          } catch {
            setNote(url)
          }
        })()
      }}
      className={cn(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-black/30 text-muted-foreground transition-colors hover:border-white/25 hover:text-foreground',
        className,
      )}
    >
      <Share2 className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}
