import { SignIn } from "@/components/SignIn";
import { TryDemo } from "@/components/TryDemo";

const STEPS: [string, string][] = [
  ["Accept with a fingerprint", "JoyID signs your agreement and its price goes on CKB, where the lender cannot change it."],
  ["Pay by the day", "Payments travel over Fiber from a node inside this page. Each one gives you a receipt to keep."],
  ["Own it", "Pay three-fifths of a motorbike and you show as Protected: the lender must go to court to take it back. The last payment releases the title record and your deposit."],
];
export default function Home() {
  return (
    <main className="home">
      <section className="hero">
        <div>
          <h1>Every instalment is proof you own it.</h1>
          <p className="lead">Pay for a motorbike or a solar kit day by day. You keep a receipt for every payment, and anyone can check it without asking the lender.</p>
          <div className="actions"><a className="btn" href="#demo">Try the demo</a><SignIn secondary /></div>
        </div>
        <div className="card sample" role="img" aria-label="Example: a motorbike with 5 of 7 days paid, shown as Protected">
          <div className="row"><b>Motorbike</b><span className="badge ok">Protected</span></div>
          <div className="bar"><i style={{ width: "75%" }} /><b style={{ left: "60%" }} /></div>
          <p className="muted">600 of 800 tNGN (testnet)</p>
          <div className="row"><span>Day 5</span><span>Receipt valid</span></div>
          <div className="row"><span>Day 4</span><span>Receipt valid</span></div>
          <p className="muted">Example</p>
        </div>
      </section>
      <section><h2>How it works</h2><ol className="steps">{STEPS.map(([t, d]) => <li key={t}><b>{t}</b><p>{d}</p></li>)}</ol></section>
      <section id="demo"><TryDemo /></section>
      <section>
        <h2>Also here</h2>
        <div className="links">
          <a className="card link" href="/check"><b>Check a contract</b><p>Find out what an instalment contract really costs before you sign.</p></a>
          <a className="card link" href="/verify"><b>Verify a receipt</b><p>Paste a receipt or scan the code on a bike. Your browser checks it on CKB.</p></a>
          <a className="card link" href="/lender"><b>Lender dashboard</b><p>Collections, held payments, grace requests and refunds.</p></a>
        </div>
      </section>
    </main>
  );
}
