/**
 * Mini editor interno de pistas en memoria para HUMTAP (Paso 3).
 *
 * Reglas de este modelo:
 * - Cada pista se guarda por separado con sus muestras PCM mono y su AudioBuffer.
 * - Nunca se mezclan ni se modifican de forma destructiva al grabar capas nuevas.
 * - Permite hasta 8 pistas, borrar una pista concreta, deshacer la última y reemplazar la última.
 */
(function (global) {
  "use strict";

  const MAX_TRACKS = 8;

  class HumtapTrackStore {
    constructor() {
      this.tracks = [];
      this.nextTrackNumber = 1;
    }

    getAll() {
      return this.tracks;
    }

    getCount() {
      return this.tracks.length;
    }

    isEmpty() {
      return this.tracks.length === 0;
    }

    isFull() {
      return this.tracks.length >= MAX_TRACKS;
    }

    getMaxTracks() {
      return MAX_TRACKS;
    }

    getNextTrackNumber() {
      return this.nextTrackNumber;
    }

    /**
     * Restaura las pistas guardadas en IndexedDB manteniendo su id, nombre y PCM mono.
     */
    restoreTracks(savedTracks, nextTrackNumber) {
      this.tracks = [];
      let maxId = 0;

      (savedTracks || []).slice(0, MAX_TRACKS).forEach((item) => {
        if (!item || !item.samples || !item.sampleRate) {
          return;
        }
        const samples =
          item.samples instanceof Float32Array ? item.samples : new Float32Array(item.samples);
        const durationSec =
          typeof item.durationSec === "number" && item.durationSec > 0
            ? item.durationSec
            : samples.length / item.sampleRate;

        let audioBuffer = null;
        if (typeof global.AudioBuffer === "function") {
          try {
            audioBuffer = new global.AudioBuffer({
              length: samples.length,
              numberOfChannels: 1,
              sampleRate: item.sampleRate
            });
            audioBuffer.copyToChannel(samples, 0);
          } catch (err) {
            audioBuffer = null;
          }
        }

        const id = Number(item.id) || maxId + 1;
        if (id > maxId) {
          maxId = id;
        }

        this.tracks.push({
          id: id,
          name: item.name || "Pista " + id,
          samples: samples,
          sampleRate: item.sampleRate,
          durationSec: durationSec,
          audioBuffer: audioBuffer
        });
      });

      this.nextTrackNumber =
        typeof nextTrackNumber === "number" && nextTrackNumber > maxId
          ? nextTrackNumber
          : maxId + 1;
    }

    getMasterDuration() {
      if (this.tracks.length === 0) {
        return null;
      }
      return this.tracks[0].durationSec;
    }

    /**
     * Añade una nueva pista al final si no se ha alcanzado el límite de 8.
     */
    addTrack(samples, audioBuffer) {
      if (this.isFull()) {
        throw new Error("Se alcanzó el máximo de " + MAX_TRACKS + " pistas.");
      }

      const track = {
        id: this.nextTrackNumber,
        name: "Pista " + this.nextTrackNumber,
        samples: samples,
        sampleRate: audioBuffer.sampleRate,
        durationSec: audioBuffer.duration,
        audioBuffer: audioBuffer
      };

      this.nextTrackNumber += 1;
      this.tracks.push(track);
      return track;
    }

    /**
     * Reemplaza únicamente la última pista conservando su posición y nombre.
     * Solo se llama cuando la nueva toma termina por completo.
     */
    replaceLastTrack(samples, audioBuffer) {
      if (this.tracks.length === 0) {
        return this.addTrack(samples, audioBuffer);
      }

      const lastIndex = this.tracks.length - 1;
      const previous = this.tracks[lastIndex];
      const updated = {
        id: previous.id,
        name: previous.name,
        samples: samples,
        sampleRate: audioBuffer.sampleRate,
        durationSec: audioBuffer.duration,
        audioBuffer: audioBuffer
      };

      this.tracks[lastIndex] = updated;
      return updated;
    }

    /**
     * Elimina solo la última pista añadida (Deshacer última pista).
     */
    undoLastTrack() {
      if (this.tracks.length === 0) {
        return null;
      }
      const removed = this.tracks.pop();
      if (this.tracks.length === 0) {
        this.nextTrackNumber = 1;
      }
      return removed;
    }

    /**
     * Elimina una pista concreta por su `id` sin tocar las demás.
     */
    removeTrackById(trackId) {
      const index = this.tracks.findIndex((t) => t.id === trackId);
      if (index === -1) {
        return null;
      }
      const [removed] = this.tracks.splice(index, 1);
      if (this.tracks.length === 0) {
        this.nextTrackNumber = 1;
      }
      return removed;
    }

    clearAll() {
      this.tracks = [];
      this.nextTrackNumber = 1;
    }

    /**
     * Calcula una envolvente visual combinada de todas las pistas guardadas (solo lectura).
     * Las pistas originales en `this.tracks` permanecen separadas e intactas.
     */
    buildVisualSumPeaks(columnsCount) {
      if (this.tracks.length === 0) {
        return null;
      }

      const peaks = new Array(columnsCount);
      const minLength = Math.min(...this.tracks.map((t) => t.samples.length));
      if (minLength <= 0) {
        return null;
      }

      const step = minLength / columnsCount;
      // Escala visual suave para que al sumar varias pistas la onda siga siendo legible
      const visualScale = 1 / Math.sqrt(this.tracks.length);

      for (let col = 0; col < columnsCount; col += 1) {
        const start = Math.floor(col * step);
        const end = Math.min(minLength, Math.floor((col + 1) * step));
        const stride = Math.max(1, Math.floor((end - start) / 48));

        let min = 0;
        let max = 0;

        for (let i = start; i < end; i += stride) {
          let sum = 0;
          for (let t = 0; t < this.tracks.length; t += 1) {
            sum += this.tracks[t].samples[i];
          }
          const scaled = Math.max(-1, Math.min(1, sum * visualScale));
          if (scaled < min) min = scaled;
          if (scaled > max) max = scaled;
        }

        peaks[col] = { min: min, max: max };
      }

      return peaks;
    }
  }

  global.HUMTAPTrackStore = HumtapTrackStore;
})(window);
