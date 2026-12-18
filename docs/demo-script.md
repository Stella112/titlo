# Demo video script (about 4 minutes)

Use a phone with Chrome and JoyID. Use a **new** demo: motorbikes created before 11:52 UTC on 18 December carry the old 1/2 threshold. Amounts are 100 tNGN (testnet) a day for 7 days, with a 100 deposit.

**Before recording**
- Open https://titlo.xyz and check that it loads.
- Do one full practice run. Opening the payment channel takes 1 to 2 minutes; cut that wait from the video.
- Never show a full buyer link, lender key or share link on screen.

| # | Show | Say |
|---|---|---|
| 1 | Home page, **Try it: buy a demo bike** | "Buyers pay for bikes day by day, but the proof stays with the lender. Titlo gives it to the buyer." |
| 2 | Agreement page, **Continue with JoyID**, then **Sign the agreement** | "One fingerprint, no seed phrase. The agreement is now on CKB testnet." |
| 3 | **Get ready to pay** (one tap; cut the 2 to 3 minute wait) | "A Fiber node runs inside this page. The demo funds its channel." |
| 4 | Pay **Today**; the receipt appears, the bike unlocks | "The payment is the receipt. The bike here is simulated." |
| 5 | **Verify / share this receipt** | "This browser checks it against CKB, without asking Titlo." |
| 5b | **Safety test: try a swapped invoice** | "Same words, same amount, but it pays someone else. The phone compares it with the agreement on CKB and refuses before any money moves." |
| 6 | **Pay today, but hold it until the day is delivered**. Then home page, **See my demo as the lender**, **Requests**, **Give back** | "The bike was in the workshop, so the lender releases the held money. It was never taken." |
| 7 | **Ask the lender for a grace day**; approve it in the lender view under **Requests** | "The buyer asks, the lender decides, and the bike gets a signed day pass." |
| 8 | **Someone else pays**, 3 days, then the agent page | "A relative or an agent can pay. The cash is pretend; the Fiber testnet payment is real." |
| 9 | Pay until 5 days are paid, then open **Public status and code for the bike** | "Past three-fifths of the price, anyone who scans the bike sees Protected." |
| 10 | **Help, rights pack and sharing**: choose Pidgin, **Prepare my rights pack**, **Read aloud** | "Drafts of a letter, a statement request and a certificate. Not legal advice." |
| 11 | Pay the remaining days; **Title & deposit** shows **Released to you** | "The last payment releases the digital title record and the deposit. The lock on CKB enforces it. If the lender goes silent, the buyer can release them after a waiting time. The lender cannot take them back alone." |
| 12 | `/check`, paste the sample contract | "The AI reads the contract, our code does the sums, and it finds charges that don't add up." |
| 12b | On the payment page: **Pay to use**, buy 5 units, use 1, then **Safety test: use the same unit twice** | "One payment buys several units. Only this phone can release them, and the meter refuses to count one twice. The meter is simulated." |
| 13 | Solar demo: enter a code | "Same engine, different product. These are OpenPAYGO codes." |
| 14 | An AI assistant connected to `/mcp` verifies a receipt | "Assistants can check proofs, but no tool can move a buyer's money." |

**The four protocol proofs** (run `services/api/scripts/pitch-demos.ts` on the server and show the output):
1. An unpaid invoice cannot advance ownership.
2. An expired invoice is retried without reusing its hash.
3. A conditional payment is cancelled, and the payer's own node confirms the money is back.
4. A swapped invoice is refused before payment.

**Pay per result** (run `services/api/scripts/e2e-side.ts` on the server and show the output): an audit is paid and delivered; a damaged file is cancelled, and the payer's own node confirms the money is back.

**Say** "conditional payment cancellation and confirmed fund recovery", not "automatic refund".

**Claims to avoid:** court-order protection for solar kits or phones (the Hire-Purchase Act covers motor vehicles), automatic exemption from CBN licensing, guaranteed refunds, protection while the phone is offline, legal title, real naira, "first in the world", a real bike lock.

**If the phone step fails:** show the node-to-node run in `docs/build-log.md`, say that it uses native Fiber nodes, and continue from step 5.
