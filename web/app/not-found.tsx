import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page">
      <div className="empty">
        <span className="big">No bet at this address</span>
        <p>Takers reads bets straight from the pm-AMM program. This address holds no Takers bet vault or market on devnet.</p>
        <Link className="btn sm" href="/">Back to the board</Link>
      </div>
    </main>
  );
}
