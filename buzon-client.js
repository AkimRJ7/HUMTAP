/**
 * Cliente del buzón HUMTAP en el móvil (paso 2).
 *
 * Emparejamiento sin cuentas: el receptor del DAW genera un código
 * (JSON en base64url) con la dirección del relay, el buzón, un token de
 * emisor y su clave pública. HUMTAP lo guarda en localStorage y, al pulsar
 * «Al DAW» (en inglés, «To DAW»), cifra el ZIP de sesión para esa clave (ECDH P-256 + HKDF +
 * AES-GCM, sobre HTB1) y lo deja en el buzón. El relay solo ve bytes
 * cifrados; la clave privada nunca sale del DAW.
 */
(function (global) {
  "use strict";

  const STORAGE_KEY = "humtap-buzon-pairing";
  const MAGIC = [0x48, 0x54, 0x42, 0x31]; // "HTB1"
  const INFO = new TextEncoder().encode("HUMTAP-BUZON-V1");

  function bytesToBase64(bytes) {
    let s = "";
    for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }

  function base64ToBytes(text) {
    const s = atob(text);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i += 1) out[i] = s.charCodeAt(i);
    return out;
  }

  function base64UrlToText(code) {
    const b64 = code.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return new TextDecoder().decode(base64ToBytes(padded));
  }

  function validatePairing(data) {
    if (!data || typeof data !== "object") return null;
    if (data.v !== 1) return null;
    if (typeof data.relayUrl !== "string" || !/^https?:\/\//.test(data.relayUrl)) return null;
    if (typeof data.mailboxId !== "string" || !data.mailboxId) return null;
    if (typeof data.senderToken !== "string" || !data.senderToken) return null;
    const key = data.receiverPublicKeyJwk;
    if (!key || key.kty !== "EC" || key.crv !== "P-256" || !key.x || !key.y) return null;
    return {
      v: 1,
      relayUrl: data.relayUrl.replace(/\/+$/, ""),
      mailboxId: data.mailboxId,
      senderToken: data.senderToken,
      receiverPublicKeyJwk: key
    };
  }

  /** Acepta el código de emparejamiento en base64url o el JSON tal cual. */
  function parsePairingCode(text) {
    const clean = String(text || "").trim();
    if (!clean) return null;
    try {
      return validatePairing(JSON.parse(clean));
    } catch (err) {
      try {
        return validatePairing(JSON.parse(base64UrlToText(clean)));
      } catch (err2) {
        return null;
      }
    }
  }

  function loadPairing() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      return raw ? validatePairing(JSON.parse(raw)) : null;
    } catch (err) {
      return null;
    }
  }

  function savePairing(pairing) {
    global.localStorage.setItem(STORAGE_KEY, JSON.stringify(pairing));
  }

  function clearPairing() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (err) {}
  }

  async function deriveAesKey(privateKey, publicJwk, salt) {
    const subtle = global.crypto.subtle;
    const publicKey = await subtle.importKey(
      "jwk",
      publicJwk,
      { name: "ECDH", namedCurve: "P-256" },
      false,
      []
    );
    const secret = await subtle.deriveBits(
      { name: "ECDH", public: publicKey },
      privateKey,
      256
    );
    const hkdf = await subtle.importKey("raw", secret, "HKDF", false, ["deriveKey"]);
    return subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: salt, info: INFO },
      hkdf,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"]
    );
  }

  /** Cifra el ZIP de sesión para el receptor emparejado (sobre HTB1). */
  async function encryptPackage(zipBytes, receiverPublicKeyJwk) {
    const subtle = global.crypto.subtle;
    const ephemeral = await subtle.generateKey(
      { name: "ECDH", namedCurve: "P-256" },
      true,
      ["deriveBits"]
    );
    const salt = global.crypto.getRandomValues(new Uint8Array(16));
    const iv = global.crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveAesKey(ephemeral.privateKey, receiverPublicKeyJwk, salt);
    const cipher = new Uint8Array(
      await subtle.encrypt({ name: "AES-GCM", iv: iv }, key, zipBytes)
    );
    const header = new TextEncoder().encode(
      JSON.stringify({
        v: 1,
        epk: await subtle.exportKey("jwk", ephemeral.publicKey),
        salt: bytesToBase64(salt),
        iv: bytesToBase64(iv)
      })
    );
    const envelope = new Uint8Array(8 + header.length + cipher.length);
    envelope.set(MAGIC, 0);
    new DataView(envelope.buffer).setUint32(4, header.length, false);
    envelope.set(header, 8);
    envelope.set(cipher, 8 + header.length);
    return envelope;
  }

  /**
   * Cifra y deja el paquete en el buzón. Resuelve con el id del paquete;
   * rechaza con error.status si el relay responde mal (401 = emparejamiento
   * caducado/revocado) o sin status si no hay red.
   */
  async function sendToStudio(pairing, zipBytes) {
    const envelope = await encryptPackage(zipBytes, pairing.receiverPublicKeyJwk);
    const packageId = Array.from(global.crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    const url =
      pairing.relayUrl +
      "/v1/mailboxes/" +
      encodeURIComponent(pairing.mailboxId) +
      "/packages/" +
      packageId;
    const response = await global.fetch(url, {
      method: "PUT",
      headers: {
        Authorization: "Bearer " + pairing.senderToken,
        "Content-Type": "application/octet-stream"
      },
      body: envelope
    });
    if (!response.ok) {
      const error = new Error("El buzón respondió " + response.status + ".");
      error.status = response.status;
      throw error;
    }
    return { packageId: packageId, encryptedBytes: envelope.length };
  }

  // Relay por defecto para canjear el código corto: el móvil aún no conoce
  // el buzón, así que pregunta al relay de HUMTAP. El payload devuelto trae
  // ya la dirección definitiva dentro del código largo.
  const DEFAULT_RELAY_URL = "https://humtap-buzon.akimrj7.workers.dev";

  /**
   * Canjea un código de 6 dígitos por el emparejamiento completo.
   * Reintenta unas veces porque el almacén del relay puede tardar unos
   * segundos en enseñar un código recién generado.
   */
  async function redeemShortCode(code) {
    const limpio = String(code || "").replace(/\D/g, "");
    if (!/^\d{6}$/.test(limpio)) return null;
    for (let intento = 0; intento < 4; intento += 1) {
      const response = await global.fetch(DEFAULT_RELAY_URL + "/v1/pairing/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: limpio })
      });
      if (response.ok) {
        const datos = await response.json();
        return parsePairingCode(datos.payload || "");
      }
      if (response.status !== 404 || intento === 3) {
        const error = new Error("Código no válido o caducado.");
        error.status = response.status;
        throw error;
      }
      await new Promise((resolve) => global.setTimeout(resolve, 4000));
    }
    return null;
  }

  global.HUMTAPBuzon = {
    redeemShortCode: redeemShortCode,
    parsePairingCode: parsePairingCode,
    loadPairing: loadPairing,
    savePairing: savePairing,
    clearPairing: clearPairing,
    encryptPackage: encryptPackage,
    sendToStudio: sendToStudio
  };
})(window);
