import "./growth-status.css";
import { Icon, StatusIcon } from "@/components/ops/workspace/WorkspaceUI";

/** The CBB Growth Engine booking calendar, on the existing private booking page. */
export const GROWTH_ENGINE_BOOKING_URL = "/cbbgrowthengine#book";

const LEAD_GENERATION = [
  ["Ads run for you", "Facebook and Instagram campaigns aimed at the jobs you want more of."],
  ["An instant reply to every enquiry", "An AI appointment setter answers straight away, day or night, and books qualified calls into your diary."],
  ["A website built to be found", "Set up for Google and AI search, and to turn visitors into enquiries."],
  ["No more missed calls", "An AI receptionist answers when you're on site, takes the details and books a callback."],
];

const AI_INTEGRATION = [
  ["Map", "We go through how you quote, invoice, schedule and get paid, and find where the hours go."],
  ["Build", "Your tools are built and tested on your own jobs before they go near a customer."],
  ["Run", "We run it alongside you and your team until it's bedded in."],
];

const STEPS = [
  ["Growth call", "A straight look at where the business is and what's in the way."],
  ["Map", "The plan, the systems it needs and where the work will come from."],
  ["Build", "Campaigns go live and your AI tools are built to the one plan."],
  ["Run and grow", "Weekly reports here in your portal, and we keep tightening it."],
];

function BookButton({ primary = true }: { primary?: boolean }) {
  return (
    <a
      href={GROWTH_ENGINE_BOOKING_URL}
      target="_blank"
      rel="noopener noreferrer"
      className={`ws-btn ws-focus${primary ? " ws-btn-primary" : ""}`}
      aria-label="Book a call about the Growth Engine (opens the booking calendar in a new tab)"
    >
      <Icon name="calendar" size={14} />
      Book a call
    </a>
  );
}

/** For portal clients not on the Growth Engine: what it includes, in brief, and a way to book a call. */
export default function GrowthEngineOverview() {
  return (
    <div className="ws ws-page">
      <header className="ws-ph">
        <div className="min-w-0">
          <h1 className="ws-title">Growth Engine</h1>
          <p className="ws-meta mt-1 max-w-2xl">
            Done-for-you lead generation and AI for construction businesses, built around how you work and run alongside you.
          </p>
        </div>
        <div className="ws-ph-acts">
          <BookButton />
        </div>
      </header>

      <div className="ge-ov">
        <div className="ge-ov-two">
          <section className="ws-panel" aria-labelledby="ge-ov-leads">
            <header className="ws-panel-head">
              <div className="min-w-0">
                <h2 id="ge-ov-leads" className="ws-h2">AI lead generation</h2>
                <p className="ws-caption">A fuller diary of qualified jobs.</p>
              </div>
            </header>
            <div className="ge-ov-body">
              <ul className="ge-ov-list">
                {LEAD_GENERATION.map(([title, text]) => (
                  <li key={title} className="ge-ov-li">
                    <StatusIcon tone="ok" />
                    <span><b>{title}.</b> {text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <section className="ws-panel" aria-labelledby="ge-ov-ai">
            <header className="ws-panel-head">
              <div className="min-w-0">
                <h2 id="ge-ov-ai" className="ws-h2">Construction AI integration</h2>
                <p className="ws-caption">Your evenings back.</p>
              </div>
            </header>
            <div className="ge-ov-body">
              <ul className="ge-ov-list">
                {AI_INTEGRATION.map(([title, text]) => (
                  <li key={title} className="ge-ov-li">
                    <StatusIcon tone="ok" />
                    <span><b>{title}.</b> {text}</span>
                  </li>
                ))}
              </ul>
              <p className="ws-caption">
                Quotes, variations, invoices, chasing payments, the site diary and messages, handled from your phone. Nothing goes to a customer without your say-so.
              </p>
            </div>
          </section>
        </div>

        <section className="ws-panel" aria-labelledby="ge-ov-start">
          <header className="ws-panel-head">
            <h2 id="ge-ov-start" className="ws-h2">How it starts</h2>
          </header>
          <ol className="ge-ov-steps">
            {STEPS.map(([title, text], index) => (
              <li key={title} className="ge-ov-step">
                <span className="ge-ov-step-n">{String(index + 1).padStart(2, "0")}</span>
                <span className="ws-h3">{title}</span>
                <span className="ws-caption">{text}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="ws-panel ge-ov-cta" aria-labelledby="ge-ov-book">
          <div>
            <h2 id="ge-ov-book" className="ws-h2">See if it fits your business</h2>
            <p className="ws-meta mt-1">30 minutes on Zoom. Bring the jobs you want more of, and leave with a clear plan either way.</p>
          </div>
          <BookButton />
        </section>
      </div>
    </div>
  );
}
