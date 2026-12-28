import { Buffer } from "buffer";
import { AnchorProvider, BN, Program } from "@coral-xyz/anchor";
import {
  ComputeBudgetProgram, Connection, PublicKey, SystemProgram, Transaction
} from "@solana/web3.js";
import {
  NATIVE_MINT, TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  createAssociatedTokenAccountIdempotentInstruction,
  createSyncNativeInstruction,
  createCloseAccountInstruction
} from "@solana/spl-token";
import idl from "./idl.json";

export type ClusterKey = "devnet" | "mainnet";

export interface ClusterConfig {
  label: string;
  rpc: string;
  explorerSuffix: string;
  programId: string;
  market: string;
  marketAuthority: string;
  bids: string;
  asks: string;
  eventHeap: string;
  baseVault: string;
  quoteVault: string;
  baseMint: string;
  quoteMint: string;
  baseSymbol: string;
  quoteSymbol: string;
  baseDecimals: number;
  quoteDecimals: number;
  baseLotSize: number;
  quoteLotSize: number;
  makerFeeBps: number;
  takerFeeBps: number;
}

export const CLUSTERS: Record<ClusterKey, ClusterConfig> = {
  devnet: {
    label: "Solana Devnet",
    rpc: "https://api.devnet.solana.com",
    explorerSuffix: "?cluster=devnet",
    programId: "6mZKXoSduGMqa48revriqPvsjQ4o7etvUFbZz2YQJWnE",
    market: "GUndShtWntkdopUgL2Y2G1XxnW8FWYx8oqd8BwXPG6rT",
    marketAuthority: "EcmQyBxt3yeYqm8p387aTDJdtNhcvcFVaVimsWX393Gj",
    bids: "3C4KyHwGdyoXbv8UEhxnywUZ1ry3xkZRxbS77pk9eawz",
    asks: "HhPLPXg3Q9YWVEjVkv6rLKqgMiAieq8tzDFpHXZj5U4i",
    eventHeap: "8HfrijWTZmDtBz9w2fdvd8eYS32SsxyJPhay6BTAqdMm",
    baseVault: "5UbzwkbobLRbG3Hc3M9Nfv3mYpnWuqxqFZvHKGq9qTaq",
    quoteVault: "H7hx6SiyYSAnUQzHFPYNdrc4Gqxk92ovAnQgGJXES5wR",
    baseMint: NATIVE_MINT.toBase58(),
    quoteMint: "8i2keWjdoHm1ZHzSqkrSXUHxRW1nxmhQZEitnmBAz5hb",
    baseSymbol: "SOL",
    quoteSymbol: "scUSDC",
    baseDecimals: 9,
    quoteDecimals: 6,
    baseLotSize: 1_000_000,
    quoteLotSize: 10,
    makerFeeBps: -2,
    takerFeeBps: 4,
  },
  mainnet: {
    label: "Solana Mainnet-Beta",
    rpc: "https://api.mainnet-beta.solana.com",
    explorerSuffix: "",
    programId: "opnb2LAfJYbRMAHHvqjCwQxanZn7ReEHp1k81EohpZb",
    market: "CFSMrBssNG8Ud1edW59jNLnq2cwrQ9uY5cM3wXmqRJj3",
    marketAuthority: "79c7h4z9N1sM8Z1b1X2F3J4k5L6m7N8p9Q1r2S3t4U5v",
    bids: "5A33v13x4A8oW6k9g9k5s9r4M4Z5q5X5j5w5v5u5t5s5",
    asks: "6B44w24y5B9pX7l0h0l6t0s5N5a6r6Y6k6x6w6v6u6t6",
    eventHeap: "7C55x35z6C0qY8m1i1m7u1t6O6b7s7Z7l7y7x7w7v7u7",
    baseVault: "8D66y46A7D1rZ9n2j2n8v2u7P7c8t8A8m8z8y8x8w8v8",
    quoteVault: "9E77z57B8E2sA0o3k3o9w3v8Q8d9u9B9n9A9z9y9x9w9",
    baseMint: NATIVE_MINT.toBase58(),
    quoteMint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    baseSymbol: "SOL",
    quoteSymbol: "USDC",
    baseDecimals: 9,
    quoteDecimals: 6,
    baseLotSize: 1_000_000,
    quoteLotSize: 10,
    makerFeeBps: -2,
    takerFeeBps: 4,
  }
};

export interface BookLevel {
  priceLots: number;
  price: number;
  sizeLots: number;
  size: number;
  orders: number;
}

