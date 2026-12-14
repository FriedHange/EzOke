export type AppErrorCode =
  | 'NETWORK_OFFLINE'
  | 'NETWORK_TIMEOUT'
  | 'API_ERROR'
  | 'NOT_FOUND'
  | 'STORAGE_ERROR'
  | 'MEDIA_LOAD_ERROR'
  | 'MEDIA_PLAYBACK_ERROR'
  | 'YOUTUBE_EMBED_BLOCKED'
  | 'PERMISSION_DENIED'
  | 'VALIDATION_ERROR'
  | 'UNKNOWN_ERROR';

export interface AppError {
  code: AppErrorCode;
  message: string;
  cause?: unknown;
}

export type Result<T, E = AppError> = { ok: true; value: T } | { ok: false; error: E };

export function ok<T>(value: T): Result<T, never> {
  return { ok: true, value };
}

export function err<E = AppError>(error: E): Result<never, E> {
  return { ok: false, error };
}

export function createAppError(code: AppErrorCode, message: string, cause?: unknown): AppError {
  return { code, message, cause };
}
