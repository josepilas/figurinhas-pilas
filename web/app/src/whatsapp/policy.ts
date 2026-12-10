// SPDX-License-Identifier: MPL-2.0
import { normalizeRecipientId } from '../../../poc-whatsapp/src/recipients.ts';

/** International number; normalization does not invent a country code. */
export function pairingPhone(value: unknown): string {
  if (typeof value !== 'string' || !/^[+\d ().-]+$/.test(value)) throw new Error('Informe seu telefone com DDI e DDD, usando somente números.');
  const phone = value.replace(/[+\s().-]/g, '');
  if (!/^[1-9]\d{6,14}$/.test(phone)) throw new Error('Informe um telefone internacional válido, com DDI e DDD. Exemplo: 5511999999999.');
  return phone;
}

export function pairingCode(value: unknown): string {
  if (typeof value !== 'string') throw new Error('O WhatsApp não retornou um código de pareamento.');
  const code = value.replace(/[\s-]/g, '').toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(code)) throw new Error('O WhatsApp retornou um código de pareamento inválido. Tente novamente.');
  return code;
}

export function safeError(error: unknown, secrets: Iterable<string> = []): string {
  let message = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) if (secret) message = message.split(secret).join('[omitido]');
  return message
    .replace(/([?&](?:auth|token|key|phone)\s*=)[^&\s]+/gi, '$1[omitido]')
    .replace(/(Bearer\s+)[^\s]+/gi, '$1[omitido]')
    .replace(/(["']?(?:password|token|secret|creds|auth|qr|pairingCode|phoneNumber)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s;]+)/gi, '$1[omitido]')
    .replace(/\b\d{8,16}\b/g, '[omitido]')
    .replace(/[A-Za-z0-9_+/=-]{32,}/g, '[omitido]').slice(0, 500);
}

function jid(value: unknown): string | undefined {
  if (typeof value !== 'string') return;
  return normalizeRecipientId(value.includes('@') ? value : /^\d+$/.test(value) ? `${value}@s.whatsapp.net` : value);
}

/** Permission check mirrors the native sender, including PN/LID identities. */
export function assertGroupPermission(group: unknown, user: { id: string; lid?: string; phoneNumber?: string }): void {
  if (!group || typeof group !== 'object') throw new Error('Não consegui consultar esse grupo. Atualize os destinos.');
  const metadata = group as Record<string, unknown>;
  if (metadata.isCommunity || !Array.isArray(metadata.participants)) throw new Error('Esse destino não é um grupo disponível para envio.');
  const identities = new Set([user.id, user.lid, user.phoneNumber].map(jid).filter(Boolean));
  const member = metadata.participants.find(raw => {
    if (!raw || typeof raw !== 'object') return false;
    const person = raw as Record<string, unknown>;
    return [person.id, person.lid, person.phoneNumber].some(value => {
      const identity = jid(value); return identity !== undefined && identities.has(identity);
    });
  }) as Record<string, unknown> | undefined;
  if (!member) throw new Error('Você não participa mais desse grupo. Atualize os destinos.');
  if (metadata.announce && !member.admin && !member.isAdmin && !member.isSuperAdmin) throw new Error('Só administradores podem enviar nesse grupo. Escolha outro destino.');
}
