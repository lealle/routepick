/**
 * 저장 시도 하나를 구분하는 UUID(v4). 새 일정을 저장할 때 Idempotency-Key 헤더로 보냅니다.
 * randomUUID는 HTTPS와 localhost에서만 있습니다. 같은 공유기의 http://192.168.x.x 같은 주소에서는 getRandomValues로 만듭니다.
 */
export function newSaveKey(source = globalThis.crypto) {
  if (source.randomUUID) return source.randomUUID();
  const bytes = source.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}
