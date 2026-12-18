/**
 * Rights pack: documents a buyer can send or print. Every figure is filled in by code from the ledger; no AI.
 * Drafts only. The s.84(4) certificate is a draft for a responsible person to check and sign. Statute wording has not
 * been checked by counsel. Pidgin, Yoruba and Hausa texts have not been reviewed by a native speaker.
 */
export const LANGUAGES = ["en", "pcm", "yo", "ha"] as const;
export type Lang = (typeof LANGUAGES)[number];
export const LANG_NAME: Record<Lang, string> = { en: "English", pcm: "Nigerian Pidgin", yo: "Yoruba", ha: "Hausa" };

export interface PackFacts {
  id: string; asset: string; hp: string; cash: string; deposit: string; paid: string; instalments: string; refunded: string; remaining: string; pct: string;
  threshold: string; thresholdAmount: string; shortfall: string; protected: boolean; attempts: { at: string; amount: string; method: string; tx: string | null }[];
  due: { count: number; total: string }; future: { count: number; total: string }; unitsPaid: number; n: number;
  agreementTx: string | null; protectedTx: string | null; receipts: { day: number; amount: string; at: string; hash: string }[]; logHead: string | null; logCount: number; at: string;
}
export interface PackDoc { id: string; title: string; language: Lang; draft: boolean; text: string }

const letter: Record<Lang, (f: PackFacts) => string> = {
  en: (f) => `To the lender,

About agreement ${f.id} (${f.asset}).

I have paid ${f.paid} of ${f.hp} (${f.pct}%). Please give me a signed statement of all my payments within 14 days, as section 6 of the Hire-Purchase Act provides.

${f.protected ? `I have paid at least ${f.threshold} of the price. Please do not take back the ${f.asset} without a court order.` : `I have not yet paid ${f.threshold} of the price.`}
${f.attempts.length ? `\nI tried to pay ${f.attempts.length} time(s) and the payment was refused. The record is on CKB testnet.\n` : ""}
Thank you.`,
  pcm: (f) => `To the lender,

Na about agreement ${f.id} (${f.asset}).

I don pay ${f.paid} out of ${f.hp} (${f.pct}%). Abeg give me paper wey you sign, wey show all the money wey I don pay, inside 14 days, as section 6 of the Hire-Purchase Act talk.

${f.protected ? `I don pay reach ${f.threshold} of the price. Abeg no carry the ${f.asset} if court never give order.` : `The money wey I don pay never reach ${f.threshold} of the price.`}
${f.attempts.length ? `\nI try pay ${f.attempts.length} time(s) but dem no gree collect am. The record dey for CKB testnet.\n` : ""}
Thank you.`,
  yo: (f) => `Sí ayánilówó,

Nípa àdéhùn ${f.id} (${f.asset}).

Mo ti san ${f.paid} nínú ${f.hp} (${f.pct}%). Ẹ jọ̀ọ́, ẹ fún mi ní àkọsílẹ̀ gbogbo owó tí mo ti san, kí ẹ sì fọwọ́ sí i, láàárín ọjọ́ 14, gẹ́gẹ́ bí apá 6 nínú Òfin Hire-Purchase ṣe sọ.

${f.protected ? `Ó kéré tán, mo ti san ${f.threshold} iye owó náà. Ẹ jọ̀ọ́, ẹ má ṣe gba ọjà náà padà láìsí àṣẹ ilé-ẹjọ́.` : `Owó tí mo ti san kò tíì tó ${f.threshold} iye owó náà.`}
${f.attempts.length ? `\nMo gbìyànjú láti san owó ní ìgbà ${f.attempts.length}, ṣùgbọ́n wọn kò gbà á. Àkọsílẹ̀ rẹ̀ wà lórí CKB testnet.\n` : ""}
Ẹ ṣeun.`,
  ha: (f) => `Zuwa ga mai ba da bashi,

Game da yarjejeniya ${f.id} (${f.asset}).

Na biya ${f.paid} daga cikin ${f.hp} (${f.pct}%). Don Allah ku ba ni takardar bayanin duk kuɗin da na biya, wadda kuka sa wa hannu, cikin kwanaki 14, bisa sashe na 6 na Dokar Hire-Purchase.

${f.protected ? `Na biya aƙalla ${f.threshold} na farashin. Don Allah kada ku karɓe kayan ba tare da umarnin kotu ba.` : `Kuɗin da na biya bai kai ${f.threshold} na farashin ba tukuna.`}
${f.attempts.length ? `\nNa yi ƙoƙarin biyan kuɗi sau ${f.attempts.length}, amma ba a karɓa ba. Bayanan suna kan CKB testnet.\n` : ""}
Na gode.`,
};
const TITLES: Record<Lang, string> = { en: "Letter to the lender", pcm: "Letter to the lender (Pidgin)", yo: "Lẹ́tà sí ayánilówó (Yoruba)", ha: "Wasiƙa zuwa ga mai ba da bashi (Hausa)" };

