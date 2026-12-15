import { useState } from 'react'
import type { ReactNode } from 'react'
import { RNought } from '#/components/brand/RNought'
import {
  BridgeDiagram,
  FringeDiagram,
  R0Diagram,
  SignalDiagram,
  VelocityDiagram,
} from '#/components/shell/FaqDiagrams'

const ITEMS: Array<{ id: string; title: ReactNode; body: ReactNode }> = [
  {
    id: 'what',
    title: 'What is hastur?',
    body: (
      <>
        <p>
          hastur watches stories as they move through news, X, YouTube, and
          Reddit, and lines them up with tokens people launch around them. As
          development continues, other social platforms will be added.
        </p>
        <p>
          Pulse is the board. Each story carries Signal, Fringe, Velocity, and{' '}
          <RNought />, and sits in Early, Forming, or Outbreak.
        </p>
      </>
    ),
  },
  {
    id: 'values',
    title: (
      <>
        What are Signal, Fringe, Velocity, and <RNought />?
      </>
    ),
    body: (
      <>
        <p>
          Those are the four numbers on a story card. hastur calculates them
          from the posts and engagement on that story. Every account sees the
          same numbers.
        </p>
        <p>
          A dash means there is not enough material to score that one yet. Open
          the story to read the same numbers again, with a short hint under
          each.
        </p>
      </>
    ),
  },
  {
    id: 'signup',
    title: 'Do my sign-up answers change the board?',
    body: (
      <>
        <p>
          The sign-up questions ask how you trade: style, how long you hold,
          what you treat as a red flag, how much of a portfolio you put in
          memecoins, and the tool you use. We store those answers.
        </p>
        <p>
          They do not filter Pulse, and they do not change Signal, Fringe,
          Velocity, or <RNought />. Two people who answered differently still
          see the same stories and the same numbers.
        </p>
      </>
    ),
  },
  {
    id: 'change',
    title: 'Can I change those values?',
    body: (
      <>
        <p>
          You cannot type a new Signal, Fringe, Velocity, or <RNought />. Those
          update when hastur scores the story again.
        </p>
        <p>
          There is also no screen to redo the sign-up questions. Editing those
          answers would not move the numbers on a story.
        </p>
      </>
    ),
  },
  {
    id: 'signal',
    title: 'What is Signal, and how do I follow it?',
    body: (
      <>
        <p>
          Signal is how tightly the posts on a story are saying the same thing,
          even when the wording differs. A rising number means people are
          converging on one meaning.
        </p>
        <SignalDiagram />
        <p>
          When there is enough text from this hour and the hour before, Signal
          measures how much tighter those meanings are now than they were an
          hour ago. Until then, it is a first look at how alike the posts on
          the story are, and how much they overlap other recent coverage.
        </p>
        <p>
          Read it on the story card and at the top of the open story. It is
          rewritten the next time that story is scored. A dash means we could
          not score it yet.
        </p>
      </>
    ),
  },
  {
    id: 'fringe',
    title: 'What is Fringe, and how do I follow it?',
    body: (
      <>
        <p>
          Fringe is how far a niche frame has leaked into mainstream news and
          YouTube, compared with its usual level. Above 1 means it has left its
          bubble. On the open story, the hint says leaked above 1, and in
          bubble at 1 or below.
        </p>
        <FringeDiagram />
        <p>
          The score looks for phrases such as cover-up, deep state, hoax, or
          rigged election in this hour&apos;s news and YouTube, then divides
          that count by how often the phrase usually appears. If that history
          is missing, the first look is news and YouTube posts on the story
          divided by X posts.
        </p>
        <p>
          Follow the Fringe number on the card. It moves when new mainstream
          posts join the story.
        </p>
      </>
    ),
  },
  {
    id: 'velocity',
    title: 'What is Velocity, and how do I follow it?',
    body: (
      <>
        <p>
          Velocity is how many times faster this story is being engaged with
          than usual. It is shown with a ×. 1× is a normal pace. 5.5× means
          five and a half times the usual pace.
        </p>
        <VelocityDiagram />
        <p>
          When a post has enough of its own history, we compare its recent
          engagement rate with its usual rate, then take the middle value
          across the posts on the story. Until that history exists, we compare
          this story&apos;s engagement with the typical engagement of other
          recent posts.
        </p>
        <p>
          Follow the Velocity number on the card and on the open story. It
          updates when new engagement is recorded. A dash means the history is
          still too thin.
        </p>
      </>
    ),
  },
  {
    id: 'r0',
    title: (
      <>
        What is <RNought />, why does it matter, and how is it defined?
      </>
    ),
    body: (
      <>
        <p>
          <RNought /> is the reproduction number for the story. The 0 sits
          below the R, the same subscript epidemiologists use. It is the number
          that places the story in a column: under 1 stays in <strong>Early</strong>,
          from 1 to 2 moves to <strong>Forming</strong>, and above 2 enters{' '}
          <strong>Outbreak</strong>.
        </p>
        <R0Diagram />
        <p>
          Mathematically, hastur computes{' '}
          <span className="font-mono text-foreground">
            R₀ = (β × BridgeMultiplier × MemeFitMultiplier) / γ
          </span>
          :
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>Spread rate (β)</strong>: How fast independent posts pick up
            the same story, multiplied by <strong>Velocity</strong> (capped at 8×
            inside β). In the first-look pass, β scales with the story&apos;s{' '}
            <em>echo count</em> — how many distinct posts across the recent
            corpus share the same specific entities or story words. Once a story
            builds multi-hour engagement history, β blends new post arrivals with
            ongoing cross-outlet echo.
          </li>
          <li>
            <strong>Source-normalized Velocity</strong>: Each platform has its
            own engagement scale (YouTube trending videos carry thousands of
            views/likes, X posts carry tens or hundreds of likes/retweets, while
            RSS news headlines carry feed-rank weights). Velocity compares each
            post against the median baseline of <em>its own platform</em> so raw
            YouTube chart views do not artificially inflate β.
          </li>
          <li>
            <strong>Decay rate (γ = ln(2) / halfLife)</strong>: How fast
            attention fades. Until a post&apos;s engagement pace peaks and drops
            by half, hastur uses a 6-hour prior half-life (
            <span className="font-mono text-foreground">γ ≈ 0.1155</span>). When
            engagement keeps accelerating without decaying, half-life stretches
            and <RNought /> climbs.
          </li>
          <li>
            <strong>Why a big single-outlet headline starts in Early</strong>:
            A breaking article from a single RSS feed starts with a seed{' '}
            <RNought /> below 1.0 because one article alone is not yet a
            multi-post cascade. As soon as additional news outlets, Reddit
            threads, or X posts echo the same subject — or cross the social↔news{' '}
            <strong>Bridge</strong> — echo and the Bridge multiplier push{' '}
            <RNought /> past 1.0 (Forming) and 2.0 (Outbreak).
          </li>
        </ul>
        <p>
          Follow <RNought /> on the card. When it crosses 1 or 2, the story
          changes column on Pulse.
        </p>
      </>
    ),
  },
  {
    id: 'memefit',
    title:
      'Why do some stories show a Meme Fit tag, and what makes a good memecoin narrative?',
    body: (
      <>
        <p>
          High view counts alone do not make a good memecoin. Music videos,
          movie trailers, sponsored giveaway tweets, and generic &ldquo;How
          To&rdquo; explainers often rack up large raw engagement numbers on
          YouTube or X, but trenchers rarely tokenize them.
        </p>
        <p>
          hastur evaluates every narrative for <strong>Meme Fit</strong> and
          displays a badge when a story stands out as particularly strong or
          weak memecoin lore:
        </p>
        <ul className="list-disc space-y-1.5 pl-5">
          <li>
            <strong>High Meme Fit (Mascot / Animal, Viral Stunt, Ticker Hook)</strong>
            : Stories with a named animal or zoo creature (e.g. a baby hippo,
            dibbler, or turtle), an absurd real-world stunt or caught-in-4k
            incident, or a punchy <span className="font-mono">$TICKER</span> /
            quoted phrase that gives traders an instant visual identity.
          </li>
          <li>
            <strong>
              Low Meme Fit (Music / Trailer, Promo / Shill, How-To / Edu,
              Corporate / Macro)
            </strong>
            : Auto-generated YouTube music topic uploads, official trailers,
            sponsored engagement-farm posts, educational listicles, and dry
            corporate earnings news. These are tagged on the card and receive a{' '}
            <strong>β demotion penalty</strong> so they stay in Early instead of
            crowding Forming or Outbreak.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'lanes',
    title: 'What are Early, Forming, and Outbreak?',
    body: (
      <>
        <p>These are the three columns on Pulse.</p>
        <p>
          Early is <RNought /> under 1, or a story that has no score yet. New
          stories from the last 24 hours can sit here. If a story is still
          Early after those 24 hours, it leaves the live board and sits in
          Archived.
        </p>
        <p>
          Forming is <RNought /> from 1 to 2. The story is spreading, and it
          has not broken out.
        </p>
        <p>
          Outbreak is <RNought /> above 2. Those stories are ordered with the
          highest <RNought /> first.
        </p>
        <p>
          To follow progress, watch which column the story is in, and open it
          to read <RNought />. The Updated shelf lists older stories that left
          Early and were refreshed in the last 24 hours.
        </p>
      </>
    ),
  },
  {
    id: 'bridge',
    title: 'What is Bridge, and how do I read it?',
    body: (
      <>
        <p>
          A true bridge is a social post meeting a news post on the same story.
          X, YouTube, and TikTok are social. Each news outlet is its own
          column, so two papers sit side by side. They do not bridge each
          other. Each one that meets social still adds to the score.
        </p>
        <BridgeDiagram />
        <p>
          Read the picture down the columns. Each column is one element. Each
          dot is a post, and the number beside it is impressions. A gold line
          means that social post correlates with that news post. A thicker line
          is more impressions on the pair. A social post with no line has not
          met the news.
        </p>
        <p>
          The score looks at the last hour. More gold lines, more news outlets
          on the crossing, and a higher impression total raise how much the
          bridge adds to <RNought />.
        </p>
        <p>
          If the story has fewer than two posts, the graph says there is not
          enough to draw a bridge yet.
        </p>
      </>
    ),
  },
  {
    id: 'dust',
    title: 'What does dust mean?',
    body: (
      <>
        <p>
          Dust is the end of a token&apos;s run. On a story, a token that has
          turned to dust wears the{' '}
          <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[11px] font-bold text-red-400">
            dust
          </span>{' '}
          capsule, and its ticker is red. A token that is still going wears the{' '}
          <span className="rounded-full border border-white/30 bg-white/15 px-2 py-0.5 text-[11px] font-bold text-white">
            live
          </span>{' '}
          capsule, and its ticker stays white.
        </p>
        <p>
          A token turns to dust when it has no real price after the idle
          window, when the price has fallen far enough from its high, or when
          it is older than a week. After that it stays in the red capsule. It
          is finished, and it no longer counts as a live match on the story.
        </p>
      </>
    ),
  },
  {
    id: 'access',
    title: 'Is everything here on my account yet?',
    body: (
      <p>
        Development is ongoing. A feature described in this FAQ might not be on
        your account yet.
      </p>
    ),
  },
]

export function FaqList() {
  const [open, setOpen] = useState<Record<string, boolean>>({})

  return (
    <div className="space-y-2">
      {ITEMS.map((item) => {
        const isOpen = Boolean(open[item.id])
        return (
          <section
            key={item.id}
            id={item.id}
            className="panel scroll-mt-20 overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={isOpen}
              onClick={() =>
                setOpen((prev) => ({ ...prev, [item.id]: !prev[item.id] }))
              }
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold"
            >
              <span>{item.title}</span>
              <span aria-hidden className="text-muted-foreground">
                {isOpen ? '−' : '+'}
              </span>
            </button>
            {isOpen ? (
              <div className="space-y-3 px-4 pb-4 text-sm leading-relaxed text-muted-foreground">
                {item.body}
              </div>
            ) : null}
          </section>
        )
      })}
    </div>
  )
}
