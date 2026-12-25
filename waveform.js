/**
 * Lienzo de forma de onda grande para HUMTAP (Paso 3).
 *
 * Muestra:
 * - En reposo sin pistas: una línea tenue limpia.
 * - Durante cuenta o grabación: la entrada del micrófono en tiempo real.
 * - Con pistas guardadas: la suma visual no destructiva de todas las pistas
 *   con una línea de reproducción que recorre los 4 compases en bucle.
 */
(function (global) {
  "use strict";

  class HumtapWaveformView {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");

      this.width = 320;
      this.height = 92;
      this.dpr = global.devicePixelRatio || 1;

      this.liveColumns = 64;
      this.liveData = [];

      this.takeColumns = 64;
      this.summedPeaks = null;
      this.playheadProgress = null;

      this.mode = "idle"; // "idle" | "countin" | "recording" | "tracks"

      this.resize();
      global.addEventListener("resize", () => this.resize());
      this.draw();
    }

    getTakeColumnsCount() {
      return this.takeColumns;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) {
        return;
      }
      this.dpr = global.devicePixelRatio || 1;
      this.width = rect.width;
      this.height = rect.height;

      this.canvas.width = Math.round(rect.width * this.dpr);
      this.canvas.height = Math.round(rect.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.draw();
    }

    resetToIdle() {
      this.mode = "idle";
      this.liveData = [];
      this.summedPeaks = null;
      this.playheadProgress = null;
      this.draw();
    }

    startLive(phase) {
      if (this.mode !== "countin" && this.mode !== "recording") {
        this.liveData = [];
      }
      this.mode = phase === "recording" ? "recording" : "countin";
      this.playheadProgress = null;
      this.draw();
    }

    setLivePhase(phase) {
      this.mode = phase === "recording" ? "recording" : "countin";
      this.draw();
    }

    pushLiveSlice(minSample, maxSample) {
      if (this.mode !== "countin" && this.mode !== "recording") {
        return;
      }
      this.liveData.push({ min: minSample, max: maxSample });
      if (this.liveData.length > this.liveColumns) {
        this.liveData.shift();
      }
      this.draw();
    }

    /**
     * Dibuja la envolvente visual combinada de las pistas guardadas (sin modificar los PCM originales).
     */
    setSummedPeaks(peaks) {
      if (!peaks || peaks.length === 0) {
        this.resetToIdle();
        return;
      }
      this.summedPeaks = peaks;
      this.mode = "tracks";
      this.playheadProgress = null;
      this.draw();
    }

    setPlayhead(progress) {
      this.playheadProgress = progress;
      this.draw();
    }

    draw() {
      const ctx = this.ctx;
      const w = this.width;
      const h = this.height;
      const midY = h / 2;

      ctx.clearRect(0, 0, w, h);

      // Línea central muy sutil en reposo; en panel con pistas queda limpia detrás de las barras
      if (this.mode === "idle") {
        ctx.strokeStyle = "#222938";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, midY);
        ctx.lineTo(w, midY);
        ctx.stroke();
        return;
      }

      if (this.mode === "countin" || this.mode === "recording") {
        const color = this.mode === "recording" ? "#ef4444" : "#f59e0b";
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.lineCap = "round";

        const colWidth = w / this.liveColumns;
        const startX = w - this.liveData.length * colWidth;
        const maxAmp = h * 0.44;
        const boost = (val) => Math.sign(val) * Math.pow(Math.min(1, Math.abs(val) * 1.45), 0.72);

        ctx.beginPath();
        for (let i = 0; i < this.liveData.length; i += 1) {
          const item = this.liveData[i];
          const x = startX + i * colWidth + colWidth * 0.5;
          const yTop = midY - Math.max(0.03, boost(item.max)) * maxAmp;
          const yBot = midY - Math.min(-0.03, boost(item.min)) * maxAmp;
          ctx.moveTo(x, yTop);
          ctx.lineTo(x, yBot);
        }
        ctx.stroke();
        return;
      }

      if (this.mode === "tracks" && this.summedPeaks) {
        // Divisiones visibles de los 4 compases dentro del panel
        ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
        ctx.lineWidth = 1;
        for (let bar = 1; bar < 4; bar += 1) {
          const barX = (w * bar) / 4;
          ctx.beginPath();
          ctx.moveTo(barX, 2);
          ctx.lineTo(barX, h - 2);
          ctx.stroke();
        }

        const colWidth = w / this.summedPeaks.length;
        const maxAmp = h * 0.44;
        const boost = (val) => Math.sign(val) * Math.pow(Math.min(1, Math.abs(val) * 1.45), 0.72);
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = Math.max(2.4, colWidth * 0.52);
        ctx.lineCap = "round";

        ctx.beginPath();
        for (let col = 0; col < this.summedPeaks.length; col += 1) {
          const item = this.summedPeaks[col];
          const x = col * colWidth + colWidth * 0.5;
          const yTop = midY - Math.max(0.03, boost(item.max)) * maxAmp;
          const yBot = midY - Math.min(-0.03, boost(item.min)) * maxAmp;
          ctx.moveTo(x, yTop);
          ctx.lineTo(x, yBot);
        }
        ctx.stroke();

        // Línea blanca vertical de reproducción recorriendo los 4 compases
        if (this.playheadProgress !== null) {
          const playX = Math.max(1, Math.min(w - 1, this.playheadProgress * w));
          ctx.strokeStyle = "#f8fafc";
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(playX, 0);
          ctx.lineTo(playX, h);
          ctx.stroke();
        }
      }
    }
  }

  global.HUMTAPWaveformView = HumtapWaveformView;
})(window);