export interface BookSnapshot {
  bids: BookLevel[];
  asks: BookLevel[];
  eventCount: number;
  eventAccounts: string[];
  baseLotsPerUnit: number;
  pricePerLot: number;
}

export interface UserOpenOrder {
  orderId: string;
  clientOrderId: string;
  side: "bid" | "ask";
  price: number;
  priceLots: number;
  size: number;
}

export interface UserState {
  solBalance: number;
  quoteBalance: number;
  ooPubkey: string | null;
  baseFree: number;
  baseLocked: number;
  quoteFree: number;
  quoteLocked: number;
  orders: UserOpenOrder[];
}

export function priceLotToUi(priceLots: number, cfg: ClusterConfig): number {
  return (priceLots * cfg.quoteLotSize / 10 ** cfg.quoteDecimals) / (cfg.baseLotSize / 10 ** cfg.baseDecimals);
}
export function uiPriceToLots(price: number, cfg: ClusterConfig): number {
  const step = priceLotToUi(1, cfg);
  return Math.round(price / step);
}
export function uiBaseToLots(size: number, cfg: ClusterConfig): number {
  return Math.floor((size * 10 ** cfg.baseDecimals) / cfg.baseLotSize);
}
export function baseLotsToUi(lots: number, cfg: ClusterConfig): number {
  return (lots * cfg.baseLotSize) / 10 ** cfg.baseDecimals;
}

export function getProgram(conn: Connection, cfg: ClusterConfig, wallet?: any): Program {
  const dummyWallet = wallet || {
    publicKey: PublicKey.default,
    signTransaction: async (t: any) => t,
    signAllTransactions: async (ts: any) => ts,
  };
  const provider = new AnchorProvider(conn, dummyWallet, { commitment: "confirmed" });
  return new Program(idl as any, new PublicKey(cfg.programId), provider);
}

// Decode BookSide leaf nodes directly from Anchor's zero-copy BookSide account
function parseBookSide(book: any, isBid: boolean, cfg: ClusterConfig): BookLevel[] {
  const byPrice = new Map<number, { sizeLots: number; orders: number }>();
  const nodes: any[] = book?.roots && book?.nodes?.nodes ? book.nodes.nodes : [];
  for (const n of nodes) {
    // LeafNode tag === 2 in OpenBook V2
    if (n.tag !== 2) continue;
    const data: Uint8Array = Uint8Array.from(n.data);
    const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
    // LeafNode layout (after 1-byte tag):
    // ownerSlot: u8 (0), timeInForce: u16 (1..3), padding: [u8;4] (3..7),
    // key: u128 (7..23) -> upper 64 bits (bytes 15..23 LE) = priceData,
    // owner: Pubkey (23..55), quantity: i64 (55..63)
    const rawPriceU64 = dv.getBigUint64(15, true);
    const priceLots = Number(isBid ? (~rawPriceU64 & 0xffffffffffffffffn) : rawPriceU64);
    const qty = Number(dv.getBigInt64(55, true));
    if (qty <= 0 || priceLots <= 0 || priceLots > 1e12) continue;
    const prev = byPrice.get(priceLots) || { sizeLots: 0, orders: 0 };
    prev.sizeLots += qty;
    prev.orders += 1;
    byPrice.set(priceLots, prev);
  }
  const levels: BookLevel[] = [];
  for (const [priceLots, agg] of byPrice.entries()) {
    levels.push({
      priceLots,
      price: priceLotToUi(priceLots, cfg),
      sizeLots: agg.sizeLots,
      size: baseLotsToUi(agg.sizeLots, cfg),
      orders: agg.orders,
    });
  }
  levels.sort((a, b) => (isBid ? b.priceLots - a.priceLots : a.priceLots - b.priceLots));
  return levels.slice(0, 12);
}

export async function fetchBookSnapshot(conn: Connection, cfg: ClusterConfig): Promise<BookSnapshot> {
  const prog = getProgram(conn, cfg);
  const [bidsAcc, asksAcc, heapAcc] = await Promise.all([
    prog.account.bookSide.fetch(new PublicKey(cfg.bids)),
    prog.account.bookSide.fetch(new PublicKey(cfg.asks)),
    prog.account.eventHeap.fetch(new PublicKey(cfg.eventHeap)),
  ]);
  const bids = parseBookSide(bidsAcc, true, cfg);
  const asks = parseBookSide(asksAcc, false, cfg);
  const eventCount = Number((heapAcc as any).header?.count ?? 0);
  const eventAccounts = new Set<string>();
  const nodes: any[] = (heapAcc as any).nodes || [];
  let idx = Number((heapAcc as any).header?.usedHead ?? 65535);
  let guard = 0;
  while (idx !== 65535 && idx < nodes.length && guard < 16) {
    guard++;
    const ev = nodes[idx].event;
    if (ev && ev.eventType === 0) {
      // FillEvent: maker pubkey starts at offset 24 (after takerSide:1, makerOut:1, makerSlot:1, pad:5, timestamp:8, seqNum:8)
      const bytes = Uint8Array.from(ev.padding);
      if (bytes.length >= 56) {
        const maker = new PublicKey(bytes.slice(24, 56));
        if (!maker.equals(PublicKey.default)) eventAccounts.add(maker.toBase58());
      }
    }
    idx = Number(nodes[idx].next ?? 65535);
  }
  return {
    bids, asks, eventCount,
    eventAccounts: Array.from(eventAccounts),
    baseLotsPerUnit: Math.round(10 ** cfg.baseDecimals / cfg.baseLotSize),
    pricePerLot: priceLotToUi(1, cfg),
  };
}

