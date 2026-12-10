// SPDX-License-Identifier: MPL-2.0
export type WhatsAppState = 'offline' | 'connecting' | 'connected' | 'error';
export type WhatsAppStatus = {
  state: WhatsAppState;
  qr?: string;
  pairingCode?: string;
  pairingExpiresAt?: number;
  pairingPhase?: 'preparing' | 'waiting' | 'confirming' | 'failed' | 'expired';
  pairingMessage?: string;
  me?: { phone: string; name?: string };
  error?: string;
  hasSession: boolean;
  autoConnect: boolean;
  restored?: boolean;
};
export type WhatsAppRecipient = {
  id: string; name: string;
  kind: 'self' | 'group' | 'contact';
  type: 'self' | 'group' | 'contact';
};
export type WhatsAppLogEntry = {
  at: string; level: 'debug' | 'info' | 'warn' | 'error'; message: string;
  details?: Record<string, string | number | boolean | null>;
};
export type WhatsAppEvent =
  | { type: 'status'; status: WhatsAppStatus }
  | { type: 'recipients'; recipients: WhatsAppRecipient[] }
  | { type: 'log'; entry: WhatsAppLogEntry };
export type WhatsAppAsset = {
  webp: Blob | Uint8Array | ArrayBuffer;
  audio?: Blob | Uint8Array | ArrayBuffer;
  durationMs?: number;
  name?: string;
};
export type WhatsAppReceipt = {
  id: string;
  recipient: WhatsAppRecipient;
  transportAccepted: true;
  hasAudio: boolean;
  stages: { webpUpload: true; audioUpload: boolean; relay: true };
};
export type RpcRequest = { id: number; command: string; data?: unknown };
export type RpcResult = { type: 'result'; id: number; ok: true; data: unknown } | { type: 'result'; id: number; ok: false; error: string };
