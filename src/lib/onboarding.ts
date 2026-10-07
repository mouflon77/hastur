/** Profile onboarding. Option ids are what we store; labels are for the UI and charts. */

export const ONBOARDING_QUESTIONS = [
  {
    id: 'style',
    title: 'The Strategy Profile',
    prompt: 'What is your primary trading style?',
    options: [
      {
        id: 'instant',
        label: 'Instant entry',
        detail: 'Buying the minute a token launches or goes live.',
      },
      {
        id: 'narrative',
        label: 'Narrative hunting',
        detail: 'Trading major trends like AI, politics, or viral social media memes.',
      },
      {
        id: 'sniper',
        label: 'Sniper bots',
        detail: 'Using automated tools to get into the absolute first block of a launch.',
      },
      {
        id: 'spread',
        label: 'Spread betting',
        detail: 'Putting small amounts into numerous different coins hoping one hits 100x.',
      },
      {
        id: 'alpha',
        label: 'Alpha follower',
        detail: 'Copy-trading or buying what top callers and smart money wallets recommend.',
      },
    ],
  },
  {
    id: 'horizon',
    title: 'The Time Horizon',
    prompt: 'How long do you typically hold a memecoin position?',
    options: [
      {
        id: 'seconds',
        label: 'Seconds to minutes',
        detail: 'Scalping the immediate volatility and getting out fast.',
      },
      {
        id: 'hours',
        label: 'A few hours to a day',
        detail: 'Riding the initial hype wave and exiting before the day ends.',
      },
      {
        id: 'days',
        label: 'Days to weeks',
        detail: 'Building a position and waiting for a major community push or exchange listing.',
      },
      {
        id: 'long',
        label: 'Long term',
        detail: 'Holding until it hits a target market cap or completely runs its course.',
      },
    ],
  },
  {
    id: 'redflag',
    title: 'The Risk & Security Focus',
    prompt: 'What is your biggest red flag when auditing a new token?',
    options: [
      {
        id: 'liquidity',
        label: 'Unlocked liquidity',
        detail: 'The risk of the liquidity pool being pulled instantly.',
      },
      {
        id: 'supply',
        label: 'Dev or insider supply',
        detail: 'A few top wallets holding too high a percentage of the total supply.',
      },
      {
        id: 'bundled',
        label: 'Bundled launches',
        detail: 'Sniper bots or insiders occupying the entire initial supply on launch.',
      },
      {
        id: 'community',
        label: 'Low community activity',
        detail: 'A lack of organic growth and active engagement on X or Telegram.',
      },
    ],
  },
  {
    id: 'allocation',
    title: 'The Portfolio Allocation',
    prompt: 'How much of your total crypto portfolio is currently allocated to memecoins?',
    options: [
      {
        id: 'conservative',
        label: 'Conservative',
        detail: 'Under 10% of my total crypto holdings.',
      },
      {
        id: 'moderate',
        label: 'Moderate',
        detail: '10% to 50% of my holdings.',
      },
      {
        id: 'aggressive',
        label: 'Aggressive',
        detail: '51% to 99% of my portfolio.',
      },
      {
        id: 'maximized',
        label: 'Maximized',
        detail: '100% of my capital is allocated to memecoins.',
      },
    ],
  },
  {
    id: 'tool',
    title: 'The Toolkit & Infrastructure',
    prompt: 'What is your primary tool for executing trades?',
    options: [
      {
        id: 'cex',
        label: 'Centralised Platforms',
        detail: 'Buying directly through Robinhood.',
      },
      {
        id: 'dex',
        label: 'DEX Interfaces',
        detail: 'Trading on Jupiter, Raydium, or pump.fun.',
      },
      {
        id: 'terminal',
        label: 'Trading Terminals',
        detail: 'Using advanced platforms like BullX, Photon, or Dexscreener.',
      },
      {
        id: 'telegram',
        label: 'Telegram Bots',
        detail: 'Using automated messaging bots for fast execution.',
      },
    ],
  },
] as const

export type OnboardingQuestionId = (typeof ONBOARDING_QUESTIONS)[number]['id']

export type OnboardingAnswers = Partial<Record<OnboardingQuestionId, string>>

export type OnboardingSlice = {
  optionId: string
  label: string
  count: number
}

export type OnboardingQuestionStats = {
  questionId: OnboardingQuestionId
  title: string
  prompt: string
  total: number
  slices: OnboardingSlice[]
}

export function onboardingOption(
  questionId: string,
  optionId: string,
): { questionId: OnboardingQuestionId; optionId: string } {
  const question = ONBOARDING_QUESTIONS.find((q) => q.id === questionId)
  if (!question) throw new Error('Unknown question')
  const option = question.options.find((o) => o.id === optionId)
  if (!option) throw new Error('Unknown answer')
  return { questionId: question.id, optionId: option.id }
}

export function isOnboardingComplete(answers: OnboardingAnswers): boolean {
  return ONBOARDING_QUESTIONS.every((q) =>
    q.options.some((o) => o.id === answers[q.id]),
  )
}

export function onboardingStats(
  rows: Array<{ question_id: string; option_id: string; count: number }>,
): OnboardingQuestionStats[] {
  return ONBOARDING_QUESTIONS.map((question) => {
    const slices = question.options.map((option) => ({
      optionId: option.id,
      label: option.label,
      count: rows
        .filter((row) => row.question_id === question.id && row.option_id === option.id)
        .reduce((sum, row) => sum + row.count, 0),
    }))
    return {
      questionId: question.id,
      title: question.title,
      prompt: question.prompt,
      total: slices.reduce((sum, slice) => sum + slice.count, 0),
      slices,
    }
  })
}