export function buildPack(f: PackFacts, language: Lang): PackDoc[] {
  const rows = f.receipts.slice(-60).map((r) => `  ${r.at.slice(0, 10)}  up to day ${r.day}  ${r.amount}  payment ${r.hash}`).join("\n") || "  none";
  return [
    { id: "letter", title: TITLES[language], language, draft: true, text: letter[language](f) },
    { id: "s6_request", title: "Request for a statement (section 6)", language: "en", draft: true, text: `REQUEST FOR A STATEMENT OF PAYMENTS
Hire-Purchase Act (Cap H4), section 6

Date: ${f.at.slice(0, 10)}
Agreement: ${f.id}
Goods: ${f.asset}

I ask you, the owner, to give me a statement signed by you or your agent that shows:
1. the amount I have paid;
2. the instalments that are due but unpaid, with the date and amount of each;
3. the amount still to become payable, with the date and amount of each instalment.

Name of hirer: ______________________
Signature: ______________________` },
    { id: "s6_statement", title: "Draft statement for the lender to sign", language: "en", draft: true, text: `STATEMENT OF PAYMENTS (DRAFT FOR THE LENDER'S SIGNATURE)

Agreement: ${f.id}
Goods: ${f.asset}
As of: ${f.at}

Hire-purchase price: ${f.hp}
Cash price: ${f.cash}
Amount paid: ${f.paid} (deposit ${f.deposit} + instalments ${f.instalments} - refunds ${f.refunded})
Due and unpaid: ${f.due.count} instalment(s), ${f.due.total}
Still to become payable: ${f.future.count} instalment(s), ${f.future.total}

Payments received:
${rows}

Signed for the owner: ______________________   Date: ____________` },
    { id: "s9_status", title: "Section 9 status and refund estimate", language: "en", draft: true, text: `SECTION 9 STATUS

Threshold for these goods: ${f.threshold} of the hire-purchase price = ${f.thresholdAmount}
Paid, from receipts only: ${f.paid} (${f.pct}%)
Result: ${f.protected ? "threshold reached. The owner needs a court order to take back the goods, subject to the section's exceptions." : `threshold not reached. Still needed: ${f.shortfall}.`}
${f.attempts.length ? `\nRefused payment attempts (the buyer's own record; evidence, not payment, and not counted above):\n${f.attempts.map((a) => `  ${a.at.slice(0, 10)}  ${a.amount}  ${a.method}  ${a.tx ?? "not yet on CKB"}`).join("\n")}\n` : ""}
Section 9(2) estimate: if the goods are taken without a court order after the threshold is reached, the buyer may claim back what was paid: ${f.protected ? f.paid : "does not apply yet"}.
A lawyer or court must confirm this figure.` },
    { id: "s84_certificate", title: "Draft Evidence Act certificate (section 84(4))", language: "en", draft: true, text: `CERTIFICATE OF COMPUTER-PRODUCED EVIDENCE (DRAFT)
Evidence Act 2011, section 84(4)

To be checked, completed and signed by a person responsible for the device or the records. Do not sign unless every line is true.

1. Document: payment record of agreement ${f.id}, ${f.logCount} signed entries. Last entry hash: ${f.logHead ?? "none"}.
2. How it was produced: payments were made over Fiber testnet. Titlo's server recorded each event, linked it to the one before and signed it with the lender's key. The agreement is on CKB testnet in transaction ${f.agreementTx ?? "not recorded"}.
3. Device or system used: ______________________
4. During the period, the system was used regularly and was working properly: yes / no. Details: ______________________
5. This is true to the best of my knowledge and belief.

Name: ______________________   Position: ______________________
Signature: ______________________   Date: ____________` },
  ];
}
export const PACK_NOTES = [
  "Drafts, not legal advice. Ask a lawyer before relying on them. A court decides what evidence to accept.",
  "Every figure comes from the signed payment record. Testnet only: no real money.",
  "The Pidgin, Yoruba and Hausa letters have not been reviewed by a native speaker. The English text is the reference.",
];
