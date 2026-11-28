import chainConfig from "@/config/chains.json";
import { z } from "zod";

const chainSchema = z.object({
  key: z.string(),
  name: z.string(),
  chainId: z.number().int().positive(),
  rpcEnv: z.string(),
  /** Optional public fallback URL; credentials still belong in rpcEnv. */
  defaultRpcUrl: z.string().url().optional(),
  explorerApiBase: z.string().url(),
  isTestnet: z.boolean(),
  enabled: z.boolean(),
});

export type ChainConfig = z.infer<typeof chainSchema>;

export const CHAINS: ChainConfig[] = z.array(chainSchema).parse(chainConfig);
export const MAINNET_CHAINS = CHAINS.filter((c) => !c.isTestnet && c.enabled);
export const CHAIN_BY_KEY = new Map(CHAINS.map((c) => [c.key, c]));
export const CHAIN_BY_ID = new Map(CHAINS.map((c) => [c.chainId, c]));

/** DefiLlama uses display names such as "Ethereum", "Arbitrum", "Base". */
export function matchConfiguredChain(names: string[] | null | undefined): ChainConfig[] {
  if (!names) return [];
  return CHAINS.filter((c) => names.some((n) => n.toLowerCase() === c.name.toLowerCase()));
}

export function rpcUrlFor(chainKey: string): string | undefined {
  const chain = CHAIN_BY_KEY.get(chainKey);
  if (!chain) return undefined;
  return process.env[chain.rpcEnv] || chain.defaultRpcUrl || undefined;
}
