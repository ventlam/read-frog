import type {
  BackgroundGenerateTextPayload,
  BackgroundGenerateTextResponse,
} from "@/types/background-generate-text"
import { generateText } from "ai"
import { logger } from "@/utils/logger"
import { onMessage } from "@/utils/message"
import { getModelById } from "@/utils/providers/model"
import { createManagedAbortHandle } from "./llm-abort-registry"
import { formatBackgroundLLMError } from "./llm-error"

export async function runGenerateTextInBackground(
  payload: BackgroundGenerateTextPayload,
): Promise<BackgroundGenerateTextResponse> {
  const { providerId, modelId, abortGroupId, timeoutMs, ...generateTextParams } = payload
  const abortHandle = createManagedAbortHandle(abortGroupId, timeoutMs)

  try {
    const model = await getModelById(providerId, modelId)

    const { text } = await generateText({
      ...generateTextParams,
      ...(abortHandle && { abortSignal: abortHandle.signal }),
      model,
    })

    return { text }
  }
  catch (error) {
    const reason = abortHandle?.signal.aborted ? abortHandle.signal.reason : undefined
    throw formatBackgroundLLMError(reason instanceof Error && reason.name === "TimeoutError" ? reason : error)
  }
  finally {
    abortHandle?.cleanup()
  }
}

export function setupLLMGenerateTextMessageHandlers() {
  onMessage("backgroundGenerateText", async (message) => {
    try {
      return await runGenerateTextInBackground(message.data)
    }
    catch (error) {
      logger.error("[Background] backgroundGenerateText failed", error)
      throw error
    }
  })
}
