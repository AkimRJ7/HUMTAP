/**
 * Motor del metrónomo para HUMTAP (Paso 3).
 *
 * Usa un único AudioContext compartido como reloj maestro (`audioCtx.currentTime`) para:
 * 1. Secuencia de grabación / sobregrabación: 1 compás de cuenta + 4 compases en 4/4.
 * 2. Bucle continuo de 4 compases bloqueado a la duración exacta de las pistas guardadas.
 */
(function (global) {
  "use strict";

  const COUNT_IN_BARS = 1;
  const RECORD_BARS = 4;

  const LOOKAHEAD_MS = 25;
  const SCHEDULE_AHEAD_SEC = 0.1;

  class WebAudioMetronome {
    constructor(callbacks) {
      this.callbacks = callbacks || {};
      this.audioCtx = null;
      this.masterGain = null;

      this.bpm = 120;
      this.beatsPerBar = 4;
      // Duración de cada click en negras: 1 en 4/4, 3/4, 2/4; 0.5 en 6/8
      // (la corchea es media negra). El BPM siempre es de negra, como en un DAW.
      this.beatUnit = 1;
      this.metronomeEnabled = true;
      this.isRunning = false;
      this.mode = "idle"; // "idle" | "record" | "loop"

      this.currentStep = 0;
      this.nextNoteTime = 0;
      this.recordBeatDurationSec = 0.5;

      this.loopOriginTime = 0;
      this.loopDurationSec = 0;

      this.visualQueue = [];
      this.lastDrawnStep = -1;

      this.schedulerTimerId = null;
      this.rafId = null;
      this.activeOscillators = new Set();
    }

    /**
     * Crea o reactiva el AudioContext único tras una acción del usuario.
     */
    async ensureAudioContext() {
      if (!this.audioCtx) {
        const AudioContextClass = global.AudioContext || global.webkitAudioContext;
        if (!AudioContextClass) {
          throw new Error("Este navegador no soporta Web Audio API.");
        }
        this.audioCtx = new AudioContextClass({ latencyHint: "interactive" });
      }

      if (this.audioCtx.state === "suspended") {
        await this.audioCtx.resume();
      }

      if (!this.masterGain) {
        this.masterGain = this.audioCtx.createGain();
        this.masterGain.gain.value = 1;
        this.masterGain.connect(this.audioCtx.destination);
      }

      return this.audioCtx;
    }

    setMetronomeEnabled(enabled) {
      this.metronomeEnabled = Boolean(enabled);
    }

    setBeatsPerBar(beats, beatUnit) {
      const parsed = Math.round(Number(beats));
      if (parsed >= 2 && parsed <= 12) this.beatsPerBar = parsed;
      const unit = Number(beatUnit);
      if (Number.isFinite(unit) && unit > 0 && unit <= 2) this.beatUnit = unit;
    }

    get loopBeats() { return RECORD_BARS * this.beatsPerBar; }
    get recordTotalBeats() { return (COUNT_IN_BARS + RECORD_BARS) * this.beatsPerBar; }

    setBpm(newBpm) {
      const parsed = Number(newBpm);
      if (Number.isFinite(parsed) && parsed >= 40 && parsed <= 240) {
        this.bpm = Math.round(parsed);
      }
    }

    /**
     * Calcula los instantes exactos de cuenta de entrada y grabación.
     * Si ya existen pistas (`fixedRecordDurationSec`), respeta su duración exacta al sample.
     */
    computeRecordingTiming(leadSec, fixedRecordDurationSec) {
      const lead = typeof leadSec === "number" ? leadSec : 0.08;
      const recordDurationSec =
        typeof fixedRecordDurationSec === "number" && fixedRecordDurationSec > 0
          ? fixedRecordDurationSec
          : this.loopBeats * this.beatUnit * (60.0 / this.bpm);
      const secondsPerBeat = recordDurationSec / this.loopBeats;

      const countInStartTime = this.audioCtx.currentTime + lead;
      const recordStartTime = countInStartTime + COUNT_IN_BARS * this.beatsPerBar * secondsPerBeat;
      const recordEndTime = recordStartTime + recordDurationSec;

      return {
        countInStartTime: countInStartTime,
        recordStartTime: recordStartTime,
        recordDurationSec: recordDurationSec,
        recordEndTime: recordEndTime,
        beatDurationSec: secondsPerBeat,
        sampleRate: this.audioCtx.sampleRate
      };
    }

    /**
     * Inicia el metrónomo para 1 compás de cuenta + 4 compases de grabación desde `countInStartTime`.
     */
    startRecordingSequence(countInStartTime, beatDurationSec) {
      this.stop("restart", true);

      this.isRunning = true;
      this.mode = "record";
      this.currentStep = 0;
      this.visualQueue = [];
      this.lastDrawnStep = -1;
      this.recordBeatDurationSec = beatDurationSec || (this.beatUnit * 60.0 / this.bpm);
      this.nextNoteTime = countInStartTime;

      this.masterGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.masterGain.gain.setValueAtTime(1, this.audioCtx.currentTime);

      this.startLoops();
    }

    /**
     * Inicia el metrónomo en bucle de 4 compases alineado con `loopStartTime` y `loopDurationSec`.
     */
    startLoop(loopStartTime, loopDurationSec) {
      this.stop("restart", true);

      this.isRunning = true;
      this.mode = "loop";
      this.currentStep = 0;
      this.visualQueue = [];
      this.lastDrawnStep = -1;
      this.loopOriginTime = loopStartTime;
      this.loopDurationSec = loopDurationSec;
      this.nextNoteTime = loopStartTime;

      this.masterGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.masterGain.gain.setValueAtTime(1, this.audioCtx.currentTime);

      this.startLoops();
    }

    startLoops() {
      this.schedulerTimerId = global.setInterval(() => {
        this.scheduleAhead();
      }, LOOKAHEAD_MS);

      this.scheduleAhead();

      const drawLoop = () => {
        if (!this.isRunning) {
          return;
        }
        this.syncVisuals();
        if (this.isRunning) {
          this.rafId = global.requestAnimationFrame(drawLoop);
        }
      };
      this.rafId = global.requestAnimationFrame(drawLoop);
    }

    stop(reason, silent) {
      const wasRunning = this.isRunning;

      this.isRunning = false;
      this.mode = "idle";

      if (this.schedulerTimerId !== null) {
        global.clearInterval(this.schedulerTimerId);
        this.schedulerTimerId = null;
      }

      if (this.rafId !== null) {
        global.cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }

      this.activeOscillators.forEach((osc) => {
        try {
          osc.stop();
          osc.disconnect();
        } catch (err) {
          // Ignorar si ya finalizó
        }
      });
      this.activeOscillators.clear();

      this.visualQueue = [];

      if (!silent && wasRunning && typeof this.callbacks.onStop === "function") {
        this.callbacks.onStop(reason || "manual");
      }
    }

    scheduleAhead() {
      if (!this.isRunning || !this.audioCtx) {
        return;
      }

      const limit = this.mode === "record" ? this.recordTotalBeats : Infinity;

      while (
        this.currentStep < limit &&
        this.nextNoteTime < this.audioCtx.currentTime + SCHEDULE_AHEAD_SEC
      ) {
        this.scheduleBeat(this.currentStep, this.nextNoteTime);
        this.advanceStep();
      }
    }

    /** Click inmediato al pulsar TAP: orienta el tempo de oído. */
    async playTapClick() {
      const ctx = await this.ensureAudioContext();
      const time = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(880, time);
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(0.30, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(time);
      osc.stop(time + 0.04);
    }

    scheduleBeat(stepIndex, time) {
      let phase = "loop";
      let barNumber = 1;
      let beatInBar = 1;

      if (this.mode === "record") {
        const isCountIn = stepIndex < this.beatsPerBar;
        phase = isCountIn ? "countin" : "recording";
        beatInBar = (stepIndex % this.beatsPerBar) + 1;
        barNumber = isCountIn
          ? 0
          : Math.floor((stepIndex - this.beatsPerBar) / this.beatsPerBar) + 1;
      } else {
        const stepInLoop = stepIndex % this.loopBeats;
        beatInBar = (stepInLoop % this.beatsPerBar) + 1;
        barNumber = Math.floor(stepInLoop / this.beatsPerBar) + 1;
      }

      // La cuenta de entrada siempre suena; el resto solo si el metrónomo está activo.
      if (phase !== "countin" && !this.metronomeEnabled) {
        this.visualQueue.push({
          stepIndex: stepIndex,
          time: time,
          phase: phase,
          bar: barNumber,
          beat: beatInBar
        });
        return;
      }

      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();

      let frequency = 740;
      let peakGain = 0.25;

      if (phase === "countin") {
        frequency = beatInBar === 1 ? 1150 : 880;
        peakGain = beatInBar === 1 ? 0.40 : 0.24;
      } else if (beatInBar === 1) {
        frequency = 1040;
        peakGain = 0.40;
      } else if (this.beatUnit === 0.5 && beatInBar === 4) {
        // Segundo pulso principal del 6/8 (negra con puntillo).
        frequency = 960;
        peakGain = 0.34;
      }

      osc.type = "triangle";
      osc.frequency.setValueAtTime(frequency, time);

      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(peakGain, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.035);

      osc.connect(gain);
      gain.connect(this.masterGain);

      this.activeOscillators.add(osc);
      osc.onended = () => {
        this.activeOscillators.delete(osc);
      };

      osc.start(time);
      osc.stop(time + 0.04);

      this.visualQueue.push({
        stepIndex: stepIndex,
        time: time,
        phase: phase,
        bar: barNumber,
        beat: beatInBar
      });
    }

    advanceStep() {
      this.currentStep += 1;

      if (this.mode === "record") {
        this.nextNoteTime += this.recordBeatDurationSec;
        if (this.currentStep === this.recordTotalBeats && this.schedulerTimerId !== null) {
          global.clearInterval(this.schedulerTimerId);
          this.schedulerTimerId = null;
        }
      } else {
        const loopIndex = Math.floor(this.currentStep / this.loopBeats);
        const stepInLoop = this.currentStep % this.loopBeats;
        const beatDuration = this.loopDurationSec / this.loopBeats;
        this.nextNoteTime =
          this.loopOriginTime + loopIndex * this.loopDurationSec + stepInLoop * beatDuration;
      }
    }

    syncVisuals() {
      if (!this.audioCtx) {
        return;
      }

      const now = this.audioCtx.currentTime;
      let latestEvent = null;

      while (this.visualQueue.length > 0 && this.visualQueue[0].time <= now) {
        latestEvent = this.visualQueue.shift();
      }

      if (latestEvent && latestEvent.stepIndex !== this.lastDrawnStep) {
        this.lastDrawnStep = latestEvent.stepIndex;
        if (typeof this.callbacks.onBeat === "function") {
          this.callbacks.onBeat(latestEvent);
        }
      }

      if (this.mode === "loop" && this.loopDurationSec > 0 && typeof this.callbacks.onPlayhead === "function") {
        if (now >= this.loopOriginTime) {
          const elapsed = now - this.loopOriginTime;
          const progress = (elapsed % this.loopDurationSec) / this.loopDurationSec;
          this.callbacks.onPlayhead(progress);
        } else {
          this.callbacks.onPlayhead(0);
        }
      }
    }
  }

  global.HUMTAPMetronome = WebAudioMetronome;
})(window);
