export type ModelTokenRates = {
  inputPerMillion: number
  outputPerMillion: number
  cachedReadPerMillion: number
  cachedWritePerMillion: number
}

const PRICING_RULES: readonly { pattern: RegExp; rates: ModelTokenRates }[] = [
  {
    pattern: /deepseek.*(r1|reasoner)/i,
    rates: {
      inputPerMillion: 0.55,
      outputPerMillion: 2.19,
      cachedReadPerMillion: 0.14,
      cachedWritePerMillion: 0.55
    }
  },
  {
    pattern: /deepseek/i,
    rates: {
      inputPerMillion: 0.27,
      outputPerMillion: 1.1,
      cachedReadPerMillion: 0.07,
      cachedWritePerMillion: 0.27
    }
  },
  {
    pattern: /claude.*opus/i,
    rates: {
      inputPerMillion: 15,
      outputPerMillion: 75,
      cachedReadPerMillion: 1.5,
      cachedWritePerMillion: 18.75
    }
  },
  {
    pattern: /claude.*haiku/i,
    rates: {
      inputPerMillion: 0.8,
      outputPerMillion: 4,
      cachedReadPerMillion: 0.08,
      cachedWritePerMillion: 1
    }
  },
  {
    pattern: /claude/i,
    rates: {
      inputPerMillion: 3,
      outputPerMillion: 15,
      cachedReadPerMillion: 0.3,
      cachedWritePerMillion: 3.75
    }
  },
  {
    pattern: /(o4-mini|gpt-4o-mini|gemini.*flash|flash)/i,
    rates: {
      inputPerMillion: 0.3,
      outputPerMillion: 1.2,
      cachedReadPerMillion: 0.075,
      cachedWritePerMillion: 0.3
    }
  },
  {
    pattern: /gemini/i,
    rates: {
      inputPerMillion: 1.25,
      outputPerMillion: 10,
      cachedReadPerMillion: 0.3125,
      cachedWritePerMillion: 1.25
    }
  },
  {
    pattern: /(gpt-5|codex|o3|gpt-4)/i,
    rates: {
      inputPerMillion: 2.5,
      outputPerMillion: 10,
      cachedReadPerMillion: 0.625,
      cachedWritePerMillion: 2.5
    }
  }
]

const FALLBACK_RATES: ModelTokenRates = {
  inputPerMillion: 1,
  outputPerMillion: 4,
  cachedReadPerMillion: 0.25,
  cachedWritePerMillion: 1
}

export function resolveModelTokenRates(modelId: string): ModelTokenRates {
  const normalized = modelId.trim()
  for (const rule of PRICING_RULES) {
    if (rule.pattern.test(normalized)) {
      return rule.rates
    }
  }
  return FALLBACK_RATES
}

export function estimateRelayTurnCost(input: {
  model: string
  inputTokens: number
  outputTokens: number
  cachedReadTokens: number
  cachedWriteTokens: number
  multiplier?: number
}): { estimatedCostUsd: number; cacheSavedUsd: number } {
  const rates = resolveModelTokenRates(input.model)
  const scale = input.multiplier && input.multiplier > 0 ? input.multiplier : 1
  const million = 1_000_000
  const inputCost = (Math.max(0, input.inputTokens) / million) * rates.inputPerMillion
  const outputCost = (Math.max(0, input.outputTokens) / million) * rates.outputPerMillion
  const cacheReadCost = (Math.max(0, input.cachedReadTokens) / million) * rates.cachedReadPerMillion
  const cacheWriteCost =
    (Math.max(0, input.cachedWriteTokens) / million) * rates.cachedWritePerMillion
  const fullCacheInputCost = (Math.max(0, input.cachedReadTokens) / million) * rates.inputPerMillion
  const estimatedCostUsd = (inputCost + outputCost + cacheReadCost + cacheWriteCost) * scale
  const cacheSavedUsd = Math.max(0, fullCacheInputCost - cacheReadCost) * scale
  return {
    estimatedCostUsd: Number(estimatedCostUsd.toFixed(6)),
    cacheSavedUsd: Number(cacheSavedUsd.toFixed(6))
  }
}
