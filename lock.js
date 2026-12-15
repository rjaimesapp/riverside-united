// Encrypts the visitor copy of the data with the team PIN, so the public file is unreadable without it.
// shortcut: a 5-digit PIN keeps out casual visitors but can be guessed by a determined one with the file; use more digits if that matters.

export const toBase64 = bytes => btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
export const fromBase64 = text => Uint8Array.from(atob(text), c => c.charCodeAt());

async function keyFrom(pin, salt) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600_000 }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function lock(value, pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFrom(pin, salt), new TextEncoder().encode(JSON.stringify(value)));
  return { digits: pin.length, salt: toBase64(salt), iv: toBase64(iv), data: toBase64(new Uint8Array(bytes)) };
}

// Throws if the PIN is wrong.
export async function unlock(file, pin) {
  const key = await keyFrom(pin, fromBase64(file.salt));
  const bytes = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(file.iv) }, key, fromBase64(file.data));
  return JSON.parse(new TextDecoder().decode(bytes));
}
