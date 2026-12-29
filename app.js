/**
 * Orquestador principal de HUMTAP (Paso 3).
 * Coordina el mini editor interno de hasta 8 pistas, la sobregrabación sincronizada,
 * la compensación discreta de latencia en ms y el control seguro de deshacer/regrabar/borrar.
 */
(function () {
  "use strict";

  const MIN_BPM = 40;
  const MAX_BPM = 240;
  const TAP_RESET_MS = 2000;
  const TAP_DEBOUNCE_MS = 120;
  const MAX_TAP_INTERVALS = 6;
  const CLIP_THRESHOLD = 0.98;
  const CLIP_HOLD_MS = 1400;

  const LATENCY_STEP_MS = 5;
  const MIN_LATENCY_MS = -500;
  const MAX_LATENCY_MS = 500;
  const LATENCY_STORAGE_KEY = "humtap-latency-ms";
  const METRONOME_STORAGE_KEY = "humtap-metronome";
  const MONITOR_STORAGE_KEY = "humtap-monitor";
  const SIGNATURE_STORAGE_KEY = "humtap-signature";
  // beats = clicks por compás; unit = duración del click en negras;
  // tapPulse = duración del pulso que marca el TAP en negras.
  // El BPM siempre es de negra, como en un DAW: en 6/8 el click es corchea
  // (media negra) y el pulso principal es negra con puntillo (1.5 negras).
  const SIGNATURES = [
    { label: "4/4", beats: 4, unit: 1, tapPulse: 1 },
    { label: "3/4", beats: 3, unit: 1, tapPulse: 1 },
    { label: "6/8", beats: 6, unit: 0.5, tapPulse: 1.5 },
    { label: "2/4", beats: 2, unit: 1, tapPulse: 1 }
  ];
  const DELETE_CONFIRM_MS = 3200;

  // Referencias a elementos de la interfaz
  const bpmInput = document.getElementById("bpm-input");
  const tapButton = document.getElementById("tap-button");
  const metronomeButton = document.getElementById("metronome-button");
  const monitorButton = document.getElementById("monitor-button");
  const signatureButton = document.getElementById("signature-button");

  const waveformCanvas = document.getElementById("waveform-canvas");
  const levelFill = document.getElementById("level-fill");
  const clipBadge = document.getElementById("clip-badge");
  const latencyDownBtn = document.getElementById("latency-down");
  const latencyUpBtn = document.getElementById("latency-up");
  const latencyValueEl = document.getElementById("latency-value");
  const calibrateButton = document.getElementById("calibrate-button");

  const phaseLabel = document.getElementById("phase-label");
  const barCounter = document.getElementById("bar-counter");
  const barSteps = Array.from(document.querySelectorAll(".bar-step"));
  const beatsGrid = document.querySelector(".beats-grid");
  let beatPads = Array.from(document.querySelectorAll(".beat-pad"));
  const tracksBar = document.getElementById("tracks-bar");

  const mainButton = document.getElementById("main-button");
  const mainLabel = document.getElementById("main-label");

  const transportButton = document.getElementById("transport-button");
  const rerecordButton = document.getElementById("rerecord-button");
  const undoButton = document.getElementById("undo-button");
  const deleteAllButton = document.getElementById("delete-all-button");
  const shareButton = document.getElementById("share-button");
  const exportButton = document.getElementById("export-button");
  const studioButton = document.getElementById("studio-button");
  const studioSendButton = document.getElementById("studio-send-button");
  const pairingDialog = document.getElementById("pairing-dialog");
  const pairingDigits = [0, 1, 2, 3, 4, 5].map((i) =>
    document.getElementById("pairing-digit-" + i));
  const pairingStatus = document.getElementById("pairing-status");
  const pairingSaveButton = document.getElementById("pairing-save");
  const pairingCancelButton = document.getElementById("pairing-cancel");
  const pairingUnpairButton = document.getElementById("pairing-unpair");
  const statusText = document.getElementById("status-text");

  // Estados: "idle_empty" | "preparing" | "countin" | "recording" | "calibrating" | "playing" | "idle_with_tracks"
  let appState = "idle_empty";
  let currentBpm = 120;
  let latencyOffsetMs = 0; // Empieza en 0 ms por defecto
  let metronomeEnabled = true;
  // Por defecto NO se escuchan las capas anteriores al grabar: sin auriculares
  // se colarían en el micrófono. Quien grabe con auriculares puede activarlo.
  let monitorEnabled = false;
  let signatureIndex = 0;
  let lastMicInfo = null;

  let tapTimestamps = [];
  let tapFlashTimer = null;
  let clipTimer = null;
  let deleteConfirmTimer = null;
  let isConfirmingDeleteAll = false;
  let activeRunToken = 0;

  const trackStore = new window.HUMTAPTrackStore();
  const sessionStore = new window.HUMTAPSessionStore();
  const waveform = new window.HUMTAPWaveformView(waveformCanvas);

  const metronome = new window.HUMTAPMetronome({
    onBeat: handleBeatVisual,
    onPlayhead: (progress) => waveform.setPlayhead(progress),
    onStop: () => {}
  });

  const recorder = new window.HUMTAPAudioRecorder(() => metronome.ensureAudioContext());

  function clampBpm(value) {
    return Math.min(MAX_BPM, Math.max(MIN_BPM, Math.round(value)));
  }

  function isBusyState() {
    return appState === "preparing" || appState === "countin" || appState === "recording" || appState === "calibrating";
  }

  // Enviar usa la hoja de compartir del sistema con los WAV sueltos (mezcla + pistas).
  // El ZIP no se puede compartir así en Chrome Android, pero los WAV sí; por eso
  // «Enviar» y «Exportar» conviven y cada uno hace lo que mejor sabe.
  const canShareWavFiles = (() => {
    try {
      if (!navigator.share || !navigator.canShare || typeof File !== "function") {
        return false;
      }
      const probe = new File([new Uint8Array(0)], "humtap.wav", { type: "audio/wav" });
      return navigator.canShare({ files: [probe] });
    } catch (err) {
      return false;
    }
  })();

  // Emparejamiento con el buzón del DAW (paso 2): se guarda en el
  // dispositivo; sin emparejar, la interfaz es la de siempre.
  let studioPairing = window.HUMTAPBuzon ? window.HUMTAPBuzon.loadPairing() : null;

  function renderStudioButton() {
    // «Al DAW» en español; cuando haya versión en inglés, «To DAW».
    // Evitamos «Al estudio» porque puede leerse «AI studio» y sonar a IA.
    studioButton.textContent = studioPairing ? "DAW ✓" : "DAW";
    studioButton.classList.toggle("is-paired", Boolean(studioPairing));
    studioButton.disabled = isBusyState();
  }

  function syncExportControls(hasTracks, disabled) {
    exportButton.hidden = !hasTracks;
    exportButton.disabled = disabled;
    shareButton.hidden = !hasTracks || !canShareWavFiles;
    shareButton.disabled = disabled;
    studioSendButton.hidden = !hasTracks || !studioPairing;
    studioSendButton.disabled = disabled;
    renderStudioButton();
  }

  function renderMonitorButton() {
    if (!monitorButton) return;
    monitorButton.classList.toggle("is-off", !monitorEnabled);
    monitorButton.setAttribute("aria-pressed", String(monitorEnabled));
    monitorButton.disabled = isBusyState();
  }

  function setMonitorEnabled(enabled, shouldSave) {
    monitorEnabled = Boolean(enabled);
    renderMonitorButton();
    if (shouldSave) {
      try { window.localStorage.setItem(MONITOR_STORAGE_KEY, monitorEnabled ? "on" : "off"); } catch (err) {}
    }
  }

  function renderMetronomeButton() {
    metronomeButton.classList.toggle("is-off", !metronomeEnabled);
    metronomeButton.setAttribute("aria-pressed", String(metronomeEnabled));
    metronomeButton.disabled = isBusyState();
  }

  function setMetronomeEnabled(enabled, shouldSave) {
    metronomeEnabled = Boolean(enabled);
    metronome.setMetronomeEnabled(metronomeEnabled);
    renderMetronomeButton();
    if (shouldSave) {
      try {
        window.localStorage.setItem(METRONOME_STORAGE_KEY, metronomeEnabled ? "on" : "countin");
      } catch (err) {}
    }
  }

  function clampLatency(value) {
    return Math.max(MIN_LATENCY_MS, Math.min(MAX_LATENCY_MS, Math.round(value / LATENCY_STEP_MS) * LATENCY_STEP_MS));
  }

  /** La latencia es del dispositivo: se guarda aparte de las pistas. */
  function loadStoredLatency() {
    try {
      const raw = window.localStorage.getItem(LATENCY_STORAGE_KEY);
      if (raw === null) return null;
      const value = Number(raw);
      return Number.isFinite(value) ? clampLatency(value) : null;
    } catch (err) {
      return null;
    }
  }

  function saveStoredLatency() {
    try {
      window.localStorage.setItem(LATENCY_STORAGE_KEY, String(latencyOffsetMs));
    } catch (err) {
      // Si el navegador bloquea localStorage, la sesión sigue guardando el valor.
    }
  }

  function applyBpm(newBpm, syncInput, shouldSave) {
    currentBpm = clampBpm(newBpm);
    metronome.setBpm(currentBpm);
    if (syncInput) {
      bpmInput.value = String(currentBpm);
    }
    if (shouldSave) {
      persistSession();
    }
  }

  /**
   * Guarda la sesión actual en IndexedDB sin bloquear la interfaz ni alterar las pistas en memoria.
   */
  function persistSession() {
    const tracks = trackStore.getAll();
    const snapshot = {
      bpm: currentBpm,
      bars: 4,
      signature: currentSignature().label,
      latencyOffsetMs: latencyOffsetMs,
      sampleRate: tracks.length > 0 ? tracks[0].sampleRate : null,
      nextTrackNumber: trackStore.getNextTrackNumber(),
      tracks: tracks
    };

    sessionStore.saveSession(snapshot).catch(() => {
      statusText.textContent = "Aviso: no se pudo guardar en el dispositivo (solo en memoria).";
    });
  }

  function resetLevelMeter() {
    levelFill.style.width = "0%";
    levelFill.classList.remove("is-hot", "is-clip");
    clipBadge.classList.remove("is-clipping");
    if (clipTimer) {
      window.clearTimeout(clipTimer);
      clipTimer = null;
    }
  }

  function clearDeleteConfirmation() {
    isConfirmingDeleteAll = false;
    if (deleteConfirmTimer) {
      window.clearTimeout(deleteConfirmTimer);
      deleteConfirmTimer = null;
    }
    deleteAllButton.textContent = "Borrar todo";
    deleteAllButton.classList.remove("is-confirming");
  }

  function renderLatencyControl() {
    const sign = latencyOffsetMs > 0 ? "+" : "";
    latencyValueEl.textContent = sign + latencyOffsetMs + " ms";
    const isBusy = isBusyState();
    latencyDownBtn.disabled = isBusy || latencyOffsetMs <= MIN_LATENCY_MS;
    latencyUpBtn.disabled = isBusy || latencyOffsetMs >= MAX_LATENCY_MS;
    calibrateButton.disabled = isBusy;
  }


  /**
   * Pinta las fichas mínimas del mini editor interno de pistas (`Pista N ×`).
   */
  function renderTracksBar() {
    const tracks = trackStore.getAll();
    const isBusy = isBusyState();
    tracksBar.innerHTML = "";

    if (tracks.length === 0) {
      const empty = document.createElement("span");
      empty.className = "tracks-empty";
      empty.textContent = "0 / " + trackStore.getMaxTracks() + " pistas";
      tracksBar.appendChild(empty);
      return;
    }

    tracks.forEach((track) => {
      const chip = document.createElement("span");
      chip.className = "track-chip";
      if (appState === "playing") {
        chip.classList.add("is-active-loop");
      }

      const nameEl = document.createElement("span");
      nameEl.textContent = track.name;
      chip.appendChild(nameEl);

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "track-remove";
      removeBtn.textContent = "×";
      removeBtn.disabled = isBusy;
      removeBtn.setAttribute("aria-label", "Borrar " + track.name);
      removeBtn.addEventListener("click", () => handleRemoveSingleTrack(track.id));

      chip.appendChild(removeBtn);
      tracksBar.appendChild(chip);
    });
  }

  function refreshWaveformFromStore() {
    if (trackStore.isEmpty()) {
      waveform.resetToIdle();
    } else {
      const peaks = trackStore.buildVisualSumPeaks(waveform.getTakeColumnsCount());
      waveform.setSummedPeaks(peaks);
    }
  }

  function currentSignature() { return SIGNATURES[signatureIndex]; }

  function renderBeatPads() {
    const beats = currentSignature().beats;
    beatsGrid.innerHTML = "";
    beatsGrid.style.gridTemplateColumns = "repeat(" + beats + ", minmax(0, 1fr))";
    beatPads = [];
    for (let i = 1; i <= beats; i += 1) {
      const pad = document.createElement("div");
      pad.className = "beat-pad";
      pad.dataset.beat = String(i);
      pad.textContent = String(i);
      beatsGrid.appendChild(pad);
      beatPads.push(pad);
    }
  }

  function setSignature(index, shouldSave) {
    signatureIndex = ((index % SIGNATURES.length) + SIGNATURES.length) % SIGNATURES.length;
    metronome.setBeatsPerBar(currentSignature().beats, currentSignature().unit);
    signatureButton.textContent = currentSignature().label;
    renderBeatPads();
    if (shouldSave) {
      try { window.localStorage.setItem(SIGNATURE_STORAGE_KEY, currentSignature().label); } catch (err) {}
      persistSession();
    }
  }

  function updateTempoLock() {
    const hasTracks = !trackStore.isEmpty();
    const isBusy = isBusyState();
    const locked = hasTracks || isBusy;

    bpmInput.disabled = locked;
    tapButton.disabled = locked;
    signatureButton.disabled = locked;

  }

  function resetVisualTracker() {
    const count = trackStore.getCount();
    phaseLabel.textContent = count > 0 ? count + (count === 1 ? " pista" : " pistas") : "Reposo";
    phaseLabel.className = "phase-label";
    barCounter.textContent = count > 0 ? "4 compases · " + currentBpm + " BPM" : "— / 4 compases";

    barSteps.forEach((step) => {
      step.classList.remove("is-active", "is-done", "is-loop-active");
    });

    beatPads.forEach((pad) => {
      pad.classList.remove("is-countin", "is-recording", "is-playing");
    });
  }

  function syncUIForState() {
    updateTempoLock();
    renderMetronomeButton();
    renderMonitorButton();
    renderLatencyControl();
    renderTracksBar();

    const hasTracks = !trackStore.isEmpty();
    const isFull = trackStore.isFull();

    mainButton.classList.remove("is-active");

    if (appState === "idle_empty") {
      mainButton.disabled = false;
      mainLabel.textContent = "REC";
      transportButton.hidden = true;
      rerecordButton.hidden = true;
      undoButton.hidden = true;
      deleteAllButton.hidden = true;
      syncExportControls(false, true);
      clearDeleteConfirmation();
      resetVisualTracker();
      return;
    }

    if (appState === "preparing") {
      mainButton.disabled = true;
      mainButton.classList.add("is-active");
      mainLabel.textContent = "Mic…";
      transportButton.hidden = false;
      transportButton.textContent = "Detener";
      rerecordButton.hidden = true;
      undoButton.hidden = true;
      deleteAllButton.hidden = true;
      syncExportControls(hasTracks, true);
      clearDeleteConfirmation();
      return;
    }

    if (appState === "countin" || appState === "recording") {
      mainButton.disabled = true;
      mainButton.classList.add("is-active");
      mainLabel.textContent = appState === "countin" ? "Cuenta…" : "Grabando";
      transportButton.hidden = false;
      transportButton.textContent = "Detener";
      rerecordButton.hidden = true;
      undoButton.hidden = true;
      deleteAllButton.hidden = true;
      syncExportControls(hasTracks, true);
      clearDeleteConfirmation();
      return;
    }

    if (appState === "calibrating") {
      mainButton.disabled = true;
      mainButton.classList.add("is-active");
      mainLabel.textContent = "Calibrando";
      transportButton.hidden = false;
      transportButton.textContent = "Detener";
      rerecordButton.hidden = true;
      undoButton.hidden = true;
      deleteAllButton.hidden = true;
      syncExportControls(hasTracks, true);
      clearDeleteConfirmation();
      return;
    }

    if (appState === "playing") {
      mainButton.disabled = isFull;
      mainLabel.textContent = isFull ? "8/8 máx." : "REC +";
      transportButton.hidden = false;
      transportButton.textContent = "Detener";
      rerecordButton.hidden = !hasTracks;
      undoButton.hidden = !hasTracks;
      deleteAllButton.hidden = !hasTracks;
      syncExportControls(hasTracks, !hasTracks);
      return;
    }

    if (appState === "idle_with_tracks") {
      mainButton.disabled = isFull;
      mainLabel.textContent = isFull ? "8/8 máx." : "REC +";
      transportButton.hidden = !hasTracks;
      transportButton.textContent = "Reproducir";
      rerecordButton.hidden = !hasTracks;
      undoButton.hidden = !hasTracks;
      deleteAllButton.hidden = !hasTracks;
      syncExportControls(hasTracks, !hasTracks);
      resetVisualTracker();
    }
  }

  function handleMicMeter(msg) {
    if (appState !== "countin" && appState !== "recording" && appState !== "calibrating") {
      return;
    }

    const visualLevel = Math.min(100, Math.round(Math.pow(Math.min(1, msg.rms * 3.2), 0.7) * 100));
    levelFill.style.width = visualLevel + "%";

    const isClipping = msg.peak >= CLIP_THRESHOLD;
    levelFill.classList.toggle("is-clip", isClipping);
    levelFill.classList.toggle("is-hot", !isClipping && visualLevel >= 72);

    if (isClipping) {
      clipBadge.classList.add("is-clipping");
      if (clipTimer) {
        window.clearTimeout(clipTimer);
      }
      clipTimer = window.setTimeout(() => {
        clipBadge.classList.remove("is-clipping");
      }, CLIP_HOLD_MS);
    }

    waveform.pushLiveSlice(msg.min, msg.max);
  }

  function handleBeatVisual(event) {
    const { phase, bar, beat } = event;

    if (phase === "countin") {
      if (appState !== "countin") {
        appState = "countin";
        waveform.setLivePhase("countin");
        syncUIForState();
      }
      phaseLabel.textContent = "Cuenta de entrada";
      phaseLabel.className = "phase-label is-countin";
      barCounter.textContent = "Cuenta · " + beat + "/" + currentSignature().beats;
      statusText.textContent = "Prepárate: escucha el compás de cuenta";

      barSteps.forEach((step) => {
        step.classList.remove("is-active", "is-done", "is-loop-active");
      });
    } else if (phase === "recording") {
      if (appState !== "recording") {
        appState = "recording";
        waveform.setLivePhase("recording");
        syncUIForState();
      }
      const nextNum = trackStore.getCount() + 1;
      phaseLabel.textContent = "Grabando";
      phaseLabel.className = "phase-label is-recording";
      barCounter.textContent = "Compás " + bar + " / 4";
      statusText.textContent = "Grabando capa (" + nextNum + "/" + trackStore.getMaxTracks() + ")";

      barSteps.forEach((step) => {
        const stepBar = Number(step.dataset.bar);
        step.classList.remove("is-loop-active");
        step.classList.toggle("is-active", stepBar === bar);
        step.classList.toggle("is-done", stepBar < bar);
      });
    } else if (phase === "loop") {
      const count = trackStore.getCount();
      phaseLabel.textContent = "Reproduciendo";
      phaseLabel.className = "phase-label is-playing";
      barCounter.textContent = "Compás " + bar + " / 4";
      statusText.textContent =
        count + (count === 1 ? " pista en bucle" : " pistas en bucle") + " · usa auriculares con cable al sobregrabar";

      barSteps.forEach((step) => {
        const stepBar = Number(step.dataset.bar);
        step.classList.remove("is-active", "is-done");
        step.classList.toggle("is-loop-active", stepBar === bar);
      });
    }

    beatPads.forEach((pad) => {
      const padBeat = Number(pad.dataset.beat);
      const isCurrent = padBeat === beat;
      pad.classList.toggle("is-countin", isCurrent && phase === "countin");
      pad.classList.toggle("is-recording", isCurrent && phase === "recording");
      pad.classList.toggle("is-playing", isCurrent && phase === "loop");
    });
  }

  /**
   * Inicia grabación de nueva capa (`mode = "add"`) o regrabación segura de la última (`mode = "rerecord"`).
   * En "rerecord", la pista anterior NO se borra hasta que la nueva toma termina por completo.
   */
  async function startCaptureFlow(mode) {
    if (isBusyState()) {
      return;
    }
    if (mode === "add" && trackStore.isFull()) {
      statusText.textContent = "Máximo de " + trackStore.getMaxTracks() + " pistas alcanzado.";
      return;
    }

    const typed = Number(bpmInput.value);
    if (Number.isFinite(typed) && bpmInput.value.trim() !== "") {
      applyBpm(typed, true);
    } else {
      bpmInput.value = String(currentBpm);
    }

    clearDeleteConfirmation();
    metronome.stop("prepare", true);
    recorder.stopAllPlayback();
    resetLevelMeter();

    // Pistas de referencia que sonarán durante la sobregrabación:
    // - Si añadimos capa: todas las pistas actuales.
    // - Si regrabamos la última: todas excepto la última (que sigue guardada por si cancelas).
    const allTracks = trackStore.getAll();
    const referenceTracks = mode === "rerecord" ? allTracks.slice(0, -1) : allTracks.slice();

    const runToken = ++activeRunToken;
    appState = "preparing";
    syncUIForState();
    statusText.textContent = "Pidiendo permiso de micrófono…";

    try {
      const micInfo = await recorder.openMicrophone({
        onMeter: handleMicMeter,
        onCaptureComplete: (samples, buffer) => handleCaptureComplete(samples, buffer, mode, runToken)
      });

      if (runToken !== activeRunToken || appState !== "preparing") {
        recorder.closeMicrophone();
        return;
      }

      lastMicInfo = micInfo;

      await metronome.ensureAudioContext();
      const masterDuration = trackStore.getMasterDuration();
      const timing = metronome.computeRecordingTiming(0.08, masterDuration);

      // Programamos captura con compensación de latencia sin alterar la longitud de 16 tiempos
      recorder.armCapture(timing.recordStartTime, timing.recordDurationSec, timing.sampleRate, latencyOffsetMs);

      // Si hay capas anteriores, empiezan exactamente en `recordStartTime` junto al compás 1 de captura
      if (referenceTracks.length > 0 && monitorEnabled) {
        await recorder.startTracksPlayback(referenceTracks, timing.recordStartTime, false);
      }

      appState = "countin";
      waveform.startLive("countin");
      syncUIForState();
      metronome.startRecordingSequence(timing.countInStartTime, timing.beatDurationSec);
    } catch (error) {
      recorder.closeMicrophone();
      recorder.stopAllPlayback();
      resetLevelMeter();
      refreshWaveformFromStore();
      appState = trackStore.isEmpty() ? "idle_empty" : "idle_with_tracks";
      syncUIForState();

      if (error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")) {
        statusText.textContent = "Permiso de micrófono denegado. Tus pistas anteriores siguen intactas.";
      } else {
        statusText.textContent = error && error.message ? error.message : "No se pudo acceder al micrófono.";
      }
    }
  }

  /**
   * Al terminar los 16 tiempos completos, guarda o reemplaza la pista y arranca el bucle conjunto.
   */
  async function handleCaptureComplete(samples, buffer, mode, runToken) {
    if (runToken !== activeRunToken) {
      return;
    }

    recorder.closeMicrophone();
    resetLevelMeter();

    if (mode === "rerecord") {
      trackStore.replaceLastTrack(samples, buffer);
    } else {
      trackStore.addTrack(samples, buffer);
    }

    refreshWaveformFromStore();
    persistSession();
    await startSynchronizedLoop();
  }

  /**
   * Inicia en el mismo instante programado todas las pistas separadas y el metrónomo en bucle.
   */
  async function startSynchronizedLoop() {
    if (trackStore.isEmpty()) {
      return;
    }

    const audioCtx = await metronome.ensureAudioContext();
    const loopStartTime = audioCtx.currentTime + 0.05;
    const loopDuration = trackStore.getMasterDuration();

    appState = "playing";
    syncUIForState();

    await recorder.startTracksPlayback(trackStore.getAll(), loopStartTime, true);
    metronome.startLoop(loopStartTime, loopDuration);
  }

  function handleTransportAction() {
    if (appState === "calibrating") {
      activeRunToken += 1;
      recorder.cancelCalibration();
      resetLevelMeter();
      refreshWaveformFromStore();
      appState = trackStore.isEmpty() ? "idle_empty" : "idle_with_tracks";
      syncUIForState();
      statusText.textContent = "Calibración cancelada. Latencia sin cambiar: " + latencyOffsetMs + " ms.";
      return;
    }

    if (isBusyState()) {
      // Cancelar solo la toma nueva: nunca guarda audio a medias y conserva las pistas anteriores
      activeRunToken += 1;
      metronome.stop("cancelled", true);
      recorder.closeMicrophone();
      recorder.stopAllPlayback();
      resetLevelMeter();
      refreshWaveformFromStore();

      appState = trackStore.isEmpty() ? "idle_empty" : "idle_with_tracks";
      syncUIForState();
      statusText.textContent = trackStore.isEmpty()
        ? "Toma cancelada. Vuelta a reposo sin guardar audio."
        : "Toma nueva cancelada. Las pistas anteriores siguen intactas.";
      return;
    }

    if (appState === "playing") {
      metronome.stop("manual", true);
      recorder.stopAllPlayback();
      waveform.setPlayhead(null);
      appState = "idle_with_tracks";
      syncUIForState();
      statusText.textContent = "Reproducción detenida.";
      return;
    }

    if (appState === "idle_with_tracks" && !trackStore.isEmpty()) {
      startSynchronizedLoop();
    }
  }

  function handleRemoveSingleTrack(trackId) {
    if (isBusyState()) {
      return;
    }
    clearDeleteConfirmation();

    const removed = trackStore.removeTrackById(trackId);
    if (!removed) {
      return;
    }

    recorder.stopSingleTrackPlayback(trackId);
    refreshWaveformFromStore();
    persistSession();

    if (trackStore.isEmpty()) {
      metronome.stop("empty", true);
      recorder.stopAllPlayback();
      appState = "idle_empty";
      syncUIForState();
      statusText.textContent = removed.name + " borrada. Ya puedes cambiar el BPM.";
      return;
    }

    syncUIForState();
    statusText.textContent = removed.name + " borrada. Quedan " + trackStore.getCount() + " pistas.";
  }

  function handleUndoLastTrack() {
    if (isBusyState()) {
      return;
    }
    clearDeleteConfirmation();

    const removed = trackStore.undoLastTrack();
    if (!removed) {
      return;
    }

    recorder.stopSingleTrackPlayback(removed.id);
    refreshWaveformFromStore();
    persistSession();

    if (trackStore.isEmpty()) {
      metronome.stop("empty", true);
      recorder.stopAllPlayback();
      appState = "idle_empty";
      syncUIForState();
      statusText.textContent = "Deshecha " + removed.name + ". Ya puedes cambiar el BPM.";
      return;
    }

    syncUIForState();
    statusText.textContent = "Deshecha " + removed.name + ". Quedan " + trackStore.getCount() + " pistas.";
  }

  function handleDeleteAllClick() {
    if (trackStore.isEmpty()) {
      return;
    }

    // Confirmación en dos pasos sobre el propio botón para evitar perder la idea por error
    if (!isConfirmingDeleteAll) {
      isConfirmingDeleteAll = true;
      deleteAllButton.textContent = "¿Borrar todo?";
      deleteAllButton.classList.add("is-confirming");
      statusText.textContent = "Pulsa otra vez «¿Borrar todo?» para confirmar.";
      deleteConfirmTimer = window.setTimeout(() => {
        clearDeleteConfirmation();
      }, DELETE_CONFIRM_MS);
      return;
    }

    clearDeleteConfirmation();
    activeRunToken += 1;
    metronome.stop("deleted_all", true);
    recorder.closeMicrophone();
    recorder.stopAllPlayback();
    trackStore.clearAll();
    resetLevelMeter();
    waveform.resetToIdle();
    appState = "idle_empty";
    syncUIForState();
    statusText.textContent = "Todas las pistas borradas. Ya puedes cambiar el BPM.";

    sessionStore.clearSession().catch(() => {
      statusText.textContent = "Pistas borradas en memoria, pero no se pudo limpiar el guardado local.";
    });
  }

  function adjustLatency(deltaMs) {
    if (isBusyState()) {
      return;
    }
    latencyOffsetMs = clampLatency(latencyOffsetMs + deltaMs);
    saveStoredLatency();
    renderLatencyControl();
    persistSession();
    statusText.textContent =
      latencyOffsetMs === 0
        ? "Compensación de latencia en 0 ms (sin desplazamiento)."
        : latencyOffsetMs > 0
          ? "Latencia +" + latencyOffsetMs + " ms: las próximas capas entrarán antes."
          : "Latencia " + latencyOffsetMs + " ms: las próximas capas entrarán después.";
  }

  async function handleCalibrateLatency() {
    if (isBusyState()) {
      return;
    }

    clearDeleteConfirmation();
    metronome.stop("calibrate", true);
    recorder.stopAllPlayback();
    waveform.setPlayhead(null);
    resetLevelMeter();

    const runToken = ++activeRunToken;
    appState = "calibrating";
    syncUIForState();
    phaseLabel.textContent = "Calibrando";
    phaseLabel.className = "phase-label is-countin";
    barCounter.textContent = "6 clics";
    statusText.textContent = "Sin auriculares y con volumen: escuchando los clics por el altavoz…";

    try {
      const result = await recorder.calibrateLatency(handleMicMeter);
      if (runToken !== activeRunToken) {
        return;
      }

      lastMicInfo = result.micInfo || lastMicInfo;
      resetLevelMeter();
      refreshWaveformFromStore();
      appState = trackStore.isEmpty() ? "idle_empty" : "idle_with_tracks";
      syncUIForState();

      if (result.ok) {
        latencyOffsetMs = clampLatency(result.latencyMs);
        saveStoredLatency();
        renderLatencyControl();
        persistSession();
        statusText.textContent =
          "Latencia calibrada: +" + latencyOffsetMs + " ms (" + result.detectionsMs.length +
          " clics, dispersión " + Math.round(result.spreadMs) + " ms). Solo afecta a grabaciones nuevas.";
      } else if (result.reason === "detecciones-incoherentes") {
        statusText.textContent =
          "Calibración no fiable: los clics llegaron irregulares. Latencia sin cambiar (" +
          latencyOffsetMs + " ms). Repite en silencio.";
      } else {
        statusText.textContent =
          "No oí los clics con confianza. Latencia sin cambiar (" + latencyOffsetMs +
          " ms). Quítate los auriculares, sube el volumen y reintenta.";
      }
    } catch (error) {
      if (runToken !== activeRunToken || (error && error.name === "CalibrationCancelled")) {
        return;
      }
      recorder.closeMicrophone();
      resetLevelMeter();
      refreshWaveformFromStore();
      appState = trackStore.isEmpty() ? "idle_empty" : "idle_with_tracks";
      syncUIForState();
      statusText.textContent =
        error && (error.name === "NotAllowedError" || error.name === "PermissionDeniedError")
          ? "Permiso de micrófono denegado. Latencia sin cambiar."
          : "No se pudo calibrar: " + (error && error.message ? error.message : "error desconocido.");
    }
  }

  function handleExportZip() {
    if (trackStore.isEmpty()) {
      statusText.textContent = "No hay pistas grabadas para exportar.";
      return;
    }

    try {
      const pkg = window.HUMTAPWavExporter.buildSessionZipPackage(
        trackStore.getAll(),
        currentBpm,
        4,
        new Date(),
        currentSignature().label
      );
      window.HUMTAPWavExporter.triggerZipDownload(pkg);

      const khz = (pkg.sampleRate / 1000).toFixed(pkg.sampleRate % 1000 === 0 ? 0 : 1);
      if (pkg.protectedMix) {
        statusText.textContent =
          "Exportado " + pkg.fileName + " · mezcla protegida −" + pkg.attenuationDb.toFixed(1) + " dB (pico 0,89)";
      } else {
        statusText.textContent =
          "Exportado " + pkg.fileName + " (mezcla + " + pkg.trackCount + " pistas, " + khz + " kHz)";
      }
    } catch (error) {
      statusText.textContent =
        "Error al exportar: " + (error && error.message ? error.message : "no se pudo crear el ZIP.");
    }
  }

  async function handleShareSession() {
    if (trackStore.isEmpty()) {
      statusText.textContent = "No hay pistas grabadas para enviar.";
      return;
    }
    if (!canShareWavFiles) {
      statusText.textContent = "Este navegador no puede enviar archivos. Usa Exportar.";
      return;
    }

    let pkg;
    try {
      pkg = window.HUMTAPWavExporter.buildSessionZipPackage(
        trackStore.getAll(),
        currentBpm,
        4,
        new Date(),
        currentSignature().label
      );
    } catch (error) {
      statusText.textContent =
        "Error al preparar el envío: " + (error && error.message ? error.message : "no se pudieron crear los WAV.");
      return;
    }

    // Nombre de sesión como prefijo: al llegar sueltos, mezcla y pistas se agrupan
    // y se ordenan solos, con fecha y BPM visibles sin abrir nada.
    const baseName = pkg.fileName.replace(/\.zip$/i, "");
    const files = pkg.entries.map((entry) =>
      new File([entry.data], baseName + "_" + entry.name, { type: "audio/wav" })
    );

    if (!navigator.canShare({ files: files })) {
      statusText.textContent = "Este dispositivo no acepta enviar estos WAV. Usa Exportar.";
      return;
    }

    shareButton.disabled = true;
    exportButton.disabled = true;
    studioSendButton.disabled = true;
    try {
      await navigator.share({
        files: files,
        title: "HUMTAP · " + currentBpm + " BPM"
      });
      statusText.textContent =
        "Enviado: mezcla + " + pkg.trackCount + (pkg.trackCount === 1 ? " pista" : " pistas") +
        " · " + currentBpm + " BPM";
    } catch (error) {
      statusText.textContent =
        error && error.name === "AbortError"
          ? "Envío cancelado. Tus pistas siguen aquí."
          : "No se pudo enviar. Prueba Exportar para descargar el ZIP.";
    } finally {
      const hasTracks = !trackStore.isEmpty();
      syncExportControls(hasTracks, !hasTracks || isBusyState());
    }
  }

  pairingDigits.forEach((digit, index) => {
    digit.addEventListener("input", () => {
      const digitos = digit.value.replace(/\D/g, "");
      if (digitos.length > 1) {
        // Pegar el código entero reparte los dígitos y empareja solo.
        digitos.slice(0, 6).split("").forEach((d, i) => {
          pairingDigits[i].value = d;
          pairingDigits[i].classList.add("is-filled");
        });
        pairingDigits[Math.min(digitos.length, 5)].focus();
        if (digitos.length >= 6) handleSavePairing();
        return;
      }
      digit.value = digitos;
      digit.classList.toggle("is-filled", digitos !== "");
      if (digitos && index < 5) pairingDigits[index + 1].focus();
      if (digitos && pairingDigits.every((d) => d.value)) handleSavePairing();
    });
    digit.addEventListener("keydown", (event) => {
      if (event.key === "Backspace" && !digit.value && index > 0) {
        pairingDigits[index - 1].focus();
        pairingDigits[index - 1].value = "";
        pairingDigits[index - 1].classList.remove("is-filled");
      }
    });
    digit.addEventListener("focus", () => digit.select && digit.select());
  });

  function openPairingDialog() {
    pairingStatus.textContent = studioPairing
      ? "Este móvil ya está emparejado con tu DAW."
      : "";
    pairingDigits.forEach((d) => { d.value = ""; d.classList.remove("is-filled"); });
    setTimeout(() => pairingDigits[0].focus && pairingDigits[0].focus(), 60);
    pairingUnpairButton.hidden = !studioPairing;
    if (typeof pairingDialog.showModal === "function") {
      pairingDialog.showModal();
    } else {
      pairingDialog.setAttribute("open", "");
    }
  }

  function closePairingDialog() {
    if (typeof pairingDialog.close === "function") {
      pairingDialog.close();
    } else {
      pairingDialog.removeAttribute("open");
    }
  }

  async function handleSavePairing() {
    const codigoCorto = pairingDigits.map((d) => d.value).join("");
    let pairing = null;
    if (/^\d{6}$/.test(codigoCorto)) {
      pairingStatus.textContent = "Comprobando el código…";
      pairingSaveButton.disabled = true;
      try {
        pairing = await window.HUMTAPBuzon.redeemShortCode(codigoCorto);
      } catch (err) {
        pairingStatus.textContent = "Ese código no vale o ha caducado. Genera otro en el receptor.";
        pairingSaveButton.disabled = false;
        return;
      }
      pairingSaveButton.disabled = false;
    }
    if (!pairing) {
      pairingStatus.textContent = "Completa los 6 dígitos que muestra el receptor de tu DAW.";
      return;
    }
    try {
      window.HUMTAPBuzon.savePairing(pairing);
    } catch (err) {
      pairingStatus.textContent = "No se pudo guardar en este dispositivo.";
      return;
    }
    studioPairing = pairing;
    closePairingDialog();
    syncExportControls(!trackStore.isEmpty(), trackStore.isEmpty() || isBusyState());
    statusText.textContent = "DAW emparejado. Ya puedes enviar con «Al DAW».";
  }

  function handleUnpair() {
    window.HUMTAPBuzon.clearPairing();
    studioPairing = null;
    closePairingDialog();
    syncExportControls(!trackStore.isEmpty(), trackStore.isEmpty() || isBusyState());
    statusText.textContent = "DAW desemparejado.";
  }

  async function handleSendToStudio() {
    if (trackStore.isEmpty()) {
      statusText.textContent = "No hay pistas grabadas para enviar.";
      return;
    }
    if (!studioPairing) {
      openPairingDialog();
      return;
    }

    let pkg;
    try {
      pkg = window.HUMTAPWavExporter.buildSessionZipPackage(
        trackStore.getAll(),
        currentBpm,
        4,
        new Date(),
        currentSignature().label
      );
    } catch (error) {
      statusText.textContent =
        "Error al preparar el envío: " + (error && error.message ? error.message : "no se pudo crear el paquete.");
      return;
    }

    shareButton.disabled = true;
    exportButton.disabled = true;
    studioSendButton.disabled = true;
    statusText.textContent = "Enviando al DAW…";
    try {
      await window.HUMTAPBuzon.sendToStudio(studioPairing, pkg.zipBytes);
      statusText.textContent =
        "En el buzón de tu DAW: mezcla + " + pkg.trackCount +
        (pkg.trackCount === 1 ? " pista" : " pistas") + " · " + currentBpm + " BPM";
    } catch (error) {
      statusText.textContent =
        error && error.status === 401
          ? "El buzón rechazó el emparejamiento. Vuelve a emparejar desde «DAW»."
          : "No se pudo llegar al buzón. Revisa la conexión y reinténtalo.";
    } finally {
      const hasTracks = !trackStore.isEmpty();
      syncExportControls(hasTracks, !hasTracks || isBusyState());
    }
  }

  function handleTap() {
    if (tapButton.disabled) {
      return;
    }

    const now = performance.now();
    metronome.playTapClick();
    tapButton.classList.add("is-tapped");
    if (tapFlashTimer) {
      window.clearTimeout(tapFlashTimer);
    }
    tapFlashTimer = window.setTimeout(() => {
      tapButton.classList.remove("is-tapped");
    }, 90);

    if (tapTimestamps.length > 0) {
      const delta = now - tapTimestamps[tapTimestamps.length - 1];
      if (delta > TAP_RESET_MS) {
        tapTimestamps = [now];
        return;
      }
      if (delta < TAP_DEBOUNCE_MS) {
        return;
      }
    }

    tapTimestamps.push(now);
    if (tapTimestamps.length > MAX_TAP_INTERVALS + 1) {
      tapTimestamps.shift();
    }

    if (tapTimestamps.length < 2) {
      return;
    }

    let totalInterval = 0;
    for (let i = 1; i < tapTimestamps.length; i += 1) {
      totalInterval += tapTimestamps[i] - tapTimestamps[i - 1];
    }

    // El TAP marca el pulso principal: en 6/8 es negra con puntillo,
    // así que el BPM de negra es 1.5 veces el pulso marcado.
    applyBpm(currentSignature().tapPulse * 60000 / (totalInterval / (tapTimestamps.length - 1)), true, true);
  }

  // Eventos de BPM y TAP
  bpmInput.addEventListener("input", () => {
    const typed = Number(bpmInput.value);
    if (Number.isFinite(typed) && typed >= MIN_BPM && typed <= MAX_BPM) {
      applyBpm(typed, false, true);
    }
  });

  bpmInput.addEventListener("change", () => {
    const typed = Number(bpmInput.value);
    if (!Number.isFinite(typed) || bpmInput.value.trim() === "") {
      bpmInput.value = String(currentBpm);
      return;
    }
    applyBpm(typed, true, true);
  });

  bpmInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      bpmInput.blur();
    }
  });

  tapButton.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    if (document.activeElement === bpmInput) {
      bpmInput.blur();
    }
    handleTap();
  });

  tapButton.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      handleTap();
    }
  });

  // Botón circular principal: siempre graba la 1ª capa o añade la siguiente capa (hasta 8)
  signatureButton.addEventListener("click", () => {
    if (isBusyState() || !trackStore.isEmpty()) return;
    setSignature(signatureIndex + 1, true);
    statusText.textContent = "Compás " + currentSignature().label + " · 4 compases";
  });

  metronomeButton.addEventListener("click", () => {
    if (isBusyState()) return;
    setMetronomeEnabled(!metronomeEnabled, true);
    statusText.textContent = metronomeEnabled
      ? "Metrónomo activo también durante la grabación."
      : "Metrónomo solo en la cuenta de entrada.";
  });

  if (monitorButton) {
    monitorButton.addEventListener("click", () => {
      if (isBusyState()) return;
      setMonitorEnabled(!monitorEnabled, true);
      statusText.textContent = monitorEnabled
        ? "Escucharás las capas anteriores mientras grabas. Usa auriculares."
        : "Capas anteriores en silencio mientras grabas.";
    });
  }

  mainButton.addEventListener("click", () => startCaptureFlow("add"));

  transportButton.addEventListener("click", handleTransportAction);
  rerecordButton.addEventListener("click", () => startCaptureFlow("rerecord"));
  undoButton.addEventListener("click", handleUndoLastTrack);
  deleteAllButton.addEventListener("click", handleDeleteAllClick);
  shareButton.addEventListener("click", handleShareSession);
  exportButton.addEventListener("click", handleExportZip);
  studioButton.addEventListener("click", openPairingDialog);
  studioSendButton.addEventListener("click", handleSendToStudio);
  pairingSaveButton.addEventListener("click", handleSavePairing);
  pairingCancelButton.addEventListener("click", closePairingDialog);
  pairingUnpairButton.addEventListener("click", handleUnpair);

  latencyDownBtn.addEventListener("click", () => adjustLatency(-LATENCY_STEP_MS));
  latencyUpBtn.addEventListener("click", () => adjustLatency(LATENCY_STEP_MS));
  calibrateButton.addEventListener("click", handleCalibrateLatency);

  // Al salir de la app (otra app, pantalla bloqueada o cierre) el sonido se calla:
  // el bucle se detiene y una toma o calibración en curso se cancela sin guardar.
  function stopSoundWhenLeaving() {
    if (appState === "playing" || appState === "calibrating" || isBusyState()) {
      handleTransportAction();
    }
    // Cinturón extra: suspender el reloj de audio calla cualquier resto programado.
    // Al volver, ensureAudioContext() lo reactiva con la siguiente acción del usuario.
    if (metronome.audioCtx && metronome.audioCtx.state === "running") {
      metronome.audioCtx.suspend();
    }
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") stopSoundWhenLeaving();
  });
  window.addEventListener("pagehide", stopSoundWhenLeaving);
  window.addEventListener("blur", stopSoundWhenLeaving);
  document.addEventListener("freeze", stopSoundWhenLeaving);

  /**
   * Restaura la sesión guardada en IndexedDB al abrir o recargar, sin iniciar reproducción.
   */
  async function restoreSavedSession() {
    if (!sessionStore.isSupported()) {
      return;
    }

    try {
      const saved = await sessionStore.loadSession();
      if (!saved || appState !== "idle_empty") {
        return;
      }

      const savedSignature = SIGNATURES.findIndex((sig) => sig.label === saved.signature);
      if (savedSignature >= 0) setSignature(savedSignature, false);

      if (typeof saved.bpm === "number") {
        applyBpm(saved.bpm, true, false);
      }

      if (loadStoredLatency() === null && typeof saved.latencyOffsetMs === "number") {
        latencyOffsetMs = clampLatency(saved.latencyOffsetMs);
        saveStoredLatency();
      }

      if (Array.isArray(saved.tracks) && saved.tracks.length > 0) {
        trackStore.restoreTracks(saved.tracks, saved.nextTrackNumber);
        refreshWaveformFromStore();
        appState = "idle_with_tracks";
        syncUIForState();

        const count = trackStore.getCount();
        statusText.textContent = "Sesión restaurada · " + count + (count === 1 ? " pista" : " pistas");
      } else {
        syncUIForState();
      }
    } catch (err) {
      statusText.textContent = "Aviso: no se pudo leer el guardado local (trabajando en memoria).";
    }
  }

  /**
   * Registra el service worker solo en HTTPS o localhost sin romper la app si falla.
   */
  function registerServiceWorker() {
    const isSecureContextForSw =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (!isSecureContextForSw || !("serviceWorker" in navigator)) {
      return;
    }

    navigator.serviceWorker.register("./sw.js").catch(() => {
      // Si el registro falla, HUMTAP sigue funcionando con normalidad
    });
  }

  // Estado inicial limpio + restauración local y registro PWA
  try {
    setMonitorEnabled(window.localStorage.getItem(MONITOR_STORAGE_KEY) === "on", false);
  } catch (err) {
    setMonitorEnabled(false, false);
  }
  try {
    setMetronomeEnabled(window.localStorage.getItem(METRONOME_STORAGE_KEY) !== "countin", false);
  } catch (err) {
    setMetronomeEnabled(true, false);
  }
  try {
    const storedSignature = SIGNATURES.findIndex(
      (sig) => sig.label === window.localStorage.getItem(SIGNATURE_STORAGE_KEY)
    );
    setSignature(storedSignature >= 0 ? storedSignature : 0, false);
  } catch (err) {
    setSignature(0, false);
  }
  const storedLatency = loadStoredLatency();
  if (storedLatency !== null) {
    latencyOffsetMs = storedLatency;
  }
  applyBpm(currentBpm, true, false);
  syncUIForState();
  restoreSavedSession();
  registerServiceWorker();
})();
