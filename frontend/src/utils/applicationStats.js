// Dashboard statistic definitions. The counts come from GET /api/applications/stats,
// which applies these same definitions on the server over every application.
//
// Status categories (backend enum: Saved, Applied, Interviewing, Offer, Rejected):
//   Total        every application
//   In progress  Applied + Interviewing: submitted and still awaiting an outcome.
//                Saved (not yet applied) and Offer/Rejected (outcomes) are excluded.
//   Interviews   Interviewing
//   Offers       Offer
export const STAT_DEFINITIONS = {
  total: 'All applications you are tracking.',
  inProgress: 'Applied or Interviewing: submitted and still awaiting an outcome.',
  interviews: 'Applications currently in the Interviewing stage.',
  offers: 'Applications that reached the Offer stage.',
};