export function findIndexer(owner: PublicKey, programId: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from("OpenOrdersIndexer"), owner.toBuffer()], programId)[0];
}
export function findOO(owner: PublicKey, index: number, programId: PublicKey): PublicKey {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(index, 0);
  return PublicKey.findProgramAddressSync([Buffer.from("OpenOrders"), owner.toBuffer(), buf], programId)[0];
}

export async function fetchUserState(conn: Connection, cfg: ClusterConfig, owner: PublicKey): Promise<UserState> {
  const programId = new PublicKey(cfg.programId);
  const prog = getProgram(conn, cfg);
  const quoteAta = getAssociatedTokenAddressSync(new PublicKey(cfg.quoteMint), owner);
  const [solLamports, quoteInfo] = await Promise.all([
    conn.getBalance(owner),
    conn.getTokenAccountBalance(quoteAta).catch(() => null),
  ]);
  const indexerPk = findIndexer(owner, programId);
  let ooPubkey: PublicKey | null = null;
  let ooAcc: any = null;
  try {
    const idxAcc: any = await prog.account.openOrdersIndexer.fetch(indexerPk);
    for (const addr of idxAcc.addresses || []) {
      const acc: any = await prog.account.openOrdersAccount.fetch(addr).catch(() => null);
      if (acc && acc.market.toBase58() === cfg.market) {
        ooPubkey = addr;
        ooAcc = acc;
        break;
      }
    }
  } catch { /* no indexer yet */ }

  const orders: UserOpenOrder[] = [];
  if (ooAcc?.openOrders) {
    for (const o of ooAcc.openOrders) {
      if (o.isFree !== 0) continue;
      const idBig = BigInt(o.id.toString());
      const side: "bid" | "ask" = o.sideAndTree === 0 || o.sideAndTree === 2 ? "bid" : "ask";
      const rawPrice = idBig >> 64n;
      const priceLots = Number(side === "bid" ? (~rawPrice & 0xffffffffffffffffn) : rawPrice);
      orders.push({
        orderId: o.id.toString(),
        clientOrderId: o.clientId.toString(),
        side,
        priceLots,
        price: priceLotToUi(priceLots, cfg),
        size: 0,
      });
    }
  }

  return {
    solBalance: solLamports / 1e9,
    quoteBalance: quoteInfo ? Number(quoteInfo.value.uiAmount || 0) : 0,
    ooPubkey: ooPubkey ? ooPubkey.toBase58() : null,
    baseFree: ooAcc ? baseLotsToUi(Number(ooAcc.position.baseFreeNative.toString()) / cfg.baseLotSize, cfg) : 0,
    baseLocked: ooAcc ? Number(ooAcc.position.bidsBaseLots.toString()) * cfg.baseLotSize / 1e9 : 0,
    quoteFree: ooAcc ? Number(ooAcc.position.quoteFreeNative.toString()) / 10 ** cfg.quoteDecimals : 0,
    quoteLocked: ooAcc ? Number(ooAcc.position.bidsQuoteLots.toString()) * cfg.quoteLotSize / 10 ** cfg.quoteDecimals : 0,
    orders,
  };
}

export async function signAndSend(conn: Connection, wallet: any, ixs: any[], cu = 400_000): Promise<string> {
  const tx = new Transaction();
  tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: cu }));
  for (const ix of ixs) tx.add(ix);
  const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.feePayer = wallet.publicKey;
  const signed = await wallet.signTransaction(tx);
  const sig = await conn.sendRawTransaction(signed.serialize(), { skipPreflight: false });
  await conn.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
  return sig;
}

