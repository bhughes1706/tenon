// How a connector tool answers: one text block of JSON, or an error in the same shape. Shared by the
// tools in server.ts and layoutTools.ts so they can't answer in two formats.

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

export const text = (obj: unknown): ContentBlock => ({ type: 'text', text: JSON.stringify(obj) })
export const err = (msg: string) => ({ content: [text({ error: msg })] as ContentBlock[], isError: true as const })
