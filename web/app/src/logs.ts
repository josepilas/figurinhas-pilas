// SPDX-License-Identifier: MPL-2.0
// O módulo original é puro. O wrapper também protege códigos de pareamento.
import {
  addOperationLog as addOriginalLog, readOperationLogs, clearOperationLogs,
  safeOperationText as originalSafeText,
  type OperationCategory, type OperationDetails, type OperationLevel,
} from '../../../estudio/lib/operation-log';
export type { OperationCategory, OperationDetails, OperationLevel, OperationLogEntry } from '../../../estudio/lib/operation-log';
export { readOperationLogs, clearOperationLogs };

const pairingField = /pair(?:ing)?[ _-]*code|c[oó]digo[ _-]*(?:de[ _-]*)?pareamento|link[ _-]*code/i;
export function safeOperationText(value: string): string {
  return originalSafeText(value.replace(
    /((?:pair(?:ing)?[ _-]*code|c[oó]digo(?:[ _-]+de[ _-]+pareamento)?|link[ _-]*code)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[a-z0-9-]{4,})/gi,
    '$1[omitido]',
  ));
}

export function addOperationLog(category: OperationCategory, message: string, details?: OperationDetails, level: OperationLevel = 'info'): void {
  const safe: OperationDetails = {};
  if (details) for (const [key, value] of Object.entries(details)) {
    if (pairingField.test(key)) continue;
    safe[key] = typeof value === 'string' ? safeOperationText(value) : value;
  }
  addOriginalLog(category, safeOperationText(message), safe, level);
}

export const operationLog = Object.freeze({
  add: addOperationLog,
  read: readOperationLogs,
  clear: clearOperationLogs,
});