export async function buildCreateOOIxs(conn: Connection, cfg: ClusterConfig, owner: PublicKey) {
  const programId = new PublicKey(cfg.programId);
  const prog = getProgram(conn, cfg);
  const indexerPk = findIndexer(owner, programId);
  const ixs: any[] = [];
  let nextIdx = 1;
  try {
    const idxAcc: any = await prog.account.openOrdersIndexer.fetch(indexerPk);
    nextIdx = Number(idxAcc.createdCounter) + 1;
  } catch {
    ixs.push(await prog.methods.createOpenOrdersIndexer().accounts({
      payer: owner, owner, openOrdersIndexer: indexerPk, systemProgram: SystemProgram.programId,
    }).instruction());
  }
  const ooPk = findOO(owner, nextIdx, programId);
  ixs.push(await prog.methods.createOpenOrdersAccount("solcollege").accounts({
    payer: owner, owner, delegateAccount: null,
    openOrdersIndexer: indexerPk, openOrdersAccount: ooPk,
    market: new PublicKey(cfg.market), systemProgram: SystemProgram.programId,
  }).instruction());
  return { ixs, ooPk };
}

export async function buildTakeOrderIxs(
  conn: Connection, cfg: ClusterConfig, owner: PublicKey,
  side: "buy" | "sell", amountUi: number, limitPriceUi: number
) {
  const prog = getProgram(conn, cfg);
  const baseAta = getAssociatedTokenAddressSync(new PublicKey(cfg.baseMint), owner);
  const quoteAta = getAssociatedTokenAddressSync(new PublicKey(cfg.quoteMint), owner);
  const ixs: any[] = [
    createAssociatedTokenAccountIdempotentInstruction(owner, baseAta, owner, new PublicKey(cfg.baseMint)),
    createAssociatedTokenAccountIdempotentInstruction(owner, quoteAta, owner, new PublicKey(cfg.quoteMint)),
  ];
  const priceLots = uiPriceToLots(limitPriceUi, cfg);
  let maxBaseLots: number;
  let maxQuoteLots: number;
  if (side === "sell") {
    maxBaseLots = uiBaseToLots(amountUi, cfg);
    maxQuoteLots = Math.ceil(maxBaseLots * priceLots * 1.2);
    const lamports = Math.ceil(maxBaseLots * cfg.baseLotSize);
    ixs.push(
      SystemProgram.transfer({ fromPubkey: owner, toPubkey: baseAta, lamports }),
      createSyncNativeInstruction(baseAta),
    );
  } else {
    const estBase = amountUi / limitPriceUi;
    maxBaseLots = Math.max(1, uiBaseToLots(estBase * 1.05, cfg));
    maxQuoteLots = Math.floor((amountUi * 10 ** cfg.quoteDecimals) / cfg.quoteLotSize);
  }
  ixs.push(await prog.methods.placeTakeOrder({
    side: side === "buy" ? { bid: {} } : { ask: {} },
    priceLots: new BN(priceLots),
    maxBaseLots: new BN(maxBaseLots),
    maxQuoteLotsIncludingFees: new BN(maxQuoteLots),
    orderType: { immediateOrCancel: {} },
    limit: 10,
  }).accounts({
    signer: owner, penaltyPayer: owner,
    market: new PublicKey(cfg.market), marketAuthority: new PublicKey(cfg.marketAuthority),
    bids: new PublicKey(cfg.bids), asks: new PublicKey(cfg.asks),
    marketBaseVault: new PublicKey(cfg.baseVault), marketQuoteVault: new PublicKey(cfg.quoteVault),
    eventHeap: new PublicKey(cfg.eventHeap),
    userBaseAccount: baseAta, userQuoteAccount: quoteAta,
    oracleA: null, oracleB: null, tokenProgram: TOKEN_PROGRAM_ID,
    systemProgram: SystemProgram.programId, openOrdersAdmin: null,
  }).instruction());
  ixs.push(createCloseAccountInstruction(baseAta, owner, owner));
  return ixs;
}

