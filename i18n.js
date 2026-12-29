"use strict";
/* HUMTAP habla inglés por defecto (producto internacional) y español
   si el dispositivo está en español. Las cadenas fuente están en
   español; este módulo las traduce en el DOM, incluidos los mensajes
   de estado que la app escribe dinámicamente. */
(function () {
  const idioma = (navigator.language || "en").toLowerCase();
  if (idioma.startsWith("es")) return;
  document.documentElement.lang = "en";

  const exactas = {
    "Calibrar": "Calibrate", "Cerrar": "Close", "Desemparejar": "Unpair",
    "Emparejar": "Pair", "Enviar al DAW": "Send to DAW", "Latencia": "Latency",
    "Reposo": "Idle", "Saturación": "Clipping", "Al DAW": "To DAW",
    "Enviar": "Share", "Exportar": "Export", "Borrar todo": "Delete all",
    "¿Borrar todo?": "Delete all?", "Reproducir": "Play", "Detener": "Stop",
    "Grabando": "Recording", "Calibrando": "Calibrating",
    "Cuenta de entrada": "Count-in", "Cuenta…": "Count-in…",
    "Este móvil ya está emparejado con tu DAW.": "This phone is already paired with your DAW.",
    "Escribe el código de 6 dígitos que muestra el receptor de tu DAW. Solo se hace una vez; tus ideas viajarán cifradas a su buzón.":
      "Enter the 6-digit code shown by your DAW receiver. You only do this once; your ideas travel encrypted to its inbox.",
    "Completa los 6 dígitos que muestra el receptor de tu DAW.": "Enter all 6 digits shown by your DAW receiver.",
    "Comprobando el código…": "Checking the code…",
    "Ese código no vale o ha caducado. Genera otro en el receptor.": "That code is invalid or expired. Generate a new one in the receiver.",
    "DAW emparejado. Ya puedes enviar con «Al DAW».": "DAW paired. You can now send with “To DAW”.",
    "DAW desemparejado.": "DAW unpaired.",
    "No se pudo guardar en este dispositivo.": "Could not save on this device.",
    "No hay pistas grabadas para enviar.": "No recorded tracks to send.",
    "No hay pistas grabadas para exportar.": "No recorded tracks to export.",
    "Enviando al DAW…": "Sending to DAW…",
    "El buzón rechazó el emparejamiento. Vuelve a emparejar desde «DAW».": "The inbox rejected the pairing. Pair again from “DAW”.",
    "No se pudo llegar al buzón. Revisa la conexión y reinténtalo.": "Could not reach the inbox. Check your connection and retry.",
    "Este navegador no puede enviar archivos. Usa Exportar.": "This browser cannot share files. Use Export.",
    "Este dispositivo no acepta enviar estos WAV. Usa Exportar.": "This device cannot share these WAV files. Use Export.",
    "Envío cancelado. Tus pistas siguen aquí.": "Share cancelled. Your tracks are still here.",
    "No se pudo enviar. Prueba Exportar para descargar el ZIP.": "Could not share. Try Export to download the ZIP.",
    "Reproducción detenida.": "Playback stopped.",
    "Pidiendo permiso de micrófono…": "Asking for microphone permission…",
    "No se pudo acceder al micrófono.": "Could not access the microphone.",
    "Permiso de micrófono denegado. Latencia sin cambiar.": "Microphone permission denied. Latency unchanged.",
    "Permiso de micrófono denegado. Tus pistas anteriores siguen intactas.": "Microphone permission denied. Your previous tracks are intact.",
    "Prepárate: escucha el compás de cuenta": "Get ready: listen to the count-in bar",
    "Pulsa otra vez «¿Borrar todo?» para confirmar.": "Tap “Delete all?” again to confirm.",
    "Todas las pistas borradas. Ya puedes cambiar el BPM.": "All tracks deleted. You can change the BPM now.",
    "Pistas borradas en memoria, pero no se pudo limpiar el guardado local.": "Tracks deleted in memory, but local storage could not be cleared.",
    "Metrónomo activo también durante la grabación.": "Metronome also on while recording.",
    "Metrónomo solo en la cuenta de entrada.": "Metronome on count-in only.",
    "Compensación de latencia en 0 ms (sin desplazamiento).": "Latency compensation at 0 ms (no shift).",
    "Sin auriculares y con volumen: escuchando los clics por el altavoz…": "No headphones, volume up: listening for clicks through the speaker…",
    "Aviso: no se pudo guardar en el dispositivo (solo en memoria).": "Warning: could not save on this device (memory only).",
    "Listo para grabar la primera pista": "Ready to record your first track",
    "HUMTAP — grabadora multipista de ideas musicales": "HUMTAP — multitrack recorder for musical ideas"
  };

  const patrones = [
    [/^En el buzón de tu DAW: mezcla \+ (\d+) pistas? · (\d+) BPM$/, "In your DAW inbox: mix + $1 track(s) · $2 BPM"],
    [/^Enviado: mezcla \+ (\d+) pistas? · (\d+) BPM$/, "Shared: mix + $1 track(s) · $2 BPM"],
    [/^(\d+) \/ 8 pistas$/, "$1 / 8 tracks"],
    [/^— \/ 4 compases$/, "— / 4 bars"],
    [/^(\d+) compases · (.*)$/, "$1 bars · $2"],
    [/^Cuenta · (.*)$/, "Count-in · $1"],
    [/^Compás (.*)$/, "Bar $1"],
    [/^Grabando capa \((\d+)\/8\)$/, "Recording layer ($1/8)"],
    [/^Sesión restaurada · (.*)$/, "Session restored · $1"],
    [/^Máximo de (\d+) pistas alcanzado\.$/, "Maximum of $1 tracks reached."],
    [/^(.*) borrada\. Ya puedes cambiar el BPM\.$/, "$1 deleted. You can change the BPM now."],
    [/^Error al exportar: (.*)$/, "Export error: $1"],
    [/^Error al preparar el envío: (.*)$/, "Could not prepare the send: $1"],
    [/^No se pudo calibrar: (.*)$/, "Could not calibrate: $1"],
    [/^Latencia calibrada: \+(\d+) ms(.*)$/, "Latency calibrated: +$1 ms$2"],
    [/^Calibración cancelada\. Latencia sin cambiar: (.*)$/, "Calibration cancelled. Latency unchanged: $1"],
    [/compases/g, "bars"], [/pistas/g, "tracks"], [/pista/g, "track"],
    [/mezcla/g, "mix"], [/en bucle/g, "looping"]
  ];

  function traducir(texto) {
    const limpio = texto.trim();
    if (!limpio) return texto;
    if (exactas[limpio]) return texto.replace(limpio, exactas[limpio]);
    let salida = texto;
    for (const [patron, reemplazo] of patrones) salida = salida.replace(patron, reemplazo);
    return salida;
  }

  function recorrer(nodo) {
    if (nodo.nodeType === Node.TEXT_NODE) {
      const nuevo = traducir(nodo.nodeValue);
      if (nuevo !== nodo.nodeValue) nodo.nodeValue = nuevo;
      return;
    }
    if (nodo.nodeType !== Node.ELEMENT_NODE) return;
    for (const atributo of ["aria-label", "title", "placeholder"]) {
      const valor = nodo.getAttribute && nodo.getAttribute(atributo);
      if (valor) nodo.setAttribute(atributo, traducir(valor));
    }
    nodo.childNodes.forEach(recorrer);
  }

  recorrer(document.body);
  document.title = traducir(document.title);
  new MutationObserver((mutaciones) => {
    for (const m of mutaciones) {
      if (m.type === "characterData") recorrer(m.target);
      m.addedNodes && m.addedNodes.forEach(recorrer);
    }
  }).observe(document.body, { childList: true, characterData: true, subtree: true });
})();
