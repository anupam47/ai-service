const mongodbUriPattern = /mongodb(?:\+srv)?:\/\/[^\s"'`]+/giu;
const secretParameterPattern =
  /(password|access[_-]?token|refresh[_-]?token|api[_-]?key)=([^&\s]+)/giu;

export function safeErrorDetails(error: unknown): { name: string; message: string } {
  if (!(error instanceof Error)) {
    return {
      name: 'UnknownError',
      message: 'An unknown error occurred',
    };
  }

  return {
    name: error.name,
    message: error.message
      .replace(mongodbUriPattern, '[REDACTED_MONGODB_URI]')
      .replace(secretParameterPattern, '$1=[REDACTED]'),
  };
}
