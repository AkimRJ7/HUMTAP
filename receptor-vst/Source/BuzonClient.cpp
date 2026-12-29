#include "BuzonClient.h"

#if JUCE_WINDOWS
 #include <windows.h>
 #include <winhttp.h>
 #include <bcrypt.h>
 #pragma comment(lib, "winhttp.lib")
 #pragma comment(lib, "bcrypt.lib")
#endif

namespace
{
juce::String base64Url(const void* datos, size_t bytes)
{
    return juce::Base64::toBase64(datos, bytes)
        .replaceCharacter('+', '-')
        .replaceCharacter('/', '_')
        .removeCharacters("=");
}

bool desdeBase64Url(const juce::String& texto, juce::MemoryBlock& salida)
{
    auto t = texto.replaceCharacter('-', '+').replaceCharacter('_', '/');
    while ((t.length() % 4) != 0)
        t += "=";
    juce::MemoryOutputStream out;
    if (!juce::Base64::convertFromBase64(out, t))
        return false;
    salida = out.getMemoryBlock();
    return true;
}

juce::var jsonDe(const juce::MemoryBlock& cuerpo)
{
    return juce::JSON::parse(juce::String::fromUTF8(
        static_cast<const char*>(cuerpo.getData()),
        static_cast<int>(cuerpo.getSize())));
}

#if JUCE_WINDOWS
struct Algoritmo
{
    BCRYPT_ALG_HANDLE handle = nullptr;
    ~Algoritmo() { if (handle != nullptr) BCryptCloseAlgorithmProvider(handle, 0); }
};

struct Clave
{
    BCRYPT_KEY_HANDLE handle = nullptr;
    ~Clave() { if (handle != nullptr) BCryptDestroyKey(handle); }
};

bool hmacSha256(const juce::MemoryBlock& clave, const void* datos, size_t bytes,
                juce::MemoryBlock& salida)
{
    Algoritmo alg;
    if (!BCRYPT_SUCCESS(BCryptOpenAlgorithmProvider(&alg.handle, BCRYPT_SHA256_ALGORITHM,
                                                    nullptr, BCRYPT_ALG_HANDLE_HMAC_FLAG)))
        return false;
    BCRYPT_HASH_HANDLE hash = nullptr;
    const bool ok = BCRYPT_SUCCESS(BCryptCreateHash(
                        alg.handle, &hash, nullptr, 0,
                        static_cast<PUCHAR>(const_cast<void*>(clave.getData())),
                        static_cast<ULONG>(clave.getSize()), 0))
                    && BCRYPT_SUCCESS(BCryptHashData(
                           hash, static_cast<PUCHAR>(const_cast<void*>(datos)),
                           static_cast<ULONG>(bytes), 0));
    salida.setSize(32);
    const bool okFin = ok && BCRYPT_SUCCESS(BCryptFinishHash(
                                 hash, static_cast<PUCHAR>(salida.getData()), 32, 0));
    if (hash != nullptr)
        BCryptDestroyHash(hash);
    return okFin;
}

// HKDF-SHA256 (RFC 5869) tal como lo usa WebCrypto en el móvil.
bool hkdfSha256(const juce::MemoryBlock& secreto, const juce::MemoryBlock& salt,
                const juce::String& info, juce::MemoryBlock& salida32)
{
    juce::MemoryBlock prk;
    if (!hmacSha256(salt, secreto.getData(), secreto.getSize(), prk))
        return false;
    juce::MemoryBlock datos;
    datos.append(info.toRawUTF8(), info.getNumBytesAsUTF8());
    const unsigned char uno = 1;
    datos.append(&uno, 1);
    return hmacSha256(prk, datos.getData(), datos.getSize(), salida32);
}
#endif
} // namespace

BuzonClient::BuzonClient()
{
    cargarAjustes();
}

juce::File BuzonClient::archivoAjustes()
{
    return juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
        .getChildFile("HUMTAP")
        .getChildFile("receptor.json");
}

juce::File BuzonClient::carpetaIdeas()
{
    return juce::File::getSpecialLocation(juce::File::userDocumentsDirectory)
        .getChildFile("HUMTAP")
        .getChildFile("ideas");
}

