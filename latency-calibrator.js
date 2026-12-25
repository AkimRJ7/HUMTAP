/**
 * Detector de clics para calibrar la latencia total de HUMTAP.
 *
 * Recibe la captura cruda del micrófono y los instantes en los que se
 * programaron los clics. Busca la llegada de cada clic por el altavoz y
 * devuelve la mediana solo si hay detecciones suficientes y coherentes.
 * Si no los oye con confianza, no inventa ningún valor.
 */
(function (global) {
  "use strict";

  const MAX_DELAY_MS = 600;
  const MIN_DETECTIONS = 4;
  const MAX_SPREAD_MS = 60;

  function median(values) {
    if (!values.length) return null;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * Envolvente del tono de calibración (1900 Hz): demodulación I/Q con
   * media móvil de 3 ms. Así el detector escucha solo la banda del clic
   * y rechaza ruido grave, voces y zumbidos de fondo.
   */
  function buildEnvelope(samples, sampleRate) {
    const hop = Math.max(1, Math.round(sampleRate * 0.001));
    const windowSize = Math.max(1, Math.round(sampleRate * 0.003));
    const count = Math.max(0, Math.floor((samples.length - windowSize) / hop) + 1);
    const envelope = new Float32Array(count);
    const omega = (2 * Math.PI * 1900) / sampleRate;
    let sumI = 0;
    let sumQ = 0;
    for (let i = 0; i < windowSize && i < samples.length; i += 1) {
      sumI += samples[i] * Math.cos(omega * i);
      sumQ += samples[i] * Math.sin(omega * i);
    }
    for (let frame = 0; frame < count; frame += 1) {
      const start = frame * hop;
      if (frame > 0) {
        for (let i = 0; i < hop; i += 1) {
          const outIndex = start - hop + i;
          const inIndex = start + windowSize - hop + i;
          if (outIndex >= 0 && outIndex < samples.length) {
            sumI -= samples[outIndex] * Math.cos(omega * outIndex);
            sumQ -= samples[outIndex] * Math.sin(omega * outIndex);
          }
          if (inIndex >= 0 && inIndex < samples.length) {
            sumI += samples[inIndex] * Math.cos(omega * inIndex);
            sumQ += samples[inIndex] * Math.sin(omega * inIndex);
          }
        }
      }
      const meanI = sumI / windowSize;
      const meanQ = sumQ / windowSize;
      envelope[frame] = 2 * Math.sqrt(meanI * meanI + meanQ * meanQ);
    }
    return { envelope: envelope, hop: hop };
  }

  function analyzeCalibration(samples, sampleRate, clickOffsetsSec) {
    if (!samples || !samples.length || !sampleRate || !clickOffsetsSec || !clickOffsetsSec.length) {
      return { ok: false, reason: "sin-captura", detectionsMs: [] };
    }

    const built = buildEnvelope(samples, sampleRate);
    const envelope = built.envelope;
    const msPerFrame = (built.hop / sampleRate) * 1000;
    const frameAtMs = (ms) => Math.round(ms / msPerFrame);

    // Ruido de fondo: tramo anterior al primer clic programado.
    const firstClickMs = clickOffsetsSec[0] * 1000;
    const baselineEnd = Math.max(0, frameAtMs(firstClickMs - 40));
    const baselineValues = [];
    for (let i = 0; i < baselineEnd; i += 1) baselineValues.push(envelope[i]);
    const baseline = baselineValues.length ? median(baselineValues) : 0;

    const detectionsMs = [];

    clickOffsetsSec.forEach((offsetSec) => {
      const expectedMs = offsetSec * 1000;
      const startFrame = Math.max(0, frameAtMs(expectedMs));
      const endFrame = Math.min(envelope.length - 1, frameAtMs(expectedMs + MAX_DELAY_MS));
      if (endFrame <= startFrame) return;

      let peak = 0;
      for (let i = startFrame; i <= endFrame; i += 1) {
        if (envelope[i] > peak) peak = envelope[i];
      }

      // El clic debe destacar claramente sobre el ruido; si no, no cuenta.
      if (peak < Math.max(0.004, baseline * 6)) return;

      const threshold = Math.max(baseline * 5, baseline + (peak - baseline) * 0.18, 0.0025);
      let onsetFrame = -1;
      for (let i = startFrame; i <= endFrame - 2; i += 1) {
        if (envelope[i] > threshold && envelope[i + 1] > threshold && envelope[i + 2] > threshold) {
          onsetFrame = i;
          break;
        }
      }
      if (onsetFrame < 0) return;

      // Retrocedemos hasta donde la envolvente empieza a subir de verdad.
      const lowThreshold = Math.max(baseline * 3, threshold * 0.35);
      while (onsetFrame > startFrame && envelope[onsetFrame - 1] > lowThreshold) {
        onsetFrame -= 1;
      }

      detectionsMs.push(onsetFrame * msPerFrame - expectedMs);
    });

    if (detectionsMs.length < MIN_DETECTIONS) {
      return {
        ok: false,
        reason: "clics-no-oidos",
        detectionsMs: detectionsMs,
        baseline: baseline
      };
    }

    const center = median(detectionsMs);
    const deviations = detectionsMs.map((value) => Math.abs(value - center));
    const spread = Math.max.apply(null, detectionsMs) - Math.min.apply(null, detectionsMs);
    if (median(deviations) > 20 || spread > MAX_SPREAD_MS) {
      return {
        ok: false,
        reason: "detecciones-incoherentes",
        detectionsMs: detectionsMs,
        spreadMs: spread,
        baseline: baseline
      };
    }

    return {
      ok: true,
      latencyMs: Math.max(0, Math.min(500, Math.round(center / 5) * 5)),
      rawMedianMs: center,
      detectionsMs: detectionsMs,
      spreadMs: spread,
      baseline: baseline
    };
  }

  global.HUMTAPLatencyCalibrator = {
    analyzeCalibration: analyzeCalibration
  };
})(typeof window !== "undefined" ? window : globalThis);
