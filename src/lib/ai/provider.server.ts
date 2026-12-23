/** Which model does the work (architecture.md D12). Keys are read here, on the server, and nowhere else in capture. */
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogle } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import type { LanguageModel } from 'ai'

type Create = (modelId: string) => LanguageModel

const PROVIDERS = {
  anthropic: { key: 'ANTHROPIC_API_KEY', words: 'claude-haiku-5-5', grammar: 'claude-sonnet-5-6', make: (apiKey: string): Create => {
    const provider = createAnthropic({ apiKey })
    return (id) => provider(id)
  } },
  openai: { key: 'OPENAI_API_KEY', words: 'gpt-6-luna', grammar: 'gpt-6.2-sol', make: (apiKey: string): Create => {
    const provider = createOpenAI({ apiKey })
    return (id) => provider(id)
  } },
  google: { key: 'GOOGLE_GENERATIVE_AI_API_KEY', words: 'gemini-3.5-flash-lite', grammar: 'gemini-3.8-flash', make: (apiKey: string): Create => {
    const provider = createGoogle({ apiKey })
    return (id) => provider(id)
  } },
} as const

export type ModelUse = 'words' | 'grammar'
export type Models = { provider: string; model: (use: ModelUse) => LanguageModel }

/** Null without a key for the chosen provider, or with a provider that is not one of the three. */
export function modelsFromEnv(env: Record<string, string | undefined> = process.env): Models | null {
  const name = env.VIRE_AI_PROVIDER?.trim() || 'anthropic'
  if (!Object.hasOwn(PROVIDERS, name)) return null
  const provider = PROVIDERS[name as keyof typeof PROVIDERS]
  const key = env[provider.key]?.trim()
  if (!key) return null
  const create = provider.make(key)
  return {
    provider: name,
    model: (use) => create((use === 'words' ? env.VIRE_AI_MODEL?.trim() : env.VIRE_AI_GRAMMAR_MODEL?.trim()) || provider[use]),
  }
}
