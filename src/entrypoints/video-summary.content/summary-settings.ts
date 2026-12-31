import type { Config } from "@/types/config/config"
import { getOutputLanguage } from "@/utils/skim-language"

export function videoOutputLanguage(config: Config) {
  return config.videoSummary.translate ? getOutputLanguage(config) : "the original language of the transcript"
}

export interface SummaryInput {
  title: string
  channel: string
  duration: number
  template: string
}

// Insert the input once, even if the user added the transcript token several times.
// In the reduce pass the input is the bounded outline, never the complete transcript.
export function summaryInput({ title, channel, duration, template }: SummaryInput, text: string, heading = "Transcript") {
  let inserted = false
  const custom = template.replace(/\{\{(Title|Channel|Duration|Transcript)\}\}/g, (_, token) => {
    if (token === "Title")
      return title
    if (token === "Channel")
      return channel || "(unknown channel)"
    if (token === "Duration")
      return `${duration} min`
    if (inserted)
      return "(same source as above)"
    inserted = true
    return `\n${heading}:\n${text}\n`
  })
  return [
    `Title: ${title}`,
    custom && `User focus for this summary (preserve the required JSON structure):\n${custom}`,
    !inserted && `${heading}:\n${text}`,
  ].filter(Boolean).join("\n\n")
}

export function excludeFields<T>(schema: { type: "object", additionalProperties: boolean, properties: T, required: string[] }, excluded: string[]) {
  const properties = Object.fromEntries(Object.entries(schema.properties as object).filter(([key]) => !excluded.includes(key)))
  return { ...schema, properties, required: schema.required.filter(key => !excluded.includes(key)) }
}