void BuzonClient::cargarAjustes()
{
    const auto archivo = archivoAjustes();
    if (!archivo.existsAsFile())
        return;
    const auto datos = juce::JSON::parse(archivo.loadFileAsString());
    auto* obj = datos.getDynamicObject();
    if (obj == nullptr)
        return;
    relayUrl = obj->getProperty("relayUrl").toString();
    mailboxId = obj->getProperty("mailboxId").toString();
    receiverToken = obj->getProperty("receiverToken").toString();
    codigo = obj->getProperty("codigoEmparejamiento").toString();
    clavePublicaX = obj->getProperty("clavePublicaX").toString();
    clavePublicaY = obj->getProperty("clavePublicaY").toString();
    clavePrivadaD = obj->getProperty("clavePrivadaD").toString();
    identidadValida = mailboxId.isNotEmpty() && receiverToken.isNotEmpty()
                      && clavePrivadaD.isNotEmpty() && codigo.isNotEmpty();
    if (identidadValida)
        ultimoEstado = juce::String::fromUTF8("Inbox ready. Send an idea from your phone with “To DAW”.");
}

bool BuzonClient::guardarAjustes() const
{
    auto* obj = new juce::DynamicObject();
    obj->setProperty("relayUrl", relayUrl);
    obj->setProperty("mailboxId", mailboxId);
    obj->setProperty("receiverToken", receiverToken);
    obj->setProperty("codigoEmparejamiento", codigo);
    obj->setProperty("clavePublicaX", clavePublicaX);
    obj->setProperty("clavePublicaY", clavePublicaY);
    obj->setProperty("clavePrivadaD", clavePrivadaD);
    const auto archivo = archivoAjustes();
    archivo.getParentDirectory().createDirectory();
    return archivo.replaceWithText(juce::JSON::toString(juce::var(obj)));
}

juce::String BuzonClient::generarCodigoEmparejamiento(const juce::String& senderToken) const
{
    auto* clave = new juce::DynamicObject();
    clave->setProperty("kty", "EC");
    clave->setProperty("crv", "P-256");
    clave->setProperty("x", clavePublicaX);
    clave->setProperty("y", clavePublicaY);
    clave->setProperty("ext", true);
    clave->setProperty("key_ops", juce::var(juce::Array<juce::var>()));

    auto* payload = new juce::DynamicObject();
    payload->setProperty("v", 1);
    payload->setProperty("relayUrl", relayUrl);
    payload->setProperty("mailboxId", mailboxId);
    payload->setProperty("senderToken", senderToken);
    payload->setProperty("receiverPublicKeyJwk", juce::var(clave));

    const auto json = juce::JSON::toString(juce::var(payload));
    return base64Url(json.toRawUTF8(), json.getNumBytesAsUTF8());
}

