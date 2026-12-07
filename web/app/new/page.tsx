import NewBet from "@/components/NewBet";

export const metadata = { title: "Start a bet" };

export default async function NewPage({ searchParams }: { searchParams: Promise<{ tw?: string }> }) {
  const { tw } = await searchParams;
  return (
    <main className="page">
      <span className="kicker">Start a bet</span>
      <h1 className="h1">Any <em>takers?</em></h1>
      <p className="lede" style={{ marginBottom: 32 }}>Paste the post where someone made the claim. Takers names the source that settles it, prices the odds, and two wallets stake both sides into an escrow that opens as a market on Solana.</p>
      <NewBet tw={tw && /^\d{5,25}$/.test(tw) ? tw : undefined} />
    </main>
  );
}
