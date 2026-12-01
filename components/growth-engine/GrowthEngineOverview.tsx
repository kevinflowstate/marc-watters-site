import Script from "next/script";
import "@/app/cbbgrowthengine/growth-engine-booking.css";
import "./growth-engine-portal.css";
import { GROWTH_ENGINE_CALENDAR_ID } from "@/lib/growth-engine-pipeline";

// Same fonts and look as the CBB Growth Engine page (/cbbgrowthengine), loaded in the browser.
const FONTS =
  "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800;900&family=Barlow:wght@400;500;600;700&family=Barlow+Condensed:wght@600;700&display=swap";
const WIDGET_URL = `https://api.leadconnectorhq.com/widget/booking/${GROWTH_ENGINE_CALENDAR_ID}`;
const IMG = "/images/growth-engine";

const leadGen: [string, string][] = [
  ["Ads run for you.", "Facebook and Instagram campaigns aimed at the jobs you want, in the areas you work."],
  ["Every enquiry answered in seconds.", "An AI appointment setter qualifies the job and books the good ones into your diary."],
  ["A website built to be found.", "Set up for Google and AI search, and to turn visitors into enquiries."],
  ["No more missed calls.", "An AI receptionist answers while you're on the tools and books a callback."],
];

const integration: [string, string][] = [
  ["Map it.", "How you quote, price and get paid, and where the hours actually go."],
  ["Build it.", "Your AI team, agent by agent, tested on your own jobs before it goes live."],
  ["Run it.", "Alongside you on real work until it's bedded in. You keep the big calls."],
];

const flow = [
  { n: "01", t: "The ad", s: "Shown to homeowners near you" },
  { n: "02", t: "Instant reply", s: "AI answers in seconds" },
  { n: "03", t: "Qualified", s: "Job, budget, timing, area" },
  { n: "04", t: "Booked", s: "Straight into your diary" },
  { n: "05", t: "You quote", s: "Turn up to a warm lead" },
];

const rules: [string, string][] = [
  ["Nothing goes out without you", "Every quote, invoice and message comes to you as a draft first."],
  ["It never touches money", "It tells you who owes you and drafts the chaser. It can't move a penny."],
  ["It asks instead of guessing", "A rate it doesn't have or a job that might clash, it asks first."],
  ["You own it", "Your accounts, your data, built inside what you already use."],
];

function Book({ className = "" }: { className?: string }) {
  return (
    <a className={`geb-btn ${className}`} href="#ge-book">
      Book a call
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="square" /></svg>
    </a>
  );
}

/**
 * For portal clients not on the Growth Engine: a condensed version of the CBB Growth Engine page
 * in the same site-board style, with the booking calendar embedded so they can book without leaving.
 */
export default function GrowthEngineOverview() {
  return (
    <div className="geb geb-portal">
      <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
      <link rel="stylesheet" href={FONTS} precedence="default" />

      <section className="geb-hero">
        <div className="geb-hero-bg" role="img" aria-label="A builder in his van at night on his phone" />
        <div className="geb-wrap geb-hero-in">
          <p className="geb-eyebrow">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${IMG}/cbb-b.png`} alt="" width={34} height={40} />
            <span>CBB Growth Engine</span>
          </p>
          <h1 className="geb-h1">
            More work in. <span className="geb-brush">Less graft</span> running it.
          </h1>
          <p className="geb-sub">
            Two systems built around your business. AI lead generation that keeps the diary full, and AI integration that
            takes the office work off your plate.
          </p>
          <div className="geb-ctas">
            <Book />
            <span className="geb-note">30 minutes. Bring the jobs you want more of.</span>
          </div>
        </div>
      </section>

      <section className="geb-sec">
        <div className="geb-wrap">
          <div className="geb-head">
            <p className="geb-lbl">What it is</p>
            <h2 className="geb-h2">Two engines. <span className="geb-brush">One business.</span></h2>
          </div>
          <div className="geb-engines">
            <article className="geb-engine">
              <span className="geb-engine-n" aria-hidden>01</span>
              <h3>AI Lead Generation</h3>
              <ul className="geb-ticks is-single">
                {leadGen.map(([b, t]) => <li key={b}><b>{b}</b> {t}</li>)}
              </ul>
              <span className="geb-engine-out"><b>The result</b>A fuller diary of qualified jobs</span>
            </article>
            <article className="geb-engine">
              <span className="geb-engine-n" aria-hidden>02</span>
              <h3>Construction AI Integration</h3>
              <ul className="geb-ticks is-single">
                {integration.map(([b, t]) => <li key={b}><b>{b}</b> {t}</li>)}
              </ul>
              <span className="geb-engine-out"><b>The result</b>Quotes, invoices, the site diary and chasing money handled from your phone. Your evenings back.</span>
            </article>
          </div>

          <ol className="geb-flow" aria-label="How a lead becomes a booked job">
            {flow.map((f) => (
              <li key={f.n}>
                <span className="geb-flow-n">{f.n}</span>
                <b>{f.t}</b>
                <span>{f.s}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="geb-sec geb-rules-sec">
        <div className="geb-wrap">
          <div className="geb-head">
            <p className="geb-lbl">You stay in charge</p>
            <h2 className="geb-h2 is-md">It does the graft. You make the calls.</h2>
          </div>
          <div className="geb-rules">
            {rules.map(([h, t]) => (
              <div key={h} className="geb-rule"><h3>{h}</h3><p>{t}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="geb-sec geb-book" id="ge-book">
        <div className="geb-book-bg" aria-hidden />
        <div className="geb-wrap geb-book-in">
          <div className="geb-book-copy">
            <p className="geb-lbl">Discuss your growth</p>
            <h2 className="geb-h2 is-md">Pick a time. <span className="geb-brush">Let&apos;s talk.</span></h2>
            <p className="geb-lede">
              A straight 30-minute call about your business: where your work comes from, where your week goes, and which
              engine would make the biggest difference first.
            </p>
            <ul className="geb-ticks is-single">
              <li><b>30 minutes on Zoom.</b> Link sent straight to your inbox.</li>
              <li><b>No obligation.</b> Walk away with a clear plan either way.</li>
              <li><b>Easy to move.</b> Reschedule from your confirmation email.</li>
            </ul>
          </div>
          <div className="geb-cal">
            <iframe
              src={WIDGET_URL}
              title="Book your Growth Engine call"
              className="geb-iframe"
              scrolling="no"
              id={`${GROWTH_ENGINE_CALENDAR_ID}_portal`}
            />
          </div>
        </div>
      </section>

      <Script src="https://link.msgsndr.com/js/form_embed.js" strategy="afterInteractive" />
    </div>
  );
}
