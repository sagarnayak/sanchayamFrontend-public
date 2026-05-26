// In-memory token store - resets on page refresh
// Step 3 (auth shell) will handle silent refresh on load to restore session

let token: string | null = null

export const tokenStore = {
  get: () => token,
  set: (t: string) => { token = t },
  clear: () => { token = null },
}
