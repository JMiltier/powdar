// Speed check: a phone-like CPU (slowed 4×), the app's load and main interactions, long tasks for each and
// a CPU profile in /tmp/profiles.json. Serve public/ first (npx serve -l 8787 public), then:
//   node scripts/perf.mjs [throttle] [base URL]      (WARM=1: a repeat visit, layout saved)