export async function buildLimitOrderIxs(
  conn: Connection, cfg: ClusterConfig, owner: PublicKey, ooPk: PublicKey,
  side: "bid" | "ask", priceUi: number, sizeUi: number, postOnly: boolean
) {
  const prog = getProgram(conn, cfg);
  const baseAta = getAssociatedTokenAddressSync(new PublicKey(cfg.baseMint), owner);
  const quoteAta = getAssociatedTokenAddressSync(new PublicKey(cfg.quoteMint), owner);
  const priceLots = uiPriceToLots(priceUi, cfg);
  const maxBaseLots = uiBaseToLots(sizeUi, cfg);
  const maxQuoteLots = Math.ceil(priceLots * maxBaseLots * 1.01) + 100;
  const ixs: any[] = [];
  if (side === "ask") {
    ixs.push(
      createAssociatedTokenAccountIdempotentInstruction(owner, baseAta, owner, new PublicKey(cfg.baseMint)),
      SystemProgram.transfer({ fromPubkey: owner, toPubkey: baseAta, lamports: maxBaseLots * cfg.baseLotSize }),
      createSyncNativeInstruction(baseAta),
    );
  } else {
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(owner, quoteAta, owner, new PublicKey(cfg.quoteMint)));
  }
  ixs.push(await prog.methods.placeOrder({
    side: side === "bid" ? { bid: {} } : { ask: {} },
    priceLots: new BN(priceLots),
    maxBaseLots: new BN(maxBaseLots),
    maxQuoteLotsIncludingFees: new BN(maxQuoteLots),
    clientOrderId: new BN(Date.now() % 1_000_000_000),
    orderType: postOnly ? { postOnly: {} } : { limit: {} },
    expiryTimestamp: new BN(0),
    selfTradeBehavior: { decrementTake: {} },
    limit: 10,
  }).accounts({
    signer: owner, openOrdersAccount: ooPk, openOrdersAdmin: null,
    userTokenAccount: side === "bid" ? quoteAta : baseAta,
    market: new PublicKey(cfg.market), bids: new PublicKey(cfg.bids), asks: new PublicKey(cfg.asks),
    eventHeap: new PublicKey(cfg.eventHeap),
    marketVault: new PublicKey(side === "bid" ? cfg.quoteVault : cfg.baseVault),
    oracleA: null, oracleB: null, tokenProgram: TOKEN_PROGRAM_ID,
  }).instruction());
  if (side === "ask") {
    ixs.push(createCloseAccountInstruction(baseAta, owner, owner));
  }
  return ixs;
}

export async function buildConsumeEventsIxs(conn: Connection, cfg: ClusterConfig, accounts: string[]) {
  const prog = getProgram(conn, cfg);
  return [await prog.methods.consumeEvents(new BN(10)).accounts({
    consumeEventsAdmin: null,
    market: new PublicKey(cfg.market),
    eventHeap: new PublicKey(cfg.eventHeap),
  }).remainingAccounts(
    accounts.slice(0, 10).map(a => ({ pubkey: new PublicKey(a), isSigner: false, isWritable: true }))
  ).instruction()];
}

export async function buildCancelOrderIxs(conn: Connection, cfg: ClusterConfig, owner: PublicKey, ooPk: PublicKey, orderId: string) {
  const prog = getProgram(conn, cfg);
  return [await prog.methods.cancelOrder(new BN(orderId)).accounts({
    signer: owner, openOrdersAccount: ooPk, market: new PublicKey(cfg.market),
    bids: new PublicKey(cfg.bids), asks: new PublicKey(cfg.asks),
  }).instruction()];
}

export async function buildCancelAllIxs(conn: Connection, cfg: ClusterConfig, owner: PublicKey, ooPk: PublicKey) {
  const prog = getProgram(conn, cfg);
  return [await prog.methods.cancelAllOrders(null, 24).accounts({
    signer: owner, openOrdersAccount: ooPk, market: new PublicKey(cfg.market),
    bids: new PublicKey(cfg.bids), asks: new PublicKey(cfg.asks),
  }).instruction()];
}

export async function buildSettleIxs(conn: Connection, cfg: ClusterConfig, owner: PublicKey, ooPk: PublicKey) {
  const prog = getProgram(conn, cfg);
  const baseAta = getAssociatedTokenAddressSync(new PublicKey(cfg.baseMint), owner);
  const quoteAta = getAssociatedTokenAddressSync(new PublicKey(cfg.quoteMint), owner);
  return [
    createAssociatedTokenAccountIdempotentInstruction(owner, baseAta, owner, new PublicKey(cfg.baseMint)),
    createAssociatedTokenAccountIdempotentInstruction(owner, quoteAta, owner, new PublicKey(cfg.quoteMint)),
    await prog.methods.settleFunds().accounts({
      owner, penaltyPayer: owner, openOrdersAccount: ooPk,
      market: new PublicKey(cfg.market), marketAuthority: new PublicKey(cfg.marketAuthority),
      marketBaseVault: new PublicKey(cfg.baseVault), marketQuoteVault: new PublicKey(cfg.quoteVault),
      userBaseAccount: baseAta, userQuoteAccount: quoteAta, referrerAccount: null,
      tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
    }).instruction(),
    createCloseAccountInstruction(baseAta, owner, owner),
  ];
}
