// A short message at the bottom of the screen, from anywhere in the app.
export function toast(text) {
  window.dispatchEvent(new CustomEvent('mealtime-toast', { detail: text }))
}
