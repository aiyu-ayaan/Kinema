/** The w185 copy of a w500 TMDB poster key, else null (TVmaze keys and smaller art have no other sizes). */
export function smallerPoster(key: string | null | undefined) {
  const m = key?.match(/^w500\/([^/]+)$/)
  return m ? `/api/images/w185/${m[1]}` : null
}
