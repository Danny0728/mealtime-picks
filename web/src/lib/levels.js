// The four spice levels, mildest first (ADR 0001, Amendment B). Each one shows
// everything up to its heat; levelOf in picker.js places the titles.
export const LEVELS = [
  { id: 'sweet', label: 'Sweet', emoji: '🍯', meaning: 'Friendship, family, feel-good' },
  { id: 'tangy', label: 'Tangy', emoji: '🍋', meaning: 'Crushes, first love, light drama' },
  { id: 'masaledar', label: 'Masaledar', emoji: '🌶️', meaning: 'Darker themes, tension, kissing at most' },
  { id: 'spicy', label: 'Spicy', emoji: '🔥', meaning: 'Adult themes and scenes' },
]

// Older saves had who's on the couch, by age or, before that, by name.
const LEGACY = { all: 'sweet', 13: 'tangy', 18: 'spicy', family: 'sweet', kids: 'sweet', adults: 'spicy' }

export const levelId = (who) => LEGACY[who] ?? (LEVELS.some((l) => l.id === who) ? who : 'sweet')
