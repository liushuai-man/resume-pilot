type ModelReply = {
  content: unknown;
  response_metadata?: Record<string, unknown>;
};

// Only regenerate invalid model output. Transport failures belong to the provider.
export async function structuredOutput<T>(
  invoke: (attempt: number) => Promise<ModelReply>,
  validate: (text: string) => T,
  retry = true
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const reply = await invoke(attempt);
    const reason = reply.response_metadata?.finish_reason;
    if (reason === 'content_filter') throw new Error('MODEL_OUTPUT_FILTERED');
    const truncated = reason === 'length' || reason === 'max_tokens';
    if (!truncated && typeof reply.content === 'string' && reply.content.trim()) {
      try {
        return validate(reply.content);
      } catch (cause) {
        if (!retry || attempt > 0) {
          if (cause instanceof Error && /^BATCH_EVALUATION_[A-Z_]+$/.test(cause.message)) throw cause;
          throw new Error('MODEL_OUTPUT_INVALID');
        }
      }
    }
    if (!retry || attempt > 0) {
      throw new Error(truncated ? 'MODEL_OUTPUT_TRUNCATED' : 'MODEL_OUTPUT_INVALID');
    }
  }
}
