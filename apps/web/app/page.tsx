import { BikeArt, CodeArt, LedgerArt, SunArt } from "@/components/Art";
import { SignIn } from "@/components/SignIn";
import { TryDemo } from "@/components/TryDemo";

const FOR = [
  { art: <BikeArt />, tag: "For buyers", title: "Pay by the day, keep the proof", text: "Pay for a motorbike or a solar kit in small steps. Every payment leaves a receipt on your phone.", href: "#demo", go: "Try the demo" },
  { art: <LedgerArt />, tag: "For lenders", title: "Collect without arguments", text: "See what is collected, what is late and what needs an answer, with records both sides can check.", href: "/lender", go: "Open the dashboard" },
  { art: <CodeArt />, tag: "For developers", title: "Build on the same engine", text: "A REST API, webhooks and 16 assistant tools, with contract checks paid for over Fiber.", href: "/docs", go: "Read the docs" },
];
/** A public test agreement, already in the API guide: anyone can check this receipt against CKB testnet. */
const REAL = "/verify?a=0x0da49e4f56ffb34439f3bb664ec2a098c0a02147f389df08c6f6af31bae063d3&j=2&x=0x0c5984c67a3b7756e850c4dcb56cd4e527e36c88de91c3e017fa185ad1a27b1f";
const FAQ: [string, string][] = [
  ["Is this real money?", "No. Titlo runs on CKB testnet and Fiber testnet. The tNGN you pay with is a test token and cannot be redeemed. The bike and solar devices are simulated."],
  ["What happens when the bike is in the workshop?", "That day's payment can be held instead of paid. If the lender cancels it, the money returns to you and the app waits until it is confirmed back. Once a payment has settled, a refund is the lender's choice."],
  ["What does Protected mean?", "You have paid three-fifths of the price of a motorbike. Under Nigeria's Hire-Purchase Act the lender must then go to court to take it back, with some exceptions. On a solar kit the mark only shows progress, because the Act probably does not cover it."],
  ["What if the lender refuses my payment?", "You can record the refused attempt. It is evidence that you tried to pay, not a payment, and the app can draft a letter for you in four languages."],
  ["Can someone check my receipt without asking the lender?", "Yes. The verifier runs in their own browser and compares your receipt with the agreement recorded on CKB. They see your history only if you share it."],
  ["What if I lose my phone?", "JoyID brings back your sign-in, but not the payment node stored in the browser. Make a backup on the payment page and keep it somewhere safe."],
];
const Check = () => <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 10.5 3.2 3.2L15 7" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export default function Home() {
  return (
    <main className="home">
      <section className="hero">
        <p className="tag">Pay. Prove. Own.</p>
        <h1>Every instalment is proof you own it</h1>
        <p className="lead">Pay for a motorbike or a solar kit day by day. You keep a receipt for every payment, and <b>anyone can check it</b> without asking the lender.</p>
        <div className="actions"><div><TryDemo hero /></div><div><SignIn secondary /></div></div>
        <ol className="how"><li><b>1. Sign</b>Use your fingerprint.</li><li><b>2. Pay for a day</b>With free test money.</li><li><b>3. See it unlock</b>And keep the receipt.</li></ol>
        <p className="faint">About 5 minutes, no real money. In a hurry? <a href={REAL}>Check a real receipt now</a></p>
        <div className="stage" role="img" aria-label="Example: a motorbike with 5 of 7 days paid, shown as Protected">
          <div className="days">{[1, 2, 3, 4, 5, 6, 7].map((d) => <div key={d} className={d < 6 ? "day paid" : "day"}><span>Day {d}</span>{d < 6 ? <i><Check /></i> : <i />}<small>{d < 6 ? "Paid" : "To pay"}</small></div>)}</div>
          <div className="track">
            <BikeArt />
            <div><b>Motorbike</b><p>600 of 800 tNGN (testnet)</p><p className="faint">Example</p></div>
            <ol><li className="done"><i><Check /></i>Accepted</li><li className="done"><i><Check /></i>Protected</li><li><i />Yours</li></ol>
          </div>
        </div>
      </section>

      <section className="trio" aria-label="Who Titlo is for">
        {FOR.map((f) => <a className="panel" href={f.href} key={f.tag}>{f.art}<p className="tag">{f.tag}</p><h2>{f.title}</h2><p>{f.text}</p><span className="go">{f.go}</span></a>)}
      </section>

      <section className="split">
        <div className="say"><p className="tag">Pay</p><h2>A receipt for every day you pay</h2><p>Payments travel over Fiber from a node inside the page. The receipt arrives with the payment, so nobody can take your money and forget to write it down.</p><a className="go" href="/verify">Check a receipt</a></div>
        <div className="panel tall">
          <div className="table" role="img" aria-label="Example receipts for days 5, 4 and 3, all valid">
            <div className="th"><span>Receipt</span><span>Amount</span></div>
            {[5, 4, 3].map((d) => <div className="tr" key={d}><i><Check /></i><span>Day {d}<small>Valid on CKB</small></span><b>100 tNGN</b></div>)}
          </div>
          <h3>Checked against CKB, not the lender&apos;s word</h3><p>The price is recorded when you accept. Change a receipt and the check fails. This is an example, in test money.</p>
        </div>
        <div className="panel"><div className="chips"><span>Held</span><span>Cancelled</span><span className="on">Confirmed back</span></div><h3>No use, no charge</h3><p>When the lender&apos;s workshop has your bike, the day&apos;s payment can be held, then cancelled. The app waits for the money to be back.</p></div>
        <div className="panel"><SunArt /><h3>One engine, bikes and solar</h3><p>A motorbike unlocks with a signed pass, a solar kit with a code. Both devices are simulated here.</p></div>
      </section>

      <section id="demo" className="split demo-row">
        <div className="say"><p className="tag">Try it</p><h2>A bike or a solar kit</h2><p>In real life a lender sends you a link to your agreement. Here, you get a small one of your own to try.</p></div>
        <TryDemo />
      </section>

      <section className="numbers">
        <p className="tag">Measured on testnet, 18 December 2026</p><h2>Real payments, real numbers</h2>
        <div><p><b>2.0 s</b>to send one instalment through two public Fiber relays, server to server</p><p><b>0.4 s</b>for a cancelled payment to be confirmed back</p><p><b>7.6 s</b>from tapping Pay to a credited day, in a browser</p></div>
        <p className="faint">Single test runs, not an average or a promise.</p>
      </section>

      <section className="split faq">
        <div className="say"><p className="tag">Questions</p><h2>Good things to ask</h2><p>Before you sign anything, find out what a contract really costs.</p><a className="go" href="/check">Check a contract</a></div>
        <div>{FAQ.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
      </section>
    </main>
  );
}
