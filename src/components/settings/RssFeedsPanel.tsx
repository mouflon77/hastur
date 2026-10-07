import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState, useTransition } from 'react'
import type { RssFeed } from '#/data/queries/rssFeeds'
import { ageLabel } from '#/modules/ingest/trends'
import {
  addRssFeedFn,
  deleteRssFeedFn,
  listRssFeedsFn,
  probeRssFeedsFn,
  setRssFeedEnabledFn,
} from '#/server/rss'
import { cn } from '#/lib/cn'

export function RssFeedsPanel() {
  const list = useServerFn(listRssFeedsFn)
  const probe = useServerFn(probeRssFeedsFn)
  const add = useServerFn(addRssFeedFn)
  const setEnabled = useServerFn(setRssFeedEnabledFn)
  const remove = useServerFn(deleteRssFeedFn)
  const [feeds, setFeeds] = useState<RssFeed[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [pending, start] = useTransition()

  useEffect(() => {
    let cancelled = false
    list()
      .then((rows) => {
        if (!cancelled) setFeeds(rows)
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not load feeds')
        }
      })
    return () => {
      cancelled = true
    }
  }, [list])

  function load() {
    setError(null)
    start(async () => {
      try {
        setFeeds(await list())
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not load feeds')
      }
    })
  }

  function check() {
    setError(null)
    start(async () => {
      try {
        setFeeds(await probe())
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Check failed')
      }
    })
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    start(async () => {
      try {
        await add({ data: { name, url } })
        setName('')
        setUrl('')
        setFeeds(await list())
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not add feed')
      }
    })
  }

  return (
    <section className="panel space-y-5 p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-tight">News RSS</h2>
          <p className="mt-1 max-w-xl text-xs text-muted-foreground">
            Checks rotate. Each press reads the feed that has waited longest, then
            that feed goes to the back of the queue. The news job uses the same
            queue, one feed every 5 minutes. A check stores the item count and newest
            title. It does not rematch coins.
          </p>
        </div>
        <div className="flex gap-2">
          {feeds == null ? (
            <button type="button" className="btn-glass" disabled={pending} onClick={load}>
              {pending ? 'Loading…' : 'Load feeds'}
            </button>
          ) : (
            <button type="button" className="btn-glass" disabled={pending} onClick={check}>
              {pending ? 'Checking…' : 'Check next'}
            </button>
          )}
        </div>
      </div>

      {error ? <p className="text-xs text-risk">{error}</p> : null}

      {feeds ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 text-muted-foreground">
                <th className="py-2 pr-3 font-semibold">Name</th>
                <th className="py-2 pr-3 font-semibold">Link</th>
                <th className="py-2 pr-3 font-semibold">Result</th>
                <th className="py-2 pr-3 font-semibold">Newest headline</th>
                <th className="py-2 font-semibold"> </th>
              </tr>
            </thead>
            <tbody>
              {feeds.map((feed) => (
                <tr key={feed.id} className="border-b border-white/5 align-top">
                  <td className="py-3 pr-3">
                    <div className="font-semibold text-foreground">{feed.name}</div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground">
                      {feed.enabled ? 'On' : 'Off'}
                      {feed.builtin ? ' · built-in' : ''}
                      {feed.last_checked_at
                        ? ` · checked ${ageLabel(feed.last_checked_at)}`
                        : ' · not checked'}
                    </div>
                  </td>
                  <td className="max-w-[240px] py-3 pr-3">
                    <a
                      href={feed.url}
                      target="_blank"
                      rel="noreferrer"
                      className="break-all font-mono text-[10px] text-brand hover:underline"
                    >
                      {feed.url}
                    </a>
                  </td>
                  <td className="py-3 pr-3">
                    <FeedResult feed={feed} />
                  </td>
                  <td className="max-w-[220px] py-3 pr-3 text-muted-foreground">
                    {feed.last_sample ?? '—'}
                  </td>
                  <td className="py-3 text-right">
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        className="btn-glass text-[11px]"
                        disabled={pending}
                        onClick={() =>
                          start(async () => {
                            setError(null)
                            try {
                              await setEnabled({
                                data: { id: feed.id, enabled: !feed.enabled },
                              })
                              setFeeds(await list())
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : 'Update failed',
                              )
                            }
                          })
                        }
                      >
                        {feed.enabled ? 'Turn off' : 'Turn on'}
                      </button>
                      {feed.builtin ? null : (
                        <button
                          type="button"
                          className="btn-glass text-[11px]"
                          disabled={pending}
                          onClick={() =>
                            start(async () => {
                              setError(null)
                              try {
                                await remove({ data: { id: feed.id } })
                                setFeeds(await list())
                              } catch (err) {
                                setError(
                                  err instanceof Error ? err.message : 'Remove failed',
                                )
                              }
                            })
                          }
                        >
                          Remove
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          Load the list to see each feed’s name, link, and last result.
        </p>
      )}

      <form onSubmit={submit} className="grid gap-3 border-t border-white/8 pt-4 md:grid-cols-[1fr_2fr_auto]">
        <label className="block text-xs">
          <span className="mb-1 block font-semibold text-muted-foreground">Name</span>
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="BBC World"
            required
            maxLength={80}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-semibold text-muted-foreground">RSS link</span>
          <input
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://example.com/rss.xml"
            required
            type="url"
            maxLength={500}
            className="w-full rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm outline-none focus:border-brand/50"
          />
        </label>
        <div className="flex items-end">
          <button type="submit" className="btn-amber" disabled={pending}>
            {pending ? 'Saving…' : 'Add feed'}
          </button>
        </div>
      </form>
    </section>
  )
}

function FeedResult({ feed }: { feed: RssFeed }) {
  if (feed.last_ok == null) {
    return <span className="text-muted-foreground">Not checked</span>
  }
  if (feed.last_ok) {
    return (
      <span className={cn('font-semibold text-signal')}>
        {feed.last_items ?? 0} items
      </span>
    )
  }
  return (
    <span className="font-semibold text-risk">
      {feed.last_error ?? '0 items'}
    </span>
  )
}
