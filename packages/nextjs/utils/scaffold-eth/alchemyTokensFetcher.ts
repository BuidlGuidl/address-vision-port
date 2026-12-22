import { Chain, formatUnits } from "viem";
import scaffoldConfig from "~~/scaffold.config";
import { RPC_CHAIN_NAMES } from "~~/utils/scaffold-eth/networks";

export type TokenBalance = {
  name: string;
  symbol: string;
  balance: string;
  decimals: number;
  usd_value: number | null;
};

type AlchemyToken = {
  tokenAddress: string | null;
  tokenBalance: string;
  tokenMetadata?: { name: string | null; symbol: string | null; decimals: number | null };
  tokenPrices?: { currency: string; value: string }[];
};

// Wallets full of airdropped spam can span many pages; stop after this many.
const MAX_PAGES = 10;

/**
 * Fetches native + ERC-20 balances with USD prices for one chain from Alchemy's Portfolio API.
 * Tokens with a zero balance or without a known USD price (mostly spam) are left out.
 */
export const alchemyTokensFetcher = async ([address, chain]: [string, Chain]): Promise<{ result: TokenBalance[] }> => {
  const network = RPC_CHAIN_NAMES[chain.id];
  if (!network) {
    throw new Error(`Alchemy does not support chain ${chain.id}.`);
  }

  const url = `https://api.g.alchemy.com/data/v1/${scaffoldConfig.alchemyApiKey}/assets/tokens/by-address`;
  const tokens: AlchemyToken[] = [];
  let pageKey: string | undefined;

  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await fetch(url, {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json" },
      body: JSON.stringify({
        addresses: [{ address, networks: [network] }],
        withMetadata: true,
        withPrices: true,
        includeNativeTokens: true,
        includeErc20Tokens: true,
        ...(pageKey ? { pageKey } : {}),
      }),
    });
    if (!response.ok) {
      throw new Error(await response.text());
    }
    const { data } = await response.json();
    tokens.push(...(data?.tokens || []));
    pageKey = data?.pageKey;
    if (!pageKey) break;
  }

  const result: TokenBalance[] = [];
  for (const token of tokens) {
    const isNative = !token.tokenAddress;
    const decimals = isNative ? chain.nativeCurrency.decimals : token.tokenMetadata?.decimals;
    const price = parseFloat(token.tokenPrices?.find(p => p.currency === "usd")?.value ?? "");
    if (decimals === null || decimals === undefined || isNaN(price)) continue;

    const balance = BigInt(token.tokenBalance);
    if (balance === 0n) continue;

    result.push({
      name: (isNative ? chain.nativeCurrency.name : token.tokenMetadata?.name) || "Unknown",
      symbol: (isNative ? chain.nativeCurrency.symbol : token.tokenMetadata?.symbol) || "?",
      balance: balance.toString(),
      decimals,
      usd_value: parseFloat(formatUnits(balance, decimals)) * price,
    });
  }

  result.sort((a, b) => (b.usd_value || 0) - (a.usd_value || 0));
  return { result };
};
