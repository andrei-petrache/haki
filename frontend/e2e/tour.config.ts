import base from './playwright.config'

// The pictures of docs/tour.md, not tests: run by scripts/tour.sh only
export default { ...base, testMatch: 'tour.shots.ts' }
