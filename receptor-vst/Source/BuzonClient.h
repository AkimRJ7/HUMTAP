#pragma once

#include <juce_core/juce_core.h>

// Cliente del buzón HUMTAP para el receptor VST (paso 3B).
//
// La identidad del receptor (clave privada ECDH P-256 y tokens) vive en
// ajustes globales del usuario (%APPDATA%/HUMTAP/receptor.json), nunca en
// el estado del proyecto del DAW. Las ideas recogidas se guardan en
// Documentos/HUMTAP/ideas/<fecha>_<paquete>/ como WAV sueltos, para que
// el DAW pueda referenciarlos desde una carpeta estable.
class BuzonClient
{
public:
    struct Idea
    {
        juce::File carpeta;
        juce::String nombre;
        juce::StringArray archivos; // rutas de los WAV, mezcla primero
        juce::String fecha;         // "29/12 · 11:30"
        int bpm = 0;
        juce::String compas = "4/4";
        int compases = 4;
        juce::Array<float> picos;   // forma de onda de la mezcla, 0..1
    };

    BuzonClient();

    bool tieneIdentidad() const { return identidadValida; }
    juce::String codigoEmparejamiento() const { return codigo; }
    juce::String estado() const { return ultimoEstado; }

    // Crea identidad + buzón en el relay y genera el código para el móvil.
    // codigoActivacion es el secreto de administración del relay, solo
    // necesario en esta primera creación. Devuelve "" si todo fue bien.
    juce::String crearBuzon(const juce::String& codigoActivacion);

    // Recoge los paquetes pendientes: descarga, descifra, descomprime y
    // confirma la entrega. Devuelve cuántas ideas nuevas llegaron, o -1
    // si hubo error (ver estado()).
    int recogerIdeas();

    // Genera un código de 6 dígitos (10 minutos, un solo uso) para
    // emparejar el móvil sin pegar el código largo. Devuelve el código
    // formateado "123 456" o "" si falló (ver estado()).
    juce::String generarCodigoCorto();

    juce::Array<Idea> ideasGuardadas() const;

private:
    struct RespuestaHttp
    {
        int status = 0;
        juce::MemoryBlock cuerpo;
    };

    static juce::File archivoAjustes();
    static juce::File carpetaIdeas();
    void cargarAjustes();
    bool guardarAjustes() const;
    juce::String generarCodigoEmparejamiento(const juce::String& senderToken) const;

    RespuestaHttp http(const juce::String& metodo, const juce::String& ruta,
                       const juce::String& token,
                       const juce::String& cuerpoJson = {}) const;
    bool descifrarSobre(const juce::MemoryBlock& sobre, juce::MemoryBlock& claro) const;

    bool identidadValida = false;
    juce::String relayUrl = "https://humtap-buzon.akimrj7.workers.dev";
    juce::String mailboxId;
    juce::String receiverToken;
    juce::String codigo;
    juce::String clavePublicaX; // base64url, 32 bytes
    juce::String clavePublicaY;
    juce::String clavePrivadaD; // base64url, 32 bytes; nunca sale del PC
    juce::String ultimoEstado;
};
