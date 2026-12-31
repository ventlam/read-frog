import type {
  BackgroundGenerateObjectPayload,
  BackgroundGenerateObjectResponse,
} from "@/types/background-generate-object"
import { generateObject, jsonSchema } from "ai"
import { logger } from "@/utils/logger"
import { onMessage } from "@/utils/message"
import { getModelById } from "@/utils/providers/model"
import { createManagedAbortHandle } from "./llm-abort-registry"
import { formatBackgroundLLMError } from "./llm-error"

export async function runGenerateObjectInBackground(
  payload: BackgroundGenerateObjectPayload,
): Promise<BackgroundGenerateObjectResponse> {
  const { providerId, modelId, schema, schemaName, schemaDescription, abortGroupId, timeoutMs, ...params } = payload
  const abortHandle = createManagedAbortHandle(abortGroupId, timeoutMs)

  try {
    const model = await getModelById(providerId, modelId)

    const { object } = await generateObject({
      model,
      system: params.system,
      prompt: params.prompt,
      temperature: params.temperature,
      ...(params.maxOutputTokens !== undefined && { maxOutputTokens: params.maxOutputTokens }),
      ...(params.maxRetries !== undefined && { maxRetries: params.maxRetries }),
      ...(params.providerOptions !== undefined && { providerOptions: params.providerOptions }),
      ...(abortHandle && { abortSignal: abortHandle.signal }),
      schema: jsonSchema(schema),
      schemaName,
      schemaDescription,
    })

    return { object: object as any }
  }
  catch (error) {
    const reason = abortHandle?.signal.aborted ? abortHandle.signal.reason : undefined
    throw formatBackgroundLLMError(reason instanceof Error && reason.name === "TimeoutError" ? reason : error)
  }
  finally {
    abortHandle?.cleanup()
  }
}

export function setupLLMGenerateObjectMessageHandlers() {
  onMessage("backgroundGenerateObject", async (message) => {
    try {
      return await runGenerateObjectInBackground(message.data)
    }
    catch (error) {
      logger.error("[Background] backgroundGenerateObject failed", error)
      throw error
    }
  })
}
