export const repository = "https://github.com/shinaps/devview"
export const reader = "?doc=catalog"
export const review = "?doc=photo-upload"
export const partURL = (part: string, example?: string) => (part ? "?part=" + encodeURIComponent(part) + (example ? "&example=" + encodeURIComponent(example) : "") : "?")
