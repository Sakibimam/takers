// Reads the Pyth push-oracle PriceUpdateV2 account for BTC, ETH, SOL straight from Solana mainnet RPC.
const RPC = process.env.SOLANA_RPC || "https://api.mainnet-beta.solana.com";
const FEEDS = {
  SOL: "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE",
  BTC: "4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo",
  ETH: "42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC",
};
const OWNER = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

function decode(buf) {
  let o = 8 + 32;
  const full = buf[o] === 1;
  o += full ? 1 : 2;
  o += 32;
  const price = buf.readBigInt64LE(o); o += 8;
  const conf = buf.readBigUInt64LE(o); o += 8;
  const expo = buf.readInt32LE(o); o += 4;
  const publish = Number(buf.readBigInt64LE(o));
  return { price: Number(price) * 10 ** expo, conf: Number(conf) * 10 ** expo, publish: new Date(publish * 1000).toISOString(), full };
}

async function read(sym) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params: [FEEDS[sym], { encoding: "base64", commitment: "confirmed" }] }) });
  const j = (await r.json()).result;
  if (!j.value) throw new Error(sym + ": account missing");
  if (j.value.owner !== OWNER) throw new Error(sym + ": unexpected owner " + j.value.owner);
  return { sym, slot: j.context.slot, ...decode(Buffer.from(j.value.data[0], "base64")) };
}

(async () => {
  for (const s of Object.keys(FEEDS)) {
    const x = await read(s);
    if (!(x.price > 0) || Date.now() - Date.parse(x.publish) > 3600e3) throw new Error(s + ": implausible or stale " + JSON.stringify(x));
    console.log(JSON.stringify(x));
  }
})().catch((e) => { console.error(e.message); process.exit(1); });
