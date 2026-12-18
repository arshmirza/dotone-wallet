import { defineChain } from "viem";

export const dotone = defineChain({
  id: 505,
  name: "DotOne Smart Chain",
  nativeCurrency: {
    name: "DOTO",
    symbol: "DOTO",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: ["https://rpc.dotone.online"],
      webSocket: ["wss://ws.dotone.online"],
    },
  },
  blockExplorers: {
    default: {
      name: "DotScan",
      url: "https://dotscan.one",
    },
  },
});

export const DOTO_TOKEN_ADDRESS =
  "0x044b2ED77214aeA517e811f5c80980511F8ff326" as const;