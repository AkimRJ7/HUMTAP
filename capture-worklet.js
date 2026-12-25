/**
 * Procesador AudioWorklet para HUMTAP (Paso 3).
 *
 * Responsabilidades:
 * 1. Convertir la entrada a mono de forma determinista:
 *    - Si llega 1 canal, toma ese canal directamente.
 *    - Si llegan 2 o más canales (ej. interfaz estéreo), promedia todos los canales
 *      (`suma / numCanales`) en cada muestra para no perder señal de L o R ni saturar.
 * 2. Medir nivel RMS/pico y amplitud visual en tiempo real sin enviarlo a los altavoces.
 * 3. Capturar exactamente `targetSamples` muestras desde `effectiveStartSample`
 *    (que incluye la corrección de latencia en muestras).
 */
class HumtapCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    this.isArmed = false;
    this.startSample = 0;
    this.targetSamples = 0;
    this.capturedSamples = 0;
    this.buffer = null;

    // Acumuladores para enviar medidor y onda en vivo cada ~512 muestras
    this.meterFrames = 0;
    this.meterSumSq = 0;
    this.meterPeak = 0;
    this.waveMin = 0;
    this.waveMax = 0;
    this.meterIntervalFrames = 512;

    this.port.onmessage = (event) => {
      const data = event.data;
      if (!data) {
        return;
      }

      if (data.type === "arm") {
        this.startSample = data.startSample;
        this.targetSamples = data.targetSamples;
        this.capturedSamples = 0;
        this.buffer = new Float32Array(this.targetSamples);
        this.isArmed = true;
      } else if (data.type === "cancel") {
        this.isArmed = false;
        this.buffer = null;
        this.capturedSamples = 0;
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    const numChannels = input ? input.length : 0;
    const firstChannel = numChannels > 0 ? input[0] : null;
    const blockFrames = firstChannel ? firstChannel.length : 128;

    // Mezclamos a mono de forma consistente en un único bloque temporal si hay >1 canal
    let monoBlock = firstChannel;
    if (numChannels > 1 && firstChannel) {
      monoBlock = new Float32Array(blockFrames);
      const invChannels = 1 / numChannels;
      for (let i = 0; i < blockFrames; i += 1) {
        let sum = 0;
        for (let ch = 0; ch < numChannels; ch += 1) {
          sum += input[ch][i];
        }
        monoBlock[i] = sum * invChannels;
      }
    }

    // 1. Medición continua de nivel y onda en vivo (durante cuenta y grabación)
    if (monoBlock) {
      for (let i = 0; i < blockFrames; i += 1) {
        const sample = monoBlock[i];
        const abs = sample < 0 ? -sample : sample;

        this.meterSumSq += sample * sample;
        if (abs > this.meterPeak) {
          this.meterPeak = abs;
        }
        if (sample < this.waveMin) {
          this.waveMin = sample;
        }
        if (sample > this.waveMax) {
          this.waveMax = sample;
        }
      }
    }

    this.meterFrames += blockFrames;
    if (this.meterFrames >= this.meterIntervalFrames) {
      const rms = Math.sqrt(this.meterSumSq / this.meterFrames);
      this.port.postMessage({
        type: "meter",
        rms: rms,
        peak: this.meterPeak,
        min: this.waveMin,
        max: this.waveMax
      });

      this.meterFrames = 0;
      this.meterSumSq = 0;
      this.meterPeak = 0;
      this.waveMin = 0;
      this.waveMax = 0;
    }

    // 2. Captura PCM exacta: empieza en `startSample` (ya desplazado por la latencia)
    // y termina exactamente cuando se completan `targetSamples` (16 tiempos).
    if (this.isArmed && this.buffer) {
      const blockStartSample = currentFrame;
      const blockEndSample = blockStartSample + blockFrames;

      if (blockEndSample > this.startSample && this.capturedSamples < this.targetSamples) {
        const offsetInBlock = Math.max(0, this.startSample - blockStartSample);
        const available = blockFrames - offsetInBlock;
        const remaining = this.targetSamples - this.capturedSamples;
        const count = Math.min(available, remaining);

        if (monoBlock) {
          this.buffer.set(
            monoBlock.subarray(offsetInBlock, offsetInBlock + count),
            this.capturedSamples
          );
        }
        this.capturedSamples += count;

        if (this.capturedSamples >= this.targetSamples) {
          const finished = this.buffer;
          this.isArmed = false;
          this.buffer = null;
          this.port.postMessage(
            { type: "complete", samples: finished },
            [finished.buffer]
          );
        }
      }
    }

    return true;
  }
}

registerProcessor("humtap-capture-processor", HumtapCaptureProcessor);
