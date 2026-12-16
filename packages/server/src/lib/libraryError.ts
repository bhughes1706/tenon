// The library's refusal, a refusal that teaches (lib/library.ts re-exports it, and the routes and
// tools import it from there). `status` is the HTTP status the REST route answers with: 400 for
// input that can't be used, 404 for an id that isn't there, 500 for a stored doc that can't be read.
export class LibraryError extends Error {
  constructor(message: string, readonly status: 400 | 404 | 500 = 400) {
    super(message)
    this.name = 'LibraryError'
  }
}
