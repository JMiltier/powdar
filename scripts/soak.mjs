// Memory check: browse like a person (open resorts, switch views, radar on and off; AREAS=n: cycle the
// areas n times, then refresh), the page's memory after each step. Counts that keep growing are a leak.
//   node scripts/soak.mjs [base URL]   (serve public/ first: npx serve -l 8787 public)
