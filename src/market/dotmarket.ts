/**
 * DotMarket adapter boundary.
 *
 * The DotMarket bundle references pricing.dotone.online and
 * pricecatcher.dotone.online, but the exact public endpoint, response schema,
 * token-list route, and logo fields have not yet been verified. This module
 * intentionally does not guess URLs or synthesize prices.
 */
export type MarketAsset = {
  symbol: string;
  name: string;
  priceUsd: number;
  logoUrl?: string;
  change24h?: number;
};

export type MarketResult =
  | { status: "available"; asset: MarketAsset }
  | { status: "unavailable"; reason: "endpoint-unverified" | "not-listed" | "invalid-response" | "request-failed" };

export type DotMarketFetcher = (symbol: string) => Promise<unknown>;

export function normalizeDotMarketAsset(value: unknown, expectedSymbol: string): MarketResult {
  if (!value || typeof value !== "object") return { status: "unavailable", reason: "invalid-response" };
  const item = value as Record<string, unknown>;
  const symbol = typeof item.symbol === "string" ? item.symbol.toUpperCase() : "";
  const name = typeof item.name === "string" ? item.name : "";
  const priceUsd = typeof item.priceUsd === "number" ? item.priceUsd : Number.NaN;
  if (symbol !== expectedSymbol.toUpperCase() || !name || !Number.isFinite(priceUsd) || priceUsd < 0) {
    return { status: "unavailable", reason: "invalid-response" };
  }
  return {
    status: "available",
    asset: {
      symbol,
      name,
      priceUsd,
      ...(typeof item.logoUrl === "string" && /^https:\/\//.test(item.logoUrl) ? { logoUrl: item.logoUrl } : {}),
      ...(typeof item.change24h === "number" && Number.isFinite(item.change24h) ? { change24h: item.change24h } : {}),
    },
  };
}

/** No default network fetch is performed until DotMarket's real API contract is verified. */
export async function getDotMarketAsset(
  symbol: string,
  fetcher?: DotMarketFetcher,
): Promise<MarketResult> {
  if (!fetcher) return { status: "unavailable", reason: "endpoint-unverified" };
  try {
    const response = await fetcher(symbol);
    if (response === null || response === undefined) return { status: "unavailable", reason: "not-listed" };
    return normalizeDotMarketAsset(response, symbol);
  } catch {
    return { status: "unavailable", reason: "request-failed" };
  }
}
