/**
 * Grabador y reproductor multipista no destructivo para HUMTAP (Paso 3).
 *
 * Responsabilidades:
 * - Pedir el micrófono solo tras pulsar grabar/añadir capa, sin monitorización directa.
 * - Aplicar la corrección de latencia en milisegundos al punto de inicio de captura.
 * - Reproducir varias pistas separadas a la vez en un mismo instante programado de Web Audio:
 *   tanto una sola vez al sobregrabar como en bucle al escuchar el conjunto.
 */
(function (global) {
  "use strict";

  class HumtapAudioRecorder {
    constructor(audioContextProvider) {
      this.getAudioContext = audioContextProvider;
      this.workletLoadedCtx = null;

      this.stream = null;
      this.sourceNode = null;
      this.workletNode = null;
      this.silentSink = null;

      // Fuentes activas por id de pista (Map<trackId, { source, gain }>)
      this.activeTrackSources = new Map();
      this.calibrationClicks = [];
      this.calibrationReject = null;
    }

    /**
     * Pide permiso de micrófono y prepara el AudioWorklet antes de iniciar la cuenta.
     */
    async openMicrophone(callbacks) {
      if (!global.navigator || !global.navigator.mediaDevices || !global.navigator.mediaDevices.getUserMedia) {
        throw new Error("El micrófono requiere abrir HUMTAP en http://localhost o HTTPS.");
      }

      const audioCtx = await this.getAudioContext();
      if (!audioCtx.audioWorklet) {
        throw new Error("Este navegador no soporta AudioWorklet en este contexto.");
      }

      const stream = await global.navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        },
        video: false
      });

      this.stream = stream;
      const track = stream.getAudioTracks()[0];
      const settings = track && typeof track.getSettings === "function" ? track.getSettings() : {};

      if (this.workletLoadedCtx !== audioCtx) {
        await audioCtx.audioWorklet.addModule("capture-worklet.js");
        this.workletLoadedCtx = audioCtx;
      }

      this.sourceNode = audioCtx.createMediaStreamSource(stream);
      this.workletNode = new global.AudioWorkletNode(audioCtx, "humtap-capture-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [1]
      });

      // Silencio absoluto hacia los altavoces para evitar realimentación
      this.silentSink = audioCtx.createGain();
      this.silentSink.gain.value = 0;

      this.workletNode.port.onmessage = (event) => {
        const msg = event.data;
        if (!msg) {
          return;
        }
        if (msg.type === "meter" && callbacks && typeof callbacks.onMeter === "function") {
          callbacks.onMeter(msg);
        } else if (msg.type === "complete" && callbacks && typeof callbacks.onCaptureComplete === "function") {
          // Creamos el AudioBuffer a partir de una vista nueva sobre las muestras PCM recibidas
          const samples = msg.samples;
          const buffer = audioCtx.createBuffer(1, samples.length, audioCtx.sampleRate);
          buffer.copyToChannel(samples, 0);
          callbacks.onCaptureComplete(samples, buffer);
        }
      };

      this.sourceNode.connect(this.workletNode);
      this.workletNode.connect(this.silentSink);
      this.silentSink.connect(audioCtx.destination);

      return {
        settings: settings,
        baseLatency: typeof audioCtx.baseLatency === "number" ? audioCtx.baseLatency : null,
        outputLatency: typeof audioCtx.outputLatency === "number" ? audioCtx.outputLatency : null
      };
    }

    /**
     * Programa el inicio y la longitud exacta de la captura aplicando la corrección de latencia.
     *
     * Cómo se aplica la latencia sin acortar ni alargar la pista:
     * - `baseStartSample = Math.round(recordStartTime * sampleRate)` es el instante exacto del compás 1.
     * - `latencySamples = Math.round((latencyMs / 1000) * sampleRate)` convierte los ms a muestras.
     * - Si `latencyMs > 0` (la toma sonaba tarde), `effectiveStartSample` avanza hacia delante:
     *   descartamos esos milisegundos iniciales de retardo hardware y seguimos capturando
     *   exactamente `targetSamples`, de modo que la señal queda adelantada sin acortar la pista.
     * - Si `latencyMs < 0` (la toma sonaba pronto), `effectiveStartSample` retrocede hacia la cuenta
     *   de entrada y sigue capturando `targetSamples`, desplazando la señal hacia atrás.
     */
    armCapture(recordStartTime, durationSec, sampleRate, latencyMs) {
      if (!this.workletNode) {
        return;
      }

      const baseStartSample = Math.round(recordStartTime * sampleRate);
      const latencySamples = Math.round(((latencyMs || 0) / 1000) * sampleRate);
      const effectiveStartSample = Math.max(0, baseStartSample + latencySamples);
      const targetSamples = Math.round(durationSec * sampleRate);

      this.workletNode.port.postMessage({
        type: "arm",
        startSample: effectiveStartSample,
        targetSamples: targetSamples
      });
    }

    /**
     * Calibra la latencia total: programa clics en instantes conocidos,
     * captura su vuelta por altavoz y micrófono y analiza la llegada.
     * No aplica ningún valor si los clics no se oyen con confianza.
     */
    async calibrateLatency(onMeter) {
      const micInfo = await this.openMicrophone({
        onMeter: onMeter,
        onCaptureComplete: (samples) => {
          const audioCtx = this.calibrationAudioCtx;
          const offsets = this.calibrationOffsetsSec;
          const reject = this.calibrationReject;
          this.calibrationReject = null;
          this.calibrationClicks = [];
          this.closeMicrophone();
          if (!audioCtx || !offsets || !global.HUMTAPLatencyCalibrator) {
            if (reject) reject(new Error("No se pudo analizar la calibración."));
            return;
          }
          const result = global.HUMTAPLatencyCalibrator.analyzeCalibration(
            samples,
            audioCtx.sampleRate,
            offsets
          );
          result.micInfo = micInfo;
          if (this.calibrationResolve) this.calibrationResolve(result);
          this.calibrationResolve = null;
        }
      });

      const audioCtx = await this.getAudioContext();
      this.calibrationAudioCtx = audioCtx;
      const captureStartTime = audioCtx.currentTime + 0.25;
      const firstClickOffsetSec = 0.6;
      const clickSpacingSec = 0.65;
      const clickCount = 6;
      const captureDurationSec = firstClickOffsetSec + (clickCount - 1) * clickSpacingSec + 0.75;
      this.calibrationOffsetsSec = Array.from(
        { length: clickCount },
        (_, i) => firstClickOffsetSec + i * clickSpacingSec
      );

      const promise = new Promise((resolve, reject) => {
        this.calibrationResolve = resolve;
        this.calibrationReject = reject;
      });

      this.armCapture(captureStartTime, captureDurationSec, audioCtx.sampleRate, 0);

      this.calibrationOffsetsSec.forEach((offsetSec) => {
        const time = captureStartTime + offsetSec;
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(1900, time);
        gain.gain.setValueAtTime(0.0001, time);
        gain.gain.exponentialRampToValueAtTime(0.45, time + 0.002);
        gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(time);
        osc.stop(time + 0.06);
        this.calibrationClicks.push(osc);
      });

      return promise;
    }

    cancelCalibration() {
      this.calibrationClicks.forEach((osc) => {
        try { osc.stop(); osc.disconnect(); } catch (err) {}
      });
      this.calibrationClicks = [];
      const reject = this.calibrationReject;
      this.calibrationReject = null;
      this.calibrationResolve = null;
      this.closeMicrophone();
      if (reject) {
        const error = new Error("Calibración cancelada.");
        error.name = "CalibrationCancelled";
        reject(error);
      }
    }

    closeMicrophone() {
      if (this.workletNode) {
        try {
          this.workletNode.port.postMessage({ type: "cancel" });
          this.workletNode.port.onmessage = null;
          this.workletNode.disconnect();
        } catch (err) {
          // Ignorar si ya estaba desconectado
        }
        this.workletNode = null;
      }

      if (this.sourceNode) {
        try {
          this.sourceNode.disconnect();
        } catch (err) {
          // Ignorar
        }
        this.sourceNode = null;
      }

      if (this.silentSink) {
        try {
          this.silentSink.disconnect();
        } catch (err) {
          // Ignorar
        }
        this.silentSink = null;
      }

      if (this.stream) {
        this.stream.getTracks().forEach((track) => track.stop());
        this.stream = null;
      }
    }

    /**
     * Inicia la reproducción simultánea de una lista de pistas en `startTime`.
     * Si `loop` es true, todas giran en bucle sincronizado; si es false, suenan una pasada (sobregrabación).
     */
    async startTracksPlayback(tracks, startTime, loop) {
      this.stopAllPlayback();

      if (!tracks || tracks.length === 0) {
        return;
      }

      const audioCtx = await this.getAudioContext();

      tracks.forEach((track) => {
        if (!track.audioBuffer && track.samples && track.sampleRate) {
          const buf = audioCtx.createBuffer(1, track.samples.length, track.sampleRate);
          buf.copyToChannel(track.samples, 0);
          track.audioBuffer = buf;
        }

        const source = audioCtx.createBufferSource();
        const gain = audioCtx.createGain();

        source.buffer = track.audioBuffer;
        source.loop = Boolean(loop);
        if (loop) {
          source.loopStart = 0;
          source.loopEnd = track.audioBuffer.duration;
        }
        gain.gain.value = 1;

        source.connect(gain);
        gain.connect(audioCtx.destination);

        source.start(startTime);

        this.activeTrackSources.set(track.id, { source: source, gain: gain });
      });
    }

    /**
     * Detiene solo una pista en reproducción sin interrumpir el resto del bucle.
     */
    stopSingleTrackPlayback(trackId) {
      const entry = this.activeTrackSources.get(trackId);
      if (!entry) {
        return;
      }

      try {
        entry.source.stop();
        entry.source.disconnect();
      } catch (err) {
        // Ignorar
      }
      try {
        entry.gain.disconnect();
      } catch (err) {
        // Ignorar
      }

      this.activeTrackSources.delete(trackId);
    }

    /**
     * Detiene todas las pistas que estén sonando.
     */
    stopAllPlayback() {
      this.activeTrackSources.forEach((entry) => {
        try {
          entry.source.stop();
          entry.source.disconnect();
        } catch (err) {
          // Ignorar
        }
        try {
          entry.gain.disconnect();
        } catch (err) {
          // Ignorar
        }
      });
      this.activeTrackSources.clear();
    }
  }

  global.HUMTAPAudioRecorder = HumtapAudioRecorder;
})(window);
