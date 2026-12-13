import type { Metadata, Viewport } from "next";
import { Archivo, Newsreader, IBM_Plex_Mono } from "next/font/google";
import "@/lib/uuidfix";
import Providers from "@/components/WalletProvider";
import Masthead from "@/components/Masthead";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader", display: "swap" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL) } : {}),
  title: { default: "Takers: two-party escrow, settled on chain", template: "%s · Takers" },
  description: "Two people stake on one claim. Takers escrows both sides on Solana, opens the pot as a market anyone can trade, and writes the settlement source and reading into the resolve transaction.",
};
export const viewport: Viewport = { themeColor: "#f2eee5", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${archivo.variable} ${newsreader.variable} ${plex.variable}`}>
      <body>
        <Providers>
          <Masthead />
          {children}
          <footer className="foot">
            <div className="foot-in">
              <span>Solana devnet · mUSDC</span>
              <a className="link" href="https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet" target="_blank" rel="noreferrer">pm-AMM program GV1F…N16y</a>
              <a className="link" href="/proof">Read from Solana, no database, every read timestamped</a>
            </div>
          </footer>
        </Providers>
      </body>
    </html>
  );
}
