/**
 * Exportación local a WAV PCM 16-bit mono y empaquetado ZIP sin compresión para HUMTAP (Paso 4).
 *
 * Todo ocurre en el dispositivo:
 * - Cada pista se exporta desde sus muestras PCM guardadas, sin mezcla ni cambio de nivel.
 * - La mezcla suma todas las pistas a ganancia unitaria; solo si el pico supera 0,99 se atenúa
 *   hasta ~0,89 (-1 dBFS) para evitar recorte digital al pasar a 16 bits.
 * - Todos los WAV comparten exactamente la misma frecuencia de muestreo, duración y muestra inicial.
 * - El ZIP usa método "store" (0) y CRC32 IEEE 802.3 estándar, sin dependencias externas.
 */
(function (global) {
  "use strict";

  const MIX_CLIP_THRESHOLD = 0.99;
  const MIX_SAFE_PEAK = 0.89; // ~ -1 dBFS

  // Tabla CRC32 precalculada (polinomio estándar 0xEDB88320)
  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i += 1) {
      let c = i;
      for (let k = 0; k < 8; k += 1) {
        c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function computeCrc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i += 1) {
      crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function writeAscii(view, offset, text) {
    for (let i = 0; i < text.length; i += 1) {
      view.setUint8(offset + i, text.charCodeAt(i));
    }
  }

  /**
   * Codifica un Float32Array mono en un archivo WAV PCM de 16 bits con longitud fija `sampleCount`.
   */
  function encodeMonoWav16(samples, sampleRate, sampleCount) {
    const dataByteLength = sampleCount * 2;
    const buffer = new ArrayBuffer(44 + dataByteLength);
    const view = new DataView(buffer);

    // Cabecera RIFF / WAVE estándar
    writeAscii(view, 0, "RIFF");
    view.setUint32(4, 36 + dataByteLength, true);
    writeAscii(view, 8, "WAVE");

    // Subchunk "fmt " (PCM 16 bits, 1 canal)
    writeAscii(view, 12, "fmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM sin compresión
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true); // ByteRate = sampleRate * 1 * 2
    view.setUint16(32, 2, true); // BlockAlign = 1 * 2
    view.setUint16(34, 16, true); // BitsPerSample = 16

    // Subchunk "data"
    writeAscii(view, 36, "data");
    view.setUint32(40, dataByteLength, true);

    const copyCount = Math.min(sampleCount, samples.length);
    let byteOffset = 44;

    for (let i = 0; i < copyCount; i += 1) {
      let s = samples[i];
      if (s > 1) s = 1;
      else if (s < -1) s = -1;

      const intSample = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
      view.setInt16(byteOffset, Math.max(-32768, Math.min(32767, intSample)), true);
      byteOffset += 2;
    }

    // Si por cualquier motivo faltara alguna muestra al final, rellenamos con silencio (0)
    for (let i = copyCount; i < sampleCount; i += 1) {
      view.setInt16(byteOffset, 0, true);
      byteOffset += 2;
    }

    return new Uint8Array(buffer);
  }

  /**
   * Construye la mezcla sumando todas las pistas a ganancia unitaria.
   * Si el pico supera 0,99, aplica solo a la mezcla la atenuación necesaria para dejarlo en ~0,89.
   */
  function buildMixSamples(tracks, sampleCount) {
    const mix = new Float32Array(sampleCount);

    for (let t = 0; t < tracks.length; t += 1) {
      const src = tracks[t].samples;
      const len = Math.min(sampleCount, src.length);
      for (let i = 0; i < len; i += 1) {
        mix[i] += src[i];
      }
    }

    let peak = 0;
    for (let i = 0; i < sampleCount; i += 1) {
      const abs = mix[i] < 0 ? -mix[i] : mix[i];
      if (abs > peak) {
        peak = abs;
      }
    }

    if (peak > MIX_CLIP_THRESHOLD) {
      const gain = MIX_SAFE_PEAK / peak;
      const attenuationDb = Math.abs(20 * Math.log10(gain));
      for (let i = 0; i < sampleCount; i += 1) {
        mix[i] *= gain;
      }
      return {
        samples: mix,
        protectedMix: true,
        attenuationDb: attenuationDb,
        originalPeak: peak,
        finalPeak: MIX_SAFE_PEAK
      };
    }

    return {
      samples: mix,
      protectedMix: false,
      attenuationDb: 0,
      originalPeak: peak,
      finalPeak: peak
    };
  }

  /**
   * Empaqueta una lista de `{ name, data: Uint8Array }` en un ZIP válido (método store = 0).
   */
  function createStoreZip(entries, dateObj) {
    const now = dateObj || new Date();
    const dosTime =
      ((now.getHours() & 0x1f) << 11) |
      ((now.getMinutes() & 0x3f) << 5) |
      ((now.getSeconds() >> 1) & 0x1f);
    const dosDate =
      (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
      (((now.getMonth() + 1) & 0x0f) << 5) |
      (now.getDate() & 0x1f);

    const encoder = new TextEncoder();
    const prepared = [];
    let localSectionSize = 0;
    let centralDirSize = 0;

    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const nameBytes = encoder.encode(entry.name);
      const dataBytes = entry.data;
      const crc = computeCrc32(dataBytes);
      const localOffset = localSectionSize;

      localSectionSize += 30 + nameBytes.length + dataBytes.length;
      centralDirSize += 46 + nameBytes.length;

      prepared.push({
        nameBytes: nameBytes,
        dataBytes: dataBytes,
        crc: crc,
        localOffset: localOffset
      });
    }

    const totalSize = localSectionSize + centralDirSize + 22;
    const out = new Uint8Array(totalSize);
    const view = new DataView(out.buffer);
    let cursor = 0;

    // 1. Cabeceras locales + contenido WAV sin comprimir
    for (let i = 0; i < prepared.length; i += 1) {
      const item = prepared[i];
      view.setUint32(cursor, 0x04034b50, true); // Local file header signature
      view.setUint16(cursor + 4, 20, true);     // Version needed (2.0)
      view.setUint16(cursor + 6, 0x0800, true); // Flag UTF-8
      view.setUint16(cursor + 8, 0, true);      // Método 0 = store
      view.setUint16(cursor + 10, dosTime, true);
      view.setUint16(cursor + 12, dosDate, true);
      view.setUint32(cursor + 14, item.crc, true);
      view.setUint32(cursor + 18, item.dataBytes.length, true);
      view.setUint32(cursor + 22, item.dataBytes.length, true);
      view.setUint16(cursor + 26, item.nameBytes.length, true);
      view.setUint16(cursor + 28, 0, true);
      cursor += 30;

      out.set(item.nameBytes, cursor);
      cursor += item.nameBytes.length;

      out.set(item.dataBytes, cursor);
      cursor += item.dataBytes.length;
    }

    const centralDirOffset = cursor;

    // 2. Directorio central
    for (let i = 0; i < prepared.length; i += 1) {
      const item = prepared[i];
      view.setUint32(cursor, 0x02014b50, true); // Central file header signature
      view.setUint16(cursor + 4, 20, true);     // Version made by
      view.setUint16(cursor + 6, 20, true);     // Version needed
      view.setUint16(cursor + 8, 0x0800, true); // Flag UTF-8
      view.setUint16(cursor + 10, 0, true);     // Método 0 = store
      view.setUint16(cursor + 12, dosTime, true);
      view.setUint16(cursor + 14, dosDate, true);
      view.setUint32(cursor + 16, item.crc, true);
      view.setUint32(cursor + 20, item.dataBytes.length, true);
      view.setUint32(cursor + 24, item.dataBytes.length, true);
      view.setUint16(cursor + 28, item.nameBytes.length, true);
      view.setUint16(cursor + 30, 0, true);     // Extra len
      view.setUint16(cursor + 32, 0, true);     // Comment len
      view.setUint16(cursor + 34, 0, true);     // Disk start
      view.setUint16(cursor + 36, 0, true);     // Internal attrs
      view.setUint32(cursor + 38, 0, true);     // External attrs
      view.setUint32(cursor + 42, item.localOffset, true);
      cursor += 46;

      out.set(item.nameBytes, cursor);
      cursor += item.nameBytes.length;
    }

    // 3. Fin del directorio central (EOCD)
    view.setUint32(cursor, 0x06054b50, true);
    view.setUint16(cursor + 4, 0, true);
    view.setUint16(cursor + 6, 0, true);
    view.setUint16(cursor + 8, prepared.length, true);
    view.setUint16(cursor + 10, prepared.length, true);
    view.setUint32(cursor + 12, centralDirSize, true);
    view.setUint32(cursor + 16, centralDirOffset, true);
    view.setUint16(cursor + 20, 0, true);

    return out;
  }

  function formatZipFilename(bpm, barsCount, dateObj) {
    const d = dateObj || new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const datePart = d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
    const timePart = pad(d.getHours()) + pad(d.getMinutes());
    return "HUMTAP_" + datePart + "_" + timePart + "_" + Math.round(bpm) + "BPM_" + barsCount + "compases.zip";
  }

  /**
   * Construye el paquete ZIP completo en memoria con mezcla.wav y pista-N.wav.
   */
  function buildSessionZipPackage(tracks, bpm, barsCount, dateObj, signatureLabel) {
    if (!tracks || tracks.length === 0) {
      throw new Error("No hay pistas grabadas para exportar.");
    }

    const referenceTrack = tracks[0];
    const sampleRate = referenceTrack.sampleRate;
    const sampleCount = referenceTrack.samples.length;
    if (!sampleRate || !sampleCount) {
      throw new Error("Las pistas no tienen muestras válidas para exportar.");
    }

    const mixResult = buildMixSamples(tracks, sampleCount);
    const entries = [
      {
        name: "mezcla.wav",
        data: encodeMonoWav16(mixResult.samples, sampleRate, sampleCount)
      }
    ];

    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      entries.push({
        name: "pista-" + track.id + ".wav",
        data: encodeMonoWav16(track.samples, sampleRate, sampleCount)
      });
    }

    const now = dateObj || new Date();
    // Metadatos de la sesión para el receptor del DAW (bandeja con BPM y
    // compás). Va solo dentro del ZIP; al compartir WAV sueltos no viaja.
    const sesion = {
      app: "HUMTAP",
      version: 1,
      fecha: now.toISOString(),
      bpm: Math.round(bpm),
      compas: signatureLabel || "4/4",
      compases: barsCount || 4,
      pistas: tracks.length,
      sampleRate: sampleRate
    };
    const zipEntries = entries.concat([{
      name: "sesion.json",
      data: new TextEncoder().encode(JSON.stringify(sesion, null, 2))
    }]);
    const zipBytes = createStoreZip(zipEntries, now);
    const fileName = formatZipFilename(bpm, barsCount || 4, now);

    return {
      fileName: fileName,
      zipBytes: zipBytes,
      // Las mismas entradas WAV que van dentro del ZIP (mezcla + pistas), expuestas
      // para poder enviarlas sueltas sin volver a codificar ni perder alineación.
      entries: entries,
      trackCount: tracks.length,
      sampleRate: sampleRate,
      sampleCount: sampleCount,
      protectedMix: mixResult.protectedMix,
      attenuationDb: mixResult.attenuationDb,
      originalPeak: mixResult.originalPeak,
      finalPeak: mixResult.finalPeak
    };
  }

  function triggerZipDownload(pkg) {
    const blob = new Blob([pkg.zipBytes], { type: "application/zip" });
    const url = global.URL.createObjectURL(blob);
    const link = global.document.createElement("a");
    link.href = url;
    link.download = pkg.fileName;
    link.style.display = "none";

    global.document.body.appendChild(link);
    link.click();
    global.document.body.removeChild(link);

    global.setTimeout(() => {
      global.URL.revokeObjectURL(url);
    }, 1500);
  }

  global.HUMTAPWavExporter = {
    encodeMonoWav16: encodeMonoWav16,
    buildMixSamples: buildMixSamples,
    createStoreZip: createStoreZip,
    buildSessionZipPackage: buildSessionZipPackage,
    triggerZipDownload: triggerZipDownload
  };
})(window);