BuzonClient::RespuestaHttp BuzonClient::http(const juce::String& metodo,
                                             const juce::String& ruta,
                                             const juce::String& token,
                                             const juce::String& cuerpoJson) const
{
    RespuestaHttp respuesta;
#if JUCE_WINDOWS
    const juce::URL url(relayUrl + ruta);
    HINTERNET sesion = WinHttpOpen(L"HUMTAP-Receptor/0.2", WINHTTP_ACCESS_TYPE_DEFAULT_PROXY,
                                   WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
    if (sesion == nullptr)
        return respuesta;
    WinHttpSetTimeouts(sesion, 10000, 10000, 30000, 30000);

    HINTERNET conexion = WinHttpConnect(sesion, url.getDomain().toWideCharPointer(),
                                        INTERNET_DEFAULT_HTTPS_PORT, 0);
    if (conexion != nullptr)
    {
        const auto camino = url.getSubPath(false);
        HINTERNET peticion = WinHttpOpenRequest(
            conexion, metodo.toWideCharPointer(),
            ("/" + camino).toWideCharPointer(), nullptr, WINHTTP_NO_REFERER,
            WINHTTP_DEFAULT_ACCEPT_TYPES, WINHTTP_FLAG_SECURE);
        if (peticion != nullptr)
        {
            if (token.isNotEmpty())
            {
                const auto cabecera = "Authorization: Bearer " + token;
                WinHttpAddRequestHeaders(peticion, cabecera.toWideCharPointer(),
                                         static_cast<DWORD>(-1),
                                         WINHTTP_ADDREQ_FLAG_ADD);
            }
            const auto cuerpo = cuerpoJson.toUTF8();
            if (cuerpoJson.isNotEmpty())
                WinHttpAddRequestHeaders(peticion, L"Content-Type: application/json",
                                         static_cast<DWORD>(-1),
                                         WINHTTP_ADDREQ_FLAG_ADD);
            if (WinHttpSendRequest(
                    peticion, WINHTTP_NO_ADDITIONAL_HEADERS, 0,
                    cuerpoJson.isEmpty() ? WINHTTP_NO_REQUEST_DATA
                                         : const_cast<char*>(cuerpo.getAddress()),
                    static_cast<DWORD>(cuerpo.sizeInBytes() - 1),
                    static_cast<DWORD>(cuerpo.sizeInBytes() - 1), 0)
                && WinHttpReceiveResponse(peticion, nullptr))
            {
                DWORD codigoHttp = 0;
                DWORD tam = sizeof(codigoHttp);
                WinHttpQueryHeaders(peticion,
                                    WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                                    WINHTTP_HEADER_NAME_BY_INDEX, &codigoHttp, &tam,
                                    WINHTTP_NO_HEADER_INDEX);
                respuesta.status = static_cast<int>(codigoHttp);

                DWORD disponibles = 0;
                while (WinHttpQueryDataAvailable(peticion, &disponibles) && disponibles > 0)
                {
                    juce::HeapBlock<char> buffer(disponibles);
                    DWORD leidos = 0;
                    if (!WinHttpReadData(peticion, buffer, disponibles, &leidos) || leidos == 0)
                        break;
                    respuesta.cuerpo.append(buffer, leidos);
                }
            }
            WinHttpCloseHandle(peticion);
        }
        WinHttpCloseHandle(conexion);
    }
    WinHttpCloseHandle(sesion);
#else
    juce::ignoreUnused(metodo, ruta, token, cuerpoJson);
#endif
    return respuesta;
}

juce::String BuzonClient::crearBuzon(const juce::String& codigoActivacion)
{
#if !JUCE_WINDOWS
    juce::ignoreUnused(codigoActivacion);
    return "Solo Windows por ahora.";
#else
    // 1) Identidad ECDH P-256 generada en este PC.
    Algoritmo alg;
    if (!BCRYPT_SUCCESS(BCryptOpenAlgorithmProvider(&alg.handle, BCRYPT_ECDH_P256_ALGORITHM,
                                                    nullptr, 0)))
        return juce::String::fromUTF8("Could not open the cryptography provider.");
    Clave clave;
    if (!BCRYPT_SUCCESS(BCryptGenerateKeyPair(alg.handle, &clave.handle, 256, 0))
        || !BCRYPT_SUCCESS(BCryptFinalizeKeyPair(clave.handle, 0)))
        return "Could not create the identity.";

    ULONG bytesBlob = 0;
    BCryptExportKey(clave.handle, nullptr, BCRYPT_ECCPRIVATE_BLOB, nullptr, 0, &bytesBlob, 0);
    juce::MemoryBlock blob(bytesBlob);
    if (!BCRYPT_SUCCESS(BCryptExportKey(clave.handle, nullptr, BCRYPT_ECCPRIVATE_BLOB,
                                        static_cast<PUCHAR>(blob.getData()), bytesBlob,
                                        &bytesBlob, 0)))
        return "No se pudo exportar la identidad.";
    // BCRYPT_ECCKEY_BLOB (8 bytes) + X (32) + Y (32) + d (32)
    if (blob.getSize() < 8 + 96)
        return "Identidad inesperada.";
    const auto* datos = static_cast<const unsigned char*>(blob.getData());
    clavePublicaX = base64Url(datos + 8, 32);
    clavePublicaY = base64Url(datos + 40, 32);
    clavePrivadaD = base64Url(datos + 72, 32);

    // 2) Buzón en el relay y token de emisor para el móvil.
    const auto creado = http("POST", "/v1/mailboxes", codigoActivacion.trim());
    if (creado.status != 201)
        return juce::String::fromUTF8("The relay rejected inbox creation (HTTP ") + juce::String(creado.status)
               + juce::String::fromUTF8("). Revisa el código de activación.");
    const auto datosBuzon = jsonDe(creado.cuerpo);
    mailboxId = datosBuzon.getProperty("mailboxId", "").toString();
    receiverToken = datosBuzon.getProperty("receiverToken", "").toString();
    if (mailboxId.isEmpty() || receiverToken.isEmpty())
        return "Unexpected response from the relay.";

    const auto emisor = http("POST", "/v1/mailboxes/" + mailboxId + "/senders", receiverToken);
    if (emisor.status != 201)
        return "Could not create the pairing (HTTP " + juce::String(emisor.status) + ").";
    const auto senderToken = jsonDe(emisor.cuerpo).getProperty("senderToken", "").toString();
    if (senderToken.isEmpty())
        return "Unexpected response from the relay.";

    codigo = generarCodigoEmparejamiento(senderToken);
    identidadValida = true;
    if (!guardarAjustes())
        return juce::String::fromUTF8("Inbox created, but the identity could not be saved on this PC.");
    ultimoEstado = juce::String::fromUTF8("Inbox created. Enter the code in the DAW button on your phone.");
    return {};
#endif
}

bool BuzonClient::descifrarSobre(const juce::MemoryBlock& sobre,
                                 juce::MemoryBlock& claro) const
{
#if !JUCE_WINDOWS
    juce::ignoreUnused(sobre, claro);
    return false;
#else
    // Sobre HTB1: magic(4) + longitud cabecera BE(4) + cabecera JSON + cifrado
    if (sobre.getSize() < 8 || std::memcmp(sobre.getData(), "HTB1", 4) != 0)
        return false;
    const auto* bytes = static_cast<const unsigned char*>(sobre.getData());
    const juce::uint32 longitudCabecera = (static_cast<juce::uint32>(bytes[4]) << 24)
                                          | (static_cast<juce::uint32>(bytes[5]) << 16)
                                          | (static_cast<juce::uint32>(bytes[6]) << 8)
                                          | static_cast<juce::uint32>(bytes[7]);
    if (8 + longitudCabecera >= sobre.getSize())
        return false;
    const auto cabecera = juce::JSON::parse(juce::String::fromUTF8(
        reinterpret_cast<const char*>(bytes + 8), static_cast<int>(longitudCabecera)));
    const auto epk = cabecera.getProperty("epk", juce::var());
    juce::MemoryBlock efimeraX, efimeraY, salt, iv;
    if (!desdeBase64Url(epk.getProperty("x", "").toString(), efimeraX)
        || !desdeBase64Url(epk.getProperty("y", "").toString(), efimeraY)
        || !desdeBase64Url(cabecera.getProperty("salt", "").toString(), salt)
        || !desdeBase64Url(cabecera.getProperty("iv", "").toString(), iv)
        || efimeraX.getSize() != 32 || efimeraY.getSize() != 32 || iv.getSize() != 12)
        return false;

    juce::MemoryBlock xPropia, yPropia, dPropia;
    if (!desdeBase64Url(clavePublicaX, xPropia) || !desdeBase64Url(clavePublicaY, yPropia)
        || !desdeBase64Url(clavePrivadaD, dPropia))
        return false;

    Algoritmo algEcdh;
    if (!BCRYPT_SUCCESS(BCryptOpenAlgorithmProvider(&algEcdh.handle,
                                                    BCRYPT_ECDH_P256_ALGORITHM, nullptr, 0)))
        return false;

    auto importar = [&algEcdh](bool privada, const juce::MemoryBlock& x,
                               const juce::MemoryBlock& y, const juce::MemoryBlock& d,
                               Clave& destino) {
        juce::MemoryBlock blob;
        BCRYPT_ECCKEY_BLOB cab;
        cab.dwMagic = privada ? BCRYPT_ECDH_PRIVATE_P256_MAGIC : BCRYPT_ECDH_PUBLIC_P256_MAGIC;
        cab.cbKey = 32;
        blob.append(&cab, sizeof(cab));
        blob.append(x.getData(), 32);
        blob.append(y.getData(), 32);
        if (privada)
            blob.append(d.getData(), 32);
        return BCRYPT_SUCCESS(BCryptImportKeyPair(
            algEcdh.handle, nullptr,
            privada ? BCRYPT_ECCPRIVATE_BLOB : BCRYPT_ECCPUBLIC_BLOB, &destino.handle,
            static_cast<PUCHAR>(blob.getData()), static_cast<ULONG>(blob.getSize()), 0));
    };

    Clave privada, publicaEfimera;
    if (!importar(true, xPropia, yPropia, dPropia, privada)
        || !importar(false, efimeraX, efimeraY, {}, publicaEfimera))
        return false;

    BCRYPT_SECRET_HANDLE secreto = nullptr;
    if (!BCRYPT_SUCCESS(BCryptSecretAgreement(privada.handle, publicaEfimera.handle,
                                              &secreto, 0)))
        return false;
    juce::MemoryBlock secretoCrudo(32);
    ULONG escrito = 0;
    const bool okSecreto = BCRYPT_SUCCESS(BCryptDeriveKey(
        secreto, BCRYPT_KDF_RAW_SECRET, nullptr,
        static_cast<PUCHAR>(secretoCrudo.getData()), 32, &escrito, 0));
    BCryptDestroySecret(secreto);
    if (!okSecreto || escrito != 32)
        return false;
    // BCrypt devuelve el secreto en little-endian; WebCrypto, en big-endian.
    auto* s = static_cast<unsigned char*>(secretoCrudo.getData());
    std::reverse(s, s + 32);

    juce::MemoryBlock claveAes;
    if (!hkdfSha256(secretoCrudo, salt, "HUMTAP-BUZON-V1", claveAes))
        return false;

    const size_t inicioCifrado = 8 + longitudCabecera;
    const size_t bytesCifrado = sobre.getSize() - inicioCifrado;
    if (bytesCifrado <= 16)
        return false;
    const size_t bytesClaro = bytesCifrado - 16; // etiqueta GCM al final

    Algoritmo algAes;
    if (!BCRYPT_SUCCESS(BCryptOpenAlgorithmProvider(&algAes.handle, BCRYPT_AES_ALGORITHM,
                                                    nullptr, 0))
        || !BCRYPT_SUCCESS(BCryptSetProperty(
               algAes.handle, BCRYPT_CHAINING_MODE,
               reinterpret_cast<PUCHAR>(const_cast<wchar_t*>(BCRYPT_CHAIN_MODE_GCM)),
               sizeof(BCRYPT_CHAIN_MODE_GCM), 0)))
        return false;
    Clave clave;
    if (!BCRYPT_SUCCESS(BCryptGenerateSymmetricKey(
            algAes.handle, &clave.handle, nullptr, 0,
            static_cast<PUCHAR>(claveAes.getData()), 32, 0)))
        return false;

    BCRYPT_AUTHENTICATED_CIPHER_MODE_INFO info;
    BCRYPT_INIT_AUTH_MODE_INFO(info);
    info.pbNonce = static_cast<PUCHAR>(iv.getData());
    info.cbNonce = 12;
    info.pbTag = const_cast<PUCHAR>(bytes + inicioCifrado + bytesClaro);
    info.cbTag = 16;

    claro.setSize(bytesClaro);
    ULONG bytesSalida = 0;
    return BCRYPT_SUCCESS(BCryptDecrypt(
        clave.handle, const_cast<PUCHAR>(bytes + inicioCifrado),
        static_cast<ULONG>(bytesClaro), &info, nullptr, 0,
        static_cast<PUCHAR>(claro.getData()), static_cast<ULONG>(bytesClaro),
        &bytesSalida, 0));
#endif
}

int BuzonClient::recogerIdeas()
{
    if (!identidadValida)
    {
        ultimoEstado = juce::String::fromUTF8("Create your inbox first.");
        return -1;
    }
    const auto lista = http("GET", "/v1/mailboxes/" + mailboxId + "/packages", receiverToken);
    if (lista.status != 200)
    {
        ultimoEstado = juce::String::fromUTF8("Could not check the inbox (HTTP ") + juce::String(lista.status) + ").";
        return -1;
    }
    const auto paquetes = jsonDe(lista.cuerpo).getProperty("packages", juce::var());
    if (!paquetes.isArray() || paquetes.getArray()->isEmpty())
    {
        ultimoEstado = juce::String::fromUTF8("Inbox empty. Send an idea from your phone with “To DAW”.");
        return 0;
    }

    int recibidas = 0;
    for (const auto& paquete : *paquetes.getArray())
    {
        const auto packageId = paquete.getProperty("packageId", "").toString();
        if (packageId.isEmpty())
            continue;
        const auto ruta = "/v1/mailboxes/" + mailboxId + "/packages/" + packageId;
        const auto descarga = http("GET", ruta, receiverToken);
        if (descarga.status == 404)
            continue; // KV puede enseñar un paquete ya recogido
        if (descarga.status != 200)
        {
            ultimoEstado = "Error al descargar una idea (HTTP "
                           + juce::String(descarga.status) + ").";
            return recibidas > 0 ? recibidas : -1;
        }
        juce::MemoryBlock zipBytes;
        if (!descifrarSobre(descarga.cuerpo, zipBytes))
        {
            ultimoEstado = juce::String::fromUTF8("An idea could not be decrypted; it stays in the inbox.");
            return recibidas > 0 ? recibidas : -1;
        }

        const auto fecha = juce::Time::getCurrentTime().formatted("%Y-%m-%d_%H%M");
        const auto destino = carpetaIdeas().getChildFile(
            fecha + "_" + packageId.substring(0, 8));
        destino.createDirectory();

        juce::MemoryInputStream entrada(zipBytes, false);
        juce::ZipFile zip(entrada);
        bool ok = zip.getNumEntries() > 0;
        int bpmSesion = 0;
        for (int i = 0; i < zip.getNumEntries(); ++i)
        {
            const auto* entradaZip = zip.getEntry(i);
            if (entradaZip != nullptr
                && juce::File(entradaZip->filename).getFileName() == "sesion.json")
            {
                std::unique_ptr<juce::InputStream> flujo(zip.createStreamForEntry(i));
                if (flujo != nullptr)
                    bpmSesion = static_cast<int>(
                        juce::JSON::parse(flujo->readEntireStreamAsString())
                            .getProperty("bpm", 0));
            }
        }
        for (int i = 0; i < zip.getNumEntries() && ok; ++i)
        {
            const auto* entradaZip = zip.getEntry(i);
            std::unique_ptr<juce::InputStream> flujo(zip.createStreamForEntry(i));
            if (entradaZip == nullptr || flujo == nullptr)
            {
                ok = false;
                break;
            }
            auto nombreArchivo = juce::File(entradaZip->filename).getFileName();
            if (bpmSesion > 0 && nombreArchivo.endsWithIgnoreCase(".wav"))
                nombreArchivo = juce::String(bpmSesion) + "BPM_" + nombreArchivo;
            const auto archivo = destino.getChildFile(nombreArchivo);
            juce::FileOutputStream salida(archivo);
            ok = salida.openedOk() && salida.writeFromInputStream(*flujo, -1) > 0;
        }
        if (!ok)
        {
            ultimoEstado = juce::String::fromUTF8("An idea arrived damaged; it stays in the inbox.");
            return recibidas > 0 ? recibidas : -1;
        }

        http("DELETE", ruta, receiverToken); // confirmar entrega: se borra del buzón
        ++recibidas;
    }

    ultimoEstado = recibidas == 1
                       ? "1 new idea in your inbox."
                       : juce::String(recibidas) + " new idea(s) in your inbox.";
    return recibidas;
}

namespace
{
// Picos de un WAV PCM 16 bits mono (el formato que exporta HUMTAP),
// para dibujar la miniatura de la idea sin cargar un lector de audio.
juce::Array<float> picosDeWav(const juce::File& archivo, int columnas = 56)
{
    juce::Array<float> picos;
    juce::MemoryBlock datos;
    if (!archivo.loadFileAsData(datos) || datos.getSize() < 44)
        return picos;
    const auto* bytes = static_cast<const unsigned char*>(datos.getData());
    // Buscar el trozo "data" (puede haber trozos extra antes).
    size_t pos = 12;
    size_t inicio = 0;
    size_t tamano = 0;
    while (pos + 8 <= datos.getSize())
    {
        const auto tam = static_cast<size_t>(bytes[pos + 4])
                         | (static_cast<size_t>(bytes[pos + 5]) << 8)
                         | (static_cast<size_t>(bytes[pos + 6]) << 16)
                         | (static_cast<size_t>(bytes[pos + 7]) << 24);
        if (std::memcmp(bytes + pos, "data", 4) == 0)
        {
            inicio = pos + 8;
            tamano = juce::jmin(tam, datos.getSize() - inicio);
            break;
        }
        pos += 8 + tam + (tam % 2);
    }
    if (tamano < 2)
        return picos;
    const auto muestras = tamano / 2;
    for (int c = 0; c < columnas; ++c)
    {
        const auto desde = muestras * static_cast<size_t>(c) / columnas;
        const auto hasta = juce::jmax(desde + 1,
                                      muestras * static_cast<size_t>(c + 1) / columnas);
        float maximo = 0.0f;
        for (auto m = desde; m < hasta && m < muestras; m += 7)
        {
            const auto valor = static_cast<int16_t>(
                bytes[inicio + m * 2] | (bytes[inicio + m * 2 + 1] << 8));
            maximo = juce::jmax(maximo, std::abs(valor) / 32768.0f);
        }
        picos.add(juce::jlimit(0.04f, 1.0f, maximo));
    }
    return picos;
}
} // namespace

juce::Array<BuzonClient::Idea> BuzonClient::ideasGuardadas() const
{
    juce::Array<Idea> ideas;
    const auto carpeta = carpetaIdeas();
    if (!carpeta.isDirectory())
        return ideas;

    auto subcarpetas = carpeta.findChildFiles(juce::File::findDirectories, false);
    subcarpetas.sort();
    for (int i = subcarpetas.size() - 1; i >= 0; --i)
    {
        Idea idea;
        idea.carpeta = subcarpetas[i];
        idea.nombre = subcarpetas[i].getFileName();
        const auto sesionArchivo = subcarpetas[i].getChildFile("sesion.json");
        if (sesionArchivo.existsAsFile())
        {
            const auto sesion = juce::JSON::parse(sesionArchivo.loadFileAsString());
            idea.bpm = static_cast<int>(sesion.getProperty("bpm", 0));
            idea.compas = sesion.getProperty("compas", "4/4").toString();
            idea.compases = static_cast<int>(sesion.getProperty("compases", 4));
            idea.fecha = idea.nombre.substring(8, 10) + "/"
                         + idea.nombre.substring(5, 7)
                         + juce::String::fromUTF8(" · ")
                         + idea.nombre.substring(11, 13) + ":"
                         + idea.nombre.substring(13, 15);
            if (idea.bpm > 0)
                idea.nombre = idea.fecha + juce::String::fromUTF8("  ·  ")
                              + juce::String(idea.bpm) + " BPM";
        }
        auto wavs = subcarpetas[i].findChildFiles(juce::File::findFiles, false, "*.wav");
        wavs.sort();
        // La mezcla primero: es la idea completa; luego las pistas.
        for (const auto& wav : wavs)
            if (wav.getFileName().containsIgnoreCase("mezcla"))
                idea.archivos.add(wav.getFullPathName());
        for (const auto& wav : wavs)
            if (!wav.getFileName().containsIgnoreCase("mezcla"))
                idea.archivos.add(wav.getFullPathName());
        if (!idea.archivos.isEmpty())
        {
            idea.picos = picosDeWav(juce::File(idea.archivos[0]));
            ideas.add(idea);
        }
    }
    return ideas;
}

juce::String BuzonClient::generarCodigoCorto()
{
    if (!identidadValida)
    {
        ultimoEstado = juce::String::fromUTF8("Create your inbox first.");
        return {};
    }
    auto* cuerpo = new juce::DynamicObject();
    cuerpo->setProperty("payload", codigo);
    const auto respuesta = http("POST", "/v1/mailboxes/" + mailboxId + "/pairing-code",
                                receiverToken,
                                juce::JSON::toString(juce::var(cuerpo)));
    if (respuesta.status != 201)
    {
        ultimoEstado = juce::String::fromUTF8(
                           "Could not generate the code (HTTP ")
                       + juce::String(respuesta.status) + ").";
        return {};
    }
    const auto corto = jsonDe(respuesta.cuerpo).getProperty("code", "").toString();
    if (corto.length() != 6)
    {
        ultimoEstado = juce::String::fromUTF8("Unexpected response from the inbox.");
        return {};
    }
    ultimoEstado = juce::String::fromUTF8(
        "Enter this code in the DAW button on your phone. Expires in 10 minutes.");
    return corto.substring(0, 3) + " " + corto.substring(3);
}
