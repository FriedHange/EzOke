export {
  SessionSecurityManager,
  generateRoomId,
  generateSecretToken,
  generateJoinPin,
  type ValidationResult,
} from './SessionSecurityManager';
export type {
  SessionSyncAdapter,
  SyncConnectionStatus,
  SyncTransportMode,
} from './SessionSyncAdapter';
export { SupabaseRealtimeSyncAdapter } from './SupabaseRealtimeSyncAdapter';
export {
  LanWebSocketSyncAdapter,
  getDefaultLanRelayUrl,
} from './LanWebSocketSyncAdapter';
export {
  decodeQrFromImageFile,
  decodeQrFromVideo,
  getNativeBarcodeDetector,
  type BarcodeDetectorLike,
  type DetectedBarcodeLike,
} from './qrDecoder';
