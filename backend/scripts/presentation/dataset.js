// The 30-application presentation dataset (synthetic; not real job openings).
//
// Pure data: every date is computed from `today`, the user's local calendar date
// ("YYYY-MM-DD") in their configured time zone, so the dataset tells the same story
// on any day. Two kinds of relative dates are used:
//   day(n)        today + n calendar days
//   nextMonth(d)  day d of the month after today's month (clamped to its length),
//                 which guarantees calendar events in the following month
// Rows whose dates fall in the following month were chosen so that their priority
// category does not change with the day of the month (checked by
// test/presentationDataset.test.js for every day of a year).
//
// Status mix: Saved 10, Applied 8, Interviewing 6, Offer 2, Rejected 4.
// Rows are listed in insertion order: the dashboard's "Recent applications" shows
// the last three created (Figma, Google, Stripe).

/** today ("YYYY-MM-DD") + n days, as "YYYY-MM-DD". */
function addDays(today, n) {
  const [y, m, d] = today.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Day `dayOfMonth` of the month after today's month (clamped), as "YYYY-MM-DD". */
function nextMonthDay(today, dayOfMonth) {
  const [y, m] = today.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); // m is 1-based, so month m+1 day 0 = last day of next month
  return new Date(Date.UTC(y, m, Math.min(dayOfMonth, lastDay))).toISOString().slice(0, 10);
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Returns [{ key, body }] where body is a valid POST /api/applications request.
 * `key` is a stable label for reports; duplicates are detected by company + position.
 */
function buildPresentationDataset(today) {
  if (typeof today !== 'string' || !DATE_PATTERN.test(today)) {
    throw new TypeError('buildPresentationDataset requires today as "YYYY-MM-DD".');
  }
  const day = (n) => addDays(today, n);
  const nextMonth = (d) => nextMonthDay(today, d);

  const rows = [
    // ---- Rejected (4): always score 0 ("No action"); excluded from rankings, the Action Center and the calendar.
    { company: 'Intel', position: 'Software Engineer, Compilers', status: 'Rejected', location: 'Hillsboro, OR', jobUrl: 'https://jobs.intel.com/', applicationDate: day(-34), followUpDate: day(-1), interestLevel: 2,
      notes: 'Rejection email after the online coding assessment. The follow-up date was never cleared, yet it does not appear in the Action Center because rejected applications need no action.' },
    { company: 'Tesla', position: 'Full Stack Software Engineer', status: 'Rejected', location: 'Austin, TX', jobUrl: 'https://www.tesla.com/careers', applicationDate: day(-26), deadline: day(3), interestLevel: 3,
      notes: 'Rejected after the recruiter screen: the team needed more embedded experience. The posting deadline is still open but no longer matters.' },
    { company: 'Coinbase', position: 'Backend Engineer, Payments', status: 'Rejected', location: 'Remote (US)', jobUrl: 'https://www.coinbase.com/careers', applicationDate: day(-41), interestLevel: 1,
      notes: 'Position closed before interviews were scheduled.' },
    { company: 'Robinhood', position: 'Software Engineer, Platform', status: 'Rejected', location: 'Menlo Park, CA', jobUrl: 'https://careers.robinhood.com/', applicationDate: day(-30), interestLevel: 4,
      notes: 'Rejected after the virtual onsite. Feedback: strengthen system design answers (caching, consistency). Useful lessons for the Netflix and Meta loops.' },

    // ---- Offer (2)
    { company: 'Atlassian', position: 'Full Stack Developer', status: 'Offer', location: 'Remote (US)', jobUrl: 'https://www.atlassian.com/company/careers', applicationDate: day(-45), followUpDate: day(2), interestLevel: 4,
      notes: 'Offer received: base salary, sign-on bonus and remote-first. Recruiter needs an answer in 2 days; ask whether the deadline can move until the Meta and Netflix loops finish.' },
    { company: 'LinkedIn', position: 'Software Engineer, Feed Infrastructure', status: 'Offer', location: 'Sunnyvale, CA', jobUrl: 'https://careers.linkedin.com/', applicationDate: day(-52), followUpDate: nextMonth(10), interestLevel: 3,
      notes: 'Verbal offer; written offer expected early next month. Compare relocation package and team match with Atlassian.' },

    // ---- Interviewing (6)
    { company: 'Uber', position: 'Backend Engineer, Mobility', status: 'Interviewing', location: 'San Francisco, CA', jobUrl: 'https://www.uber.com/careers/', applicationDate: day(-20), interestLevel: 3,
      notes: 'Passed the phone screen. Waiting for the recruiter to propose onsite dates; no follow-up set yet.' },
    { company: 'Spotify', position: 'Backend Engineer, Personalization', status: 'Interviewing', location: 'New York, NY', jobUrl: 'https://www.lifeatspotify.com/jobs', applicationDate: day(-17), followUpDate: nextMonth(8), interestLevel: 2,
      notes: 'Take-home project submitted. Hiring team reviews take-homes after the holiday freeze; check in early next month.' },
    { company: 'NVIDIA', position: 'Machine Learning Engineer, Inference', status: 'Interviewing', location: 'Santa Clara, CA', jobUrl: 'https://www.nvidia.com/en-us/about-nvidia/careers/', applicationDate: day(-15), followUpDate: day(3), interestLevel: 3,
      notes: 'Technical round on CUDA and model serving in 3 days. Review batching, quantization and GPU memory limits.' },
    { company: 'Netflix', position: 'Software Engineer (L4), Streaming', status: 'Interviewing', location: 'Los Gatos, CA', jobUrl: 'https://jobs.netflix.com/', applicationDate: day(-19), followUpDate: day(1), interestLevel: 4,
      notes: 'Onsite loop tomorrow: system design, coding and culture interviews. Prepare the distributed caching example and questions about the team.' },
    { company: 'Apple', position: 'iOS Software Engineer, Health', status: 'Interviewing', location: 'Cupertino, CA', jobUrl: 'https://jobs.apple.com/', applicationDate: day(-24), followUpDate: day(-2), interestLevel: 4,
      notes: 'Recruiter promised feedback within a week of the final round; that was 2 days ago. Send a polite follow-up email.' },
    { company: 'Meta', position: 'Software Engineer, Infrastructure', status: 'Interviewing', location: 'Menlo Park, CA', jobUrl: 'https://www.metacareers.com/', applicationDate: day(-28), followUpDate: day(0), interestLevel: 5,
      notes: 'System design round was this morning. Send thank-you notes to both interviewers today and confirm the team-matching timeline.' },

    // ---- Applied (8)
    { company: 'Oracle', position: 'Software Engineer, Cloud Infrastructure', status: 'Applied', location: 'Austin, TX', jobUrl: 'https://careers.oracle.com/', applicationDate: day(-9), followUpDate: nextMonth(20), interestLevel: 1,
      notes: 'Backup option. Applied through the careers portal; check status next month if there is no reply.' },
    { company: 'Adobe', position: 'Frontend Engineer, Creative Cloud', status: 'Applied', location: 'San Jose, CA', jobUrl: 'https://careers.adobe.com/', applicationDate: day(-6), interestLevel: 2,
      notes: 'Applied with the React portfolio. No contact at the company yet, so no follow-up scheduled.' },
    { company: 'Intuit', position: 'Software Engineer 2, Payments', status: 'Applied', location: 'Mountain View, CA', jobUrl: 'https://jobs.intuit.com/', applicationDate: day(-4), followUpDate: day(10), interestLevel: 3,
      notes: 'Recruiter said the first review takes about two weeks.' },
    { company: 'Salesforce', position: 'Software Engineer, Platform APIs', status: 'Applied', location: 'Chicago, IL', jobUrl: 'https://careers.salesforce.com/', applicationDate: day(-8), followUpDate: day(5), interestLevel: 3,
      notes: 'Referral from a former teammate. Follow up after the hiring manager returns from leave.' },
    { company: 'Shopify', position: 'Full Stack Developer, Checkout', status: 'Applied', location: 'Remote (Canada/US)', jobUrl: 'https://www.shopify.com/careers', applicationDate: day(-12), followUpDate: day(2), interestLevel: 3,
      notes: 'Online assessment completed. Ask the recruiter about next steps if nothing arrives in 2 days.' },
    { company: 'Pinterest', position: 'Software Engineer, Full Stack', status: 'Applied', location: 'Seattle, WA', jobUrl: 'https://www.pinterestcareers.com/', applicationDate: day(-14), followUpDate: day(-1), interestLevel: 3,
      notes: 'Planned to email the recruiter yesterday; still not done.' },
    { company: 'Amazon', position: 'Software Development Engineer, AWS Lambda', status: 'Applied', location: 'Seattle, WA', jobUrl: 'https://www.amazon.jobs/', applicationDate: day(-7), followUpDate: day(0), interestLevel: 4,
      notes: 'Online assessment invitation expires today. Complete it tonight and confirm with the recruiter.' },
    { company: 'Microsoft', position: 'Software Engineer II, Azure', status: 'Applied', location: 'Redmond, WA', jobUrl: 'https://careers.microsoft.com/', applicationDate: day(-16), followUpDate: day(-3), interestLevel: 5,
      notes: 'Dream team. The recruiter asked for a follow-up after the hiring committee met; that was 3 days ago.' },

    // ---- Saved (10): deadline urgency applies only while an application is Saved
    { company: 'Snowflake', position: 'Software Engineer, Data Platform', status: 'Saved', location: 'Bellevue, WA', jobUrl: 'https://careers.snowflake.com/', deadline: day(-1), interestLevel: 3,
      notes: 'Missed the deadline yesterday. Watch for the next posting.' },
    { company: 'Palantir', position: 'Forward Deployed Software Engineer', status: 'Saved', location: 'Denver, CO', jobUrl: 'https://www.palantir.com/careers/', deadline: day(-4), interestLevel: 2,
      notes: 'Deadline passed while preparing other applications. Low interest, so not a priority.' },
    { company: 'Databricks', position: 'Data Engineer, Delta Lake', status: 'Saved', location: 'San Francisco, CA', jobUrl: 'https://www.databricks.com/company/careers', interestLevel: 2,
      notes: 'Rolling applications; no deadline posted. Apply once the Spark project is on GitHub.' },
    { company: 'Notion', position: 'Software Engineer, Collaboration', status: 'Saved', location: 'New York, NY', jobUrl: 'https://www.notion.so/careers', followUpDate: day(6), interestLevel: 1,
      notes: 'No deadline. Coffee chat with an engineer next week to decide whether to apply.' },
    { company: 'Airbnb', position: 'Software Engineer, Payments', status: 'Saved', location: 'Remote (US)', jobUrl: 'https://careers.airbnb.com/', deadline: nextMonth(15), interestLevel: 5,
      notes: 'Excellent fit with the payments project. Deadline is next month; tailor the resume and request a referral first.' },
    { company: 'Cloudflare', position: 'Systems Engineer, Edge Network', status: 'Saved', location: 'Austin, TX', jobUrl: 'https://www.cloudflare.com/careers/', deadline: day(10), interestLevel: 3,
      notes: 'Requires a cover letter about networking experience. Draft it this weekend.' },
    { company: 'Datadog', position: 'Site Reliability Engineer', status: 'Saved', location: 'New York, NY', jobUrl: 'https://careers.datadoghq.com/', deadline: day(2), interestLevel: 4,
      notes: 'Closes in 2 days. Highlight the monitoring and incident-response work from the internship.' },
    { company: 'Figma', position: 'Frontend Engineer, Editor', status: 'Saved', location: 'San Francisco, CA', jobUrl: 'https://www.figma.com/careers/', deadline: day(5), followUpDate: day(3), interestLevel: 4,
      notes: 'Ask the design-systems engineer met at the career fair for a referral (in 3 days), then apply before the deadline.' },
    { company: 'Google', position: 'Software Engineer II, Cloud', status: 'Saved', location: 'Mountain View, CA', jobUrl: 'https://careers.google.com/', deadline: day(1), followUpDate: day(-2), interestLevel: 5,
      notes: 'Application closes tomorrow. The referral form from a former classmate was due 2 days ago; send it today so the referral is linked before applying.' },
    { company: 'Stripe', position: 'Backend Engineer, Payments Infrastructure', status: 'Saved', location: 'Remote (US)', jobUrl: 'https://stripe.com/jobs', deadline: day(0), followUpDate: day(0), interestLevel: 5,
      notes: 'Deadline is today. Referral confirmed this morning: submit the application and email the referrer the confirmation.' },
  ];

  return rows.map((body, index) => ({ key: `demo-${String(index + 1).padStart(2, '0')}`, body }));
}

/** Duplicate-detection key: company + position, case- and whitespace-insensitive. */
function naturalKey({ company, position }) {
  const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  return `${norm(company)}\u0000${norm(position)}`;
}

module.exports = { buildPresentationDataset, naturalKey, addDays, nextMonthDay };
