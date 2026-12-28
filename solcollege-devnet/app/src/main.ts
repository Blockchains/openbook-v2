import { Buffer } from "buffer";
(globalThis as any).Buffer = Buffer;
import "./styles.css";
import { Connection, PublicKey } from "@solana/web3.js";
import {
  CLUSTERS, ClusterKey, BookSnapshot, UserState,
  fetchBookSnapshot, fetchUserState, signAndSend,
  buildCreateOOIxs, buildTakeOrderIxs, buildLimitOrderIxs,
  buildConsumeEventsIxs, buildCancelOrderIxs, buildCancelAllIxs, buildSettleIxs
} from "./openbook";

let cluster: ClusterKey = "devnet";
let wallet: any = null;
let book: BookSnapshot | null = null;
let user: UserState | null = null;
let swapSide: "sell" | "buy" = "sell";
let limitSide: "bid" | "ask" = "bid";
let postOnly = true;
let statusMsg = "";
let statusKind: "" | "ok" | "err" = "";
let busy = false;

const conn = () => new Connection(CLUSTERS[cluster].rpc, "confirmed");
const cfg = () => CLUSTERS[cluster];
const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}${cfg().explorerSuffix}`;
const shortPk = (s: string) => s.slice(0, 5) + "…" + s.slice(-4);

function setStatus(msg: string, kind: "" | "ok" | "err" = "") {
  statusMsg = msg;
  statusKind = kind;
  render();
}

async function refresh() {
  try {
    if (cluster === "devnet") {
      book = await fetchBookSnapshot(conn(), cfg());
    } else {
      book = null;
    }
    if (wallet?.publicKey && cluster === "devnet") {
      user = await fetchUserState(conn(), cfg(), wallet.publicKey);
    } else {
      user = null;
    }
  } catch (e: any) {
    setStatus("RPC refresh error: " + (e?.message || e), "err");
  }
  render();
}

async function connectWallet() {
  const provider = (window as any).phantom?.solana || (window as any).solflare || (window as any).solana;
  if (!provider) {
    setStatus("No Solana wallet detected. Install Phantom, Solflare or Backpack and switch it to Solana Devnet.", "err");
    return;
  }
  try {
    const res = await provider.connect();
    wallet = provider;
    if (!wallet.publicKey && res?.publicKey) wallet.publicKey = new PublicKey(res.publicKey);
    setStatus("Connected " + shortPk(wallet.publicKey.toBase58()), "ok");
    await refresh();
  } catch (e: any) {
    setStatus("Wallet connect cancelled: " + (e?.message || e), "err");
  }
}

async function runTx(label: string, fn: () => Promise<string>) {
  if (busy) return;
  busy = true;
  setStatus(label + " — waiting for wallet signature…");
  try {
    const sig = await fn();
    setStatus(`${label} confirmed: <a href="${explorerTx(sig)}" target="_blank" rel="noopener">${shortPk(sig)}</a>`, "ok");
    await refresh();
  } catch (e: any) {
    setStatus(`${label} failed: ${e?.message || e}`, "err");
  } finally {
    busy = false;
    render();
  }
}

function estimateSwap(amount: number): string {
  if (!book || !Number.isFinite(amount) || amount <= 0) return "";
  if (swapSide === "sell") {
    let rem = amount, out = 0, worst = 0;
    for (const b of book.bids) {
      const take = Math.min(rem, b.size);
      out += take * b.price;
      worst = b.price;
      rem -= take;
      if (rem <= 1e-9) break;
    }
    const net = out * (1 - cfg().takerFeeBps / 10000);
    return rem > 1e-6
      ? `Book depth insufficient for full ${amount} SOL`
      : `Est. ~${net.toFixed(2)} ${cfg().quoteSymbol} (worst ${worst.toFixed(2)}, 0.04% taker fee)`;
  } else {
    let remQuote = amount * (1 - cfg().takerFeeBps / 10000), outBase = 0, worst = 0;
    for (const a of book.asks) {
      const maxQuote = a.size * a.price;
      const use = Math.min(remQuote, maxQuote);
      outBase += use / a.price;
      worst = a.price;
      remQuote -= use;
      if (remQuote <= 1e-6) break;
    }
    return `Est. ~${outBase.toFixed(4)} ${cfg().baseSymbol} (worst ${worst.toFixed(2)}, 0.04% taker fee)`;
  }
}

function render() {
  const root = document.getElementById("app")!;
  const c = cfg();
  const bestBid = book?.bids[0]?.price;
  const bestAsk = book?.asks[0]?.price;
  const spread = bestBid && bestAsk ? (bestAsk - bestBid).toFixed(2) : "—";

  const swapVal = (document.getElementById("swap-amt") as HTMLInputElement | null)?.value ?? "";
  const limPriceVal = (document.getElementById("lim-price") as HTMLInputElement | null)?.value ?? "";
  const limSizeVal = (document.getElementById("lim-size") as HTMLInputElement | null)?.value ?? "";

  root.innerHTML = `
  <div class="wrap">
    <div class="topbar">
      <div class="brand">
        <span>OpenBook V2</span>
        <span class="pill ${cluster}">${c.label}</span>
        <a class="pill" href="/explore/openbook-v2/">← Lesson 24</a>
      </div>
      <div class="controls">
        <select id="cluster-sel" aria-label="Network">
          <option value="devnet" ${cluster === "devnet" ? "selected" : ""}>Devnet (SOL/scUSDC)</option>
          <option value="mainnet" ${cluster === "mainnet" ? "selected" : ""}>Mainnet-Beta (Read-Only)</option>
        </select>
        <button id="btn-refresh" class="btn-sm">Refresh</button>
        <button id="btn-wallet" class="btn-primary btn-sm">${wallet?.publicKey ? shortPk(wallet.publicKey.toBase58()) : "Connect Wallet"}</button>
      </div>
    </div>

    ${cluster === "mainnet" ? `<div class="warn">Mainnet-Beta mode uses the canonical OpenBook V2 program (<code>${c.programId}</code>) and real SOL/USDC. Transactions are disabled in this training view; switch back to <b>Devnet</b> to place real test orders.</div>` : ""}

    <div class="stats">
      <div class="stat"><div class="k">Best Bid</div><div class="v" style="color:var(--green)">${bestBid ? bestBid.toFixed(2) : "—"}</div></div>
      <div class="stat"><div class="k">Best Ask</div><div class="v" style="color:var(--red)">${bestAsk ? bestAsk.toFixed(2) : "—"}</div></div>
      <div class="stat"><div class="k">Spread</div><div class="v">${spread}</div></div>
      <div class="stat"><div class="k">EventHeap Queue</div><div class="v">${book ? book.eventCount : "—"}</div></div>
    </div>

    <div class="grid">
      <div class="card">
        <h2>
          <span>${c.baseSymbol} / ${c.quoteSymbol} Order Book</span>
          <span class="meta">Maker -2 bps · Taker 4 bps</span>
        </h2>
        <div class="book-head"><span>Price (${c.quoteSymbol})</span><span>Size (${c.baseSymbol})</span><span>Orders</span></div>
        ${book ? book.asks.slice(0, 6).reverse().map(a => `
          <div class="book-row ask"><span class="p">${a.price.toFixed(2)}</span><span>${a.size.toFixed(3)}</span><span>${a.orders}</span></div>
        `).join("") : '<div class="meta">Loading order book…</div>'}
        <div class="book-spread">Spread: ${spread} ${c.quoteSymbol} · Tick 0.01 · Lot 0.001 ${c.baseSymbol}</div>
        ${book ? book.bids.slice(0, 6).map(b => `
          <div class="book-row bid"><span class="p">${b.price.toFixed(2)}</span><span>${b.size.toFixed(3)}</span><span>${b.orders}</span></div>
        `).join("") : ""}
        <div class="row" style="margin-top:10px;justify-content:space-between">
          <span class="meta">Pending FillEvents: <b>${book?.eventCount ?? 0}</b></span>
          <button id="btn-crank" class="btn-sm" ${!wallet?.publicKey || cluster !== "devnet" || !book?.eventCount || busy ? "disabled" : ""}>Crank EventHeap (consume_events)</button>
        </div>
        <div class="meta" style="margin-top:8px">
          Program: <code>${shortPk(c.programId)}</code> · Market: <code>${shortPk(c.market)}</code>
        </div>
      </div>

      <div style="display:flex;flex-direction:column;gap:12px;min-width:0">
        <div class="card">
          <h2><span>Instant Taker Swap (IOC)</span><span class="meta">place_take_order</span></h2>
          <div class="tabs">
            <button id="tab-sell" class="${swapSide === "sell" ? "active" : ""}">Sell ${c.baseSymbol}</button>
            <button id="tab-buy" class="${swapSide === "buy" ? "active" : ""}">Buy ${c.baseSymbol}</button>
          </div>
          <div class="field">
            <label for="swap-amt">Amount (${swapSide === "sell" ? c.baseSymbol : c.quoteSymbol})</label>
            <input id="swap-amt" type="number" step="any" min="0" value="${swapVal}" placeholder="${swapSide === "sell" ? "e.g. 0.25 SOL" : "e.g. 25 scUSDC"}" />
          </div>
          <div id="swap-quote" class="meta" style="margin-bottom:10px">${estimateSwap(Number(swapVal))}</div>
          <button id="btn-swap" class="${swapSide === "sell" ? "btn-red" : "btn-green"}" style="width:100%" ${!wallet?.publicKey || cluster !== "devnet" || busy ? "disabled" : ""}>
            ${swapSide === "sell" ? "Sell " + c.baseSymbol + " (IOC)" : "Buy " + c.baseSymbol + " (IOC)"}
          </button>
        </div>

        <div class="card">
          <h2><span>OpenOrders &amp; Limit Order</span><span class="meta">place_order</span></h2>
          ${wallet?.publicKey && user ? `
            <div class="meta" style="margin-bottom:8px">
              Wallet: <b>${user.solBalance.toFixed(3)} SOL</b> · <b>${user.quoteBalance.toFixed(2)} ${c.quoteSymbol}</b>
            </div>
            ${!user.ooPubkey ? `
              <p class="meta">OpenBook V2 requires a one-time permissionless <code>OpenOrdersIndexer</code> + <code>OpenOrdersAccount</code> before resting limit orders.</p>
              <button id="btn-create-oo" class="btn-primary" style="width:100%" ${busy ? "disabled" : ""}>Create OpenOrders Account</button>
            ` : `
              <div class="meta" style="margin-bottom:8px">
                OO: <code>${shortPk(user.ooPubkey)}</code> · Free: <b>${user.baseFree.toFixed(3)} SOL</b>, <b>${user.quoteFree.toFixed(2)} ${c.quoteSymbol}</b>
              </div>
              <div class="tabs">
                <button id="tab-bid" class="${limitSide === "bid" ? "active" : ""}">Bid (Buy)</button>
                <button id="tab-ask" class="${limitSide === "ask" ? "active" : ""}">Ask (Sell)</button>
              </div>
              <div class="row">
                <div class="field" style="flex:1;min-width:110px">
                  <label for="lim-price">Price (${c.quoteSymbol})</label>
                  <input id="lim-price" type="number" step="0.01" min="0" value="${limPriceVal}" placeholder="${limitSide === "bid" ? "e.g. 146.50" : "e.g. 151.50"}" />
                </div>
                <div class="field" style="flex:1;min-width:110px">
                  <label for="lim-size">Size (${c.baseSymbol})</label>
                  <input id="lim-size" type="number" step="0.001" min="0" value="${limSizeVal}" placeholder="e.g. 0.10" />
                </div>
              </div>
              <label class="row meta" style="margin-bottom:10px;cursor:pointer">
                <input id="chk-post" type="checkbox" ${postOnly ? "checked" : ""} /> Post-Only (reject if crossing the spread)
              </label>
              <div class="row">
                <button id="btn-limit" class="${limitSide === "bid" ? "btn-green" : "btn-red"}" style="flex:1" ${busy ? "disabled" : ""}>Place Limit Order</button>
                <button id="btn-settle" class="btn-sm" ${busy ? "disabled" : ""}>Settle Funds</button>
              </div>
              ${user.orders.length ? `
                <div class="oo-list">
                  <div class="row" style="justify-content:space-between">
                    <span class="meta"><b>Your Open Orders (${user.orders.length})</b></span>
                    <button id="btn-cancel-all" class="btn-sm" ${busy ? "disabled" : ""}>Cancel All</button>
                  </div>
                  ${user.orders.map(o => `
                    <div class="oo-item">
                      <span><b style="color:${o.side === "bid" ? "var(--green)" : "var(--red)"}">${o.side.toUpperCase()}</b> @ ${o.price.toFixed(2)}</span>
                      <button class="btn-sm btn-cancel-one" data-oid="${o.orderId}" ${busy ? "disabled" : ""}>Cancel</button>
                    </div>
                  `).join("")}
                </div>
              ` : '<div class="meta" style="margin-top:8px">No resting orders in your OpenOrdersAccount.</div>'}
            `}
          ` : '<div class="meta">Connect a Devnet wallet to create an OpenOrdersAccount, rest bids/asks, crank EventHeap, and settle funds.</div>'}
        </div>
      </div>
    </div>

    ${statusMsg ? `<div class="status ${statusKind}">${statusMsg}</div>` : ""}

    <div class="footer">
      <span><a href="/explore/openbook-v2/">Read Lesson 24: OpenBook V2</a> · <a href="https://github.com/Blockchains/openbook-v2/tree/sol-college-devnet" target="_blank" rel="noopener">Fork Source</a></span>
      <span><a href="/">Sol.College</a></span>
    </div>
  </div>`;

  document.getElementById("cluster-sel")?.addEventListener("change", (e) => {
    cluster = (e.target as HTMLSelectElement).value as ClusterKey;
    refresh();
  });
  document.getElementById("btn-refresh")?.addEventListener("click", () => refresh());
  document.getElementById("btn-wallet")?.addEventListener("click", () => connectWallet());
  document.getElementById("tab-sell")?.addEventListener("click", () => { swapSide = "sell"; render(); });
  document.getElementById("tab-buy")?.addEventListener("click", () => { swapSide = "buy"; render(); });
  document.getElementById("tab-bid")?.addEventListener("click", () => { limitSide = "bid"; render(); });
  document.getElementById("tab-ask")?.addEventListener("click", () => { limitSide = "ask"; render(); });
  document.getElementById("chk-post")?.addEventListener("change", (e) => { postOnly = (e.target as HTMLInputElement).checked; });
  document.getElementById("swap-amt")?.addEventListener("input", (e) => {
    const q = document.getElementById("swap-quote");
    if (q) q.textContent = estimateSwap(Number((e.target as HTMLInputElement).value));
  });

  document.getElementById("btn-swap")?.addEventListener("click", async () => {
    const amt = Number((document.getElementById("swap-amt") as HTMLInputElement).value);
    if (!Number.isFinite(amt) || amt <= 0) { setStatus("Enter a positive amount to swap.", "err"); return; }
    const limitPx = swapSide === "sell" ? (bestBid ? bestBid * 0.98 : 140) : (bestAsk ? bestAsk * 1.02 : 160);
    await runTx("PlaceTakeOrder (" + swapSide + ")", async () => {
      const ixs = await buildTakeOrderIxs(conn(), cfg(), wallet.publicKey, swapSide, amt, limitPx);
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.getElementById("btn-create-oo")?.addEventListener("click", async () => {
    await runTx("Create OpenOrdersAccount", async () => {
      const { ixs } = await buildCreateOOIxs(conn(), cfg(), wallet.publicKey);
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.getElementById("btn-limit")?.addEventListener("click", async () => {
    const px = Number((document.getElementById("lim-price") as HTMLInputElement).value);
    const sz = Number((document.getElementById("lim-size") as HTMLInputElement).value);
    if (!Number.isFinite(px) || px <= 0 || !Number.isFinite(sz) || sz <= 0) {
      setStatus("Enter a positive price and size.", "err"); return;
    }
    if (postOnly && limitSide === "bid" && bestAsk && px >= bestAsk) {
      setStatus("PostOnly bid crosses best ask (" + bestAsk.toFixed(2) + ") — rejected before signing.", "err"); return;
    }
    if (postOnly && limitSide === "ask" && bestBid && px <= bestBid) {
      setStatus("PostOnly ask crosses best bid (" + bestBid.toFixed(2) + ") — rejected before signing.", "err"); return;
    }
    await runTx("PlaceOrder (" + limitSide + ")", async () => {
      const ixs = await buildLimitOrderIxs(conn(), cfg(), wallet.publicKey, new PublicKey(user!.ooPubkey!), limitSide, px, sz, postOnly);
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.getElementById("btn-crank")?.addEventListener("click", async () => {
    await runTx("ConsumeEvents crank", async () => {
      const accts = book?.eventAccounts?.length ? book.eventAccounts : (user?.ooPubkey ? [user.ooPubkey] : []);
      const ixs = await buildConsumeEventsIxs(conn(), cfg(), accts);
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.getElementById("btn-settle")?.addEventListener("click", async () => {
    await runTx("SettleFunds", async () => {
      const ixs = await buildSettleIxs(conn(), cfg(), wallet.publicKey, new PublicKey(user!.ooPubkey!));
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.getElementById("btn-cancel-all")?.addEventListener("click", async () => {
    await runTx("CancelAllOrders", async () => {
      const ixs = await buildCancelAllIxs(conn(), cfg(), wallet.publicKey, new PublicKey(user!.ooPubkey!));
      return signAndSend(conn(), wallet, ixs);
    });
  });

  document.querySelectorAll(".btn-cancel-one").forEach(btn => {
    btn.addEventListener("click", async () => {
      const oid = (btn as HTMLElement).dataset.oid!;
      await runTx("CancelOrder", async () => {
        const ixs = await buildCancelOrderIxs(conn(), cfg(), wallet.publicKey, new PublicKey(user!.ooPubkey!), oid);
        return signAndSend(conn(), wallet, ixs);
      });
    });
  });
}

render();
refresh();
