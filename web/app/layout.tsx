import type { Metadata, Viewport } from "next";
import { Archivo, Newsreader, IBM_Plex_Mono } from "next/font/google";
import Providers from "@/components/WalletProvider";
import Masthead from "@/components/Masthead";
import "./globals.css";

const archivo = Archivo({ subsets: ["latin"], axes: ["wdth"], variable: "--font-archivo", display: "swap" });
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader", display: "swap" });
const plex = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono", display: "swap" });

export const metadata: Metadata = {
  ...(process.env.NEXT_PUBLIC_SITE_URL ? { metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL) } : {}),
  title: { default: "Takers: reply bet? and it is on", template: "%s · Takers" },
  description: "Someone replies bet? under an argument on X. Takers turns it into a funded, odds-set bet on Solana that anyone can take a side on until it settles.",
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
