#include "PluginEditor.h"
#include "FuenteInter.h"

namespace
{
const juce::Colour acento { 0xff38bdf8 };
const juce::Colour acentoClaro { 0xff7dd3fc };
const juce::Colour acentoOscuro { 0xff0369a1 };
const juce::Colour rojoRec { 0xffef4444 };
const juce::Colour textoSuave { 0xff9db0c8 };
const juce::Colour textoTenue { 0xff647691 };

juce::Font fuente(float tamano, const char* base64)
{
    static juce::Typeface::Ptr regular, semibold, bold, extrabold;
    auto cargar = [](const char* datos) {
        juce::MemoryOutputStream salida;
        juce::Base64::convertFromBase64(salida, datos);
        return juce::Typeface::createSystemTypefaceFor(salida.getData(),
                                                       salida.getDataSize());
    };
    if (regular == nullptr)
    {
        regular = cargar(FuenteInter::interRegularBase64);
        semibold = cargar(FuenteInter::interSemiboldBase64);
        bold = cargar(FuenteInter::interBoldBase64);
        extrabold = cargar(FuenteInter::interExtraboldBase64);
    }
    juce::Typeface::Ptr elegida = regular;
    if (base64 == FuenteInter::interSemiboldBase64) elegida = semibold;
    if (base64 == FuenteInter::interBoldBase64) elegida = bold;
    if (base64 == FuenteInter::interExtraboldBase64) elegida = extrabold;
    return juce::Font(juce::FontOptions(elegida).withHeight(tamano));
}
juce::Font fRegular(float t) { return fuente(t, FuenteInter::interRegularBase64); }
juce::Font fSemi(float t) { return fuente(t, FuenteInter::interSemiboldBase64); }
juce::Font fBold(float t) { return fuente(t, FuenteInter::interBoldBase64); }
juce::Font fExtra(float t) { return fuente(t, FuenteInter::interExtraboldBase64); }

// Panel de cristal: cuerpo translúcido, luz especular arriba, borde con
// degradado y sombra profunda suave. Sin blur: capas y gradientes.
void cristal(juce::Graphics& g, juce::Rectangle<float> zona, float radio,
             float intensidad = 1.0f, bool resaltado = false)
{
    g.setColour(juce::Colours::black.withAlpha(0.45f * intensidad));
    g.fillRoundedRectangle(zona.translated(0.0f, 6.0f), radio);
    g.setColour(juce::Colours::black.withAlpha(0.25f * intensidad));
    g.fillRoundedRectangle(zona.translated(0.0f, 2.0f), radio);

    juce::ColourGradient cuerpo(
        juce::Colour(0xff22314d).withAlpha(resaltado ? 0.92f : 0.78f),
        zona.getX(), zona.getY(),
        juce::Colour(0xff0d1626).withAlpha(0.88f),
        zona.getX(), zona.getBottom(), false);
    g.setGradientFill(cuerpo);
    g.fillRoundedRectangle(zona, radio);

    // Reflejo diagonal tenue.
    juce::Graphics::ScopedSaveState estado(g);
    juce::Path recorte;
    recorte.addRoundedRectangle(zona, radio);
    g.reduceClipRegion(recorte);
    juce::ColourGradient reflejo(
        juce::Colours::white.withAlpha(0.07f * intensidad),
        zona.getX(), zona.getY(),
        juce::Colours::white.withAlpha(0.0f),
        zona.getX() + zona.getWidth() * 0.7f, zona.getBottom(), false);
    g.setGradientFill(reflejo);
    g.fillRect(zona);
    // Brillo interior superior.
    juce::ColourGradient brillo(
        juce::Colours::white.withAlpha(0.10f * intensidad),
        zona.getCentreX(), zona.getY(),
        juce::Colours::white.withAlpha(0.0f),
        zona.getCentreX(), zona.getY() + zona.getHeight() * 0.45f, false);
    g.setGradientFill(brillo);
    g.fillRect(zona);
    g.restoreState();

    // Borde: luz arriba, sombra abajo.
    juce::ColourGradient bordeGrad(
        (resaltado ? acentoClaro : juce::Colours::white).withAlpha(resaltado ? 0.85f : 0.28f),
        zona.getCentreX(), zona.getY(),
        juce::Colours::white.withAlpha(0.05f),
        zona.getCentreX(), zona.getBottom(), false);
    g.setGradientFill(bordeGrad);
    g.drawRoundedRectangle(zona.reduced(0.6f), radio, 1.1f);
    g.setColour(juce::Colours::white.withAlpha(0.35f * intensidad));
    g.drawLine(zona.getX() + radio, zona.getY() + 1.0f,
               zona.getRight() - radio, zona.getY() + 1.0f, 1.0f);
}

// Iconos vectoriales mínimos, trazo redondeado.
void iconoTelefono(juce::Graphics& g, juce::Rectangle<float> z, juce::Colour c)
{
    g.setColour(c);
    auto cuerpo = z.reduced(z.getWidth() * 0.28f, 1.0f);
    g.drawRoundedRectangle(cuerpo, 3.0f, 1.7f);
    g.drawLine(cuerpo.getCentreX() - 3.0f, cuerpo.getBottom() - 3.5f,
               cuerpo.getCentreX() + 3.0f, cuerpo.getBottom() - 3.5f, 1.7f);
}
void iconoSincronizar(juce::Graphics& g, juce::Rectangle<float> z, juce::Colour c,
                      float giro)
{
    g.setColour(c);
    juce::Path arco;
    arco.addCentredArc(z.getCentreX(), z.getCentreY(), z.getWidth() * 0.36f,
                       z.getHeight() * 0.36f, giro, 0.4f, 5.2f, true);
    g.strokePath(arco, juce::PathStrokeType(1.8f, juce::PathStrokeType::curved,
                                            juce::PathStrokeType::rounded));
    const auto punta = arco.getPointAlongPath(arco.getLength());
    juce::Path flecha;
    flecha.startNewSubPath(punta.x - 4.5f, punta.y - 0.5f);
    flecha.lineTo(punta.x + 0.5f, punta.y + 0.5f);
    flecha.lineTo(punta.x - 0.5f, punta.y + 5.0f);
    g.strokePath(flecha, juce::PathStrokeType(1.8f, juce::PathStrokeType::curved,
                                              juce::PathStrokeType::rounded));
}
void iconoCopiar(juce::Graphics& g, juce::Rectangle<float> z, juce::Colour c)
{
    g.setColour(c);
    g.drawRoundedRectangle(z.reduced(4.0f, 4.0f).translated(2.5f, -2.5f), 3.0f, 1.6f);
    g.drawRoundedRectangle(z.reduced(4.0f, 4.0f).translated(-2.5f, 2.5f), 3.0f, 1.6f);
}
void iconoCheck(juce::Graphics& g, juce::Rectangle<float> z, juce::Colour c)
{
    g.setColour(c);
    juce::Path p;
    p.startNewSubPath(z.getX() + 3.0f, z.getCentreY());
    p.lineTo(z.getCentreX() - 1.0f, z.getBottom() - 4.0f);
    p.lineTo(z.getRight() - 3.0f, z.getY() + 4.0f);
    g.strokePath(p, juce::PathStrokeType(2.0f, juce::PathStrokeType::curved,
                                         juce::PathStrokeType::rounded));
}

float suave(float t) // ease-out cúbico
{
    t = juce::jlimit(0.0f, 1.0f, t);
    const auto u = 1.0f - t;
    return 1.0f - u * u * u;
}
} // namespace

HumtapReceptorEditor::HumtapReceptorEditor(HumtapReceptorProcessor& p)
    : AudioProcessorEditor(&p), procesador(p)
{
    campoActivacion.setPasswordCharacter(0x2022);
    campoActivacion.setFont(fRegular(15.0f));
    campoActivacion.setColour(juce::TextEditor::backgroundColourId,
                              juce::Colour(0xff0d1626));
    campoActivacion.setColour(juce::TextEditor::textColourId, juce::Colours::white);
    campoActivacion.setColour(juce::TextEditor::outlineColourId,
                              juce::Colours::white.withAlpha(0.18f));
    campoActivacion.setColour(juce::TextEditor::focusedOutlineColourId, acento);
    addAndMakeVisible(campoActivacion);

    setResizable(true, true);
    setResizeLimits(400, 520, 580, 860);
    setSize(440, 640);
    inicioAnimacion = juce::Time::currentTimeMillis();
    refrescar();
    startTimerHz(60);
    if (buzon.tieneIdentidad())
        enSegundoPlano([this] { buzon.recogerIdeas(); });
}

HumtapReceptorEditor::~HumtapReceptorEditor()
{
    stopTimer();
}

void HumtapReceptorEditor::enSegundoPlano(std::function<void()> trabajo)
{
    if (ocupado)
        return;
    ocupado = true;
    ultimoRecoger = juce::Time::currentTimeMillis();
    juce::Thread::launch([this, trabajo] {
        trabajo();
        juce::MessageManager::callAsync([this] {
            ocupado = false;
            refrescar();
        });
    });
    repaint();
}

void HumtapReceptorEditor::timerCallback()
{
    static int fotogramas = 0;
    ++fotogramas;
    // Recogida automática cada 20 s, como antes.
    if (fotogramas % 1200 == 0 && buzon.tieneIdentidad() && !ocupado)
        enSegundoPlano([this] { buzon.recogerIdeas(); });

    bool animando = ocupado || filaResaltada >= 0 || zonaHover >= 0
                    || std::abs(desplazamientoObjetivo - desplazamiento) > 0.1f
                    || juce::Time::currentTimeMillis() - inicioAnimacion < 900
                    || juce::Time::currentTimeMillis() < copiadoHasta;
    desplazamiento += (desplazamientoObjetivo - desplazamiento) * 0.18f;
    if (animando)
        repaint();
}

void HumtapReceptorEditor::refrescar()
{
    if (!ocupado && buzon.estado().isNotEmpty())
        mensajeEstado = buzon.estado();
    recalcularZonas();
    repaint();
}

void HumtapReceptorEditor::resized()
{
    recalcularZonas();
}

void HumtapReceptorEditor::recalcularZonas()
{
    auto area = getLocalBounds().reduced(22, 0);
    area.removeFromTop(104); // cabecera
    const bool conBuzon = buzon.tieneIdentidad();
    campoActivacion.setVisible(!conBuzon);
    if (!conBuzon)
    {
        area.removeFromTop(30);
        campoActivacion.setBounds(area.removeFromTop(46));
        area.removeFromTop(12);
        zonaCrear = area.removeFromTop(50);
        zonaPrimaria = zonaSecundaria = zonaCopiar = {};
        zonaLista = {};
        filas.clear();
        return;
    }
    zonaCrear = {};
    if (textoCodigoCorto.isNotEmpty())
        area.removeFromTop(78);
    auto fila = area.removeFromTop(52);
    zonaPrimaria = fila.removeFromLeft(fila.getWidth() * 58 / 100 - 5);
    fila.removeFromLeft(10);
    zonaSecundaria = fila;
    area.removeFromTop(10);
    zonaCopiar = area.removeFromTop(36);
    area.removeFromTop(20);
    area.removeFromTop(22); // etiqueta TUS IDEAS
    zonaLista = area;

    filas.clear();
    const auto ahora = juce::Time::currentTimeMillis();
    int y = 0;
    for (const auto& idea : buzon.ideasGuardadas())
    {
        FilaIdea filaIdea;
        filaIdea.zona = { zonaLista.getX(), y, zonaLista.getWidth(), 108 };
        filaIdea.idea = idea;
        filaIdea.esNueva = ahora - idea.carpeta.getLastModificationTime().toMilliseconds()
                           < 15 * 60 * 1000;
        filas.add(filaIdea);
        y += 118;
    }
    const auto maxDespl = juce::jmax(0, y - 10 - zonaLista.getHeight());
    desplazamientoObjetivo = juce::jlimit(0.0f, static_cast<float>(maxDespl),
                                          desplazamientoObjetivo);
}

juce::Image HumtapReceptorEditor::crearFondo() const
{
    juce::Image imagen(juce::Image::ARGB, getWidth(), getHeight(), true);
    juce::Graphics g(imagen);
    juce::ColourGradient base(juce::Colour(0xff0e1728), 0, 0,
                              juce::Colour(0xff05080f), 0,
                              static_cast<float>(getHeight()), false);
    g.setGradientFill(base);
    g.fillAll();
    // Halo ambiental cian tras la cabecera.
    juce::ColourGradient halo(acento.withAlpha(0.20f),
                              static_cast<float>(getWidth()) * 0.5f, -40.0f,
                              acento.withAlpha(0.0f),
                              static_cast<float>(getWidth()) * 0.5f, 300.0f, true);
    g.setGradientFill(halo);
    g.fillRect(getLocalBounds());
    // Retícula de Playlist casi invisible.
    g.setColour(juce::Colours::white.withAlpha(0.028f));
    for (int x = 22; x < getWidth(); x += 44)
        g.drawVerticalLine(x, 0.0f, static_cast<float>(getHeight()));
    for (int y = 0; y < getHeight(); y += 44)
        g.drawHorizontalLine(y, 0.0f, static_cast<float>(getWidth()));
    // Grano finísimo determinista.
    juce::Random aleatorio(12345);
    for (int i = 0; i < getWidth() * getHeight() / 90; ++i)
    {
        g.setColour(juce::Colours::white.withAlpha(aleatorio.nextFloat() * 0.035f));
        g.fillRect(aleatorio.nextInt(getWidth()), aleatorio.nextInt(getHeight()), 1, 1);
    }
    // Viñeta.
    juce::ColourGradient vineta(juce::Colours::transparentBlack,
                                static_cast<float>(getWidth()) * 0.5f,
                                static_cast<float>(getHeight()) * 0.42f,
                                juce::Colours::black.withAlpha(0.5f),
                                static_cast<float>(getWidth()) * 0.5f,
                                static_cast<float>(getHeight()), true);
    g.setGradientFill(vineta);
    g.fillRect(getLocalBounds());
    return imagen;
}

void HumtapReceptorEditor::paint(juce::Graphics& g)
{
    if (fondoCache.isNull() || fondoTamano != getLocalBounds())
    {
        fondoCache = crearFondo();
        fondoTamano = getLocalBounds();
    }
    g.drawImageAt(fondoCache, 0, 0);

    const auto ahora = juce::Time::currentTimeMillis();
    const bool conBuzon = buzon.tieneIdentidad();

    // ---- Cabecera: marca, subtítulo y píldora de estado ----
    g.setColour(rojoRec);
    g.fillEllipse(24.0f, 30.0f, 11.0f, 11.0f);
    g.setColour(rojoRec.withAlpha(0.25f));
    g.fillEllipse(20.5f, 26.5f, 18.0f, 18.0f);
    g.setColour(juce::Colours::white);
    g.setFont(fExtra(24.0f));
    g.drawText("HUMTAP", 44, 18, 180, 34, juce::Justification::centredLeft);
    g.setColour(textoSuave);
    g.setFont(fRegular(12.5f));
    g.drawText(juce::String::fromUTF8("Tus ideas, directas a la Playlist"),
               45, 50, 240, 20, juce::Justification::centredLeft);

    // Píldora de estado con pulso.
    const juce::String estadoTexto = !conBuzon
        ? juce::String::fromUTF8("Sin emparejar")
        : ocupado ? "Recogiendo" : "Conectado";
    const auto colorEstado = !conBuzon ? textoTenue : acento;
    g.setFont(fSemi(12.0f));
    const auto anchoPildora = 34 + g.getCurrentFont().getStringWidth(estadoTexto);
    juce::Rectangle<float> pildora(static_cast<float>(getWidth() - 22 - anchoPildora),
                                   24.0f, static_cast<float>(anchoPildora), 30.0f);
    cristal(g, pildora, 15.0f, 0.7f);
    const auto pulso = 0.55f + 0.45f * std::sin(static_cast<float>(ahora % 1600)
                                                 / 1600.0f * juce::MathConstants<float>::twoPi);
    g.setColour(colorEstado.withAlpha(conBuzon ? pulso : 0.8f));
    g.fillEllipse(pildora.getX() + 12.0f, pildora.getCentreY() - 4.0f, 8.0f, 8.0f);
    g.setColour(juce::Colours::white);
    g.drawText(estadoTexto, pildora.withTrimmedLeft(26).toNearestInt(),
               juce::Justification::centredLeft);

    // Mensaje de estado bajo la cabecera.
    if (mensajeEstado.isNotEmpty())
    {
        g.setColour(textoSuave);
        g.setFont(fRegular(12.5f));
        g.drawText(mensajeEstado, 22, 76, getWidth() - 44, 22,
                   juce::Justification::centred);
    }

    if (!conBuzon)
    {
        g.setColour(textoSuave);
        g.setFont(fRegular(13.0f));
        g.drawText(juce::String::fromUTF8(
                       "Pega tu código de activación para crear tu buzón:"),
                   22, 108, getWidth() - 44, 22, juce::Justification::centredLeft);
        dibujarBoton(g, zonaCrear, juce::String::fromUTF8("Crear mi buzón"),
                     true, 3, ahora);
        return;
    }

    // ---- Código corto en casillas de cristal ----
    if (textoCodigoCorto.isNotEmpty())
    {
        const auto digitos = textoCodigoCorto.removeCharacters(" ");
        const float lado = 46.0f;
        const float hueco = 8.0f;
        float x = (static_cast<float>(getWidth())
                   - (lado * 6 + hueco * 5 + 18.0f)) / 2.0f;
        for (int i = 0; i < 6 && i < digitos.length(); ++i)
        {
            if (i == 3) x += 18.0f;
            juce::Rectangle<float> casilla(x, 104.0f, lado, 58.0f);
            cristal(g, casilla, 13.0f, 1.0f, true);
            g.setColour(acentoClaro);
            g.setFont(fExtra(30.0f));
            g.drawText(digitos.substring(i, i + 1), casilla.toNearestInt(),
                       juce::Justification::centred);
            x += lado + hueco;
        }
    }

    // ---- Acciones: recoger es la principal ya emparejado ----
    dibujarBoton(g, zonaPrimaria, "Recoger ahora", true, 0, ahora);
    dibujarBoton(g, zonaSecundaria, "Emparejar", false, 1, ahora);

    // Copiar código largo, discreto, con confirmación breve.
    {
        const bool copiado = ahora < copiadoHasta;
        auto zona = zonaCopiar.toFloat();
        if (zonaHover == 2 || copiado)
            cristal(g, zona, 12.0f, 0.55f, copiado);
        const auto color = copiado ? acentoClaro : textoSuave;
        auto contenido = zona.reduced(14.0f, 0.0f);
        if (copiado)
            iconoCheck(g, contenido.removeFromLeft(22.0f).reduced(0.0f, 7.0f), color);
        else
            iconoCopiar(g, contenido.removeFromLeft(22.0f).reduced(0.0f, 7.0f), color);
        g.setColour(color);
        g.setFont(fSemi(12.5f));
        g.drawText(copiado ? "Copiado"
                           : juce::String::fromUTF8("Copiar código largo"),
                   contenido.withTrimmedLeft(8.0f).toNearestInt(),
                   juce::Justification::centredLeft);
    }

    // ---- Bandeja ----
    g.setColour(textoTenue);
    g.setFont(fBold(11.0f));
    g.drawText("TUS IDEAS", zonaLista.getX(), zonaLista.getY() - 24, 120, 18,
               juce::Justification::centredLeft);
    int nuevas = 0;
    for (const auto& f : filas)
        if (f.esNueva) ++nuevas;
    if (nuevas > 0)
    {
        juce::Rectangle<float> insignia(
            static_cast<float>(zonaLista.getX() + 78),
            static_cast<float>(zonaLista.getY() - 25), 24.0f, 19.0f);
        g.setColour(acento);
        g.fillRoundedRectangle(insignia, 9.5f);
        g.setColour(juce::Colour(0xff06283d));
        g.setFont(fBold(11.5f));
        g.drawText(juce::String(nuevas), insignia.toNearestInt(),
                   juce::Justification::centred);
    }
    g.setColour(textoTenue);
    g.setFont(fRegular(11.5f));
    g.drawText(juce::String::fromUTF8("Arrastra una idea a la Playlist"),
               zonaLista.getRight() - 220, zonaLista.getY() - 24, 220, 18,
               juce::Justification::centredRight);

    // Lista con desplazamiento y entrada escalonada.
    juce::Graphics::ScopedSaveState recorteLista(g);
    g.reduceClipRegion(zonaLista);
    const auto progresoEntrada = static_cast<float>(ahora - inicioAnimacion);
    for (int i = 0; i < filas.size(); ++i)
    {
        const auto& fila = filas[i];
        auto zona = fila.zona.translated(0, zonaLista.getY()
                                              - static_cast<int>(desplazamiento));
        if (zona.getBottom() < zonaLista.getY() || zona.getY() > zonaLista.getBottom())
            continue;
        const auto entrada = suave((progresoEntrada - static_cast<float>(i) * 70.0f)
                                   / 450.0f);
        const bool resaltada = i == filaResaltada;
        auto zonaF = zona.toFloat().translated(0.0f, (1.0f - entrada) * 16.0f
                                                          - (resaltada ? 2.0f : 0.0f));
        g.setOpacity(entrada);
        cristal(g, zonaF, 18.0f, 1.0f, resaltada);

        auto interior = zonaF.reduced(18.0f, 13.0f);
        // BPM integrado a la derecha.
        auto bloqueBpm = interior.removeFromRight(72.0f);
        g.setColour(juce::Colours::white);
        g.setFont(fExtra(27.0f));
        g.drawText(fila.idea.bpm > 0 ? juce::String(fila.idea.bpm) : "--",
                   bloqueBpm.removeFromTop(34.0f).toNearestInt(),
                   juce::Justification::centredRight);
        g.setColour(textoTenue);
        g.setFont(fBold(10.0f));
        g.drawText("BPM", bloqueBpm.removeFromTop(14.0f).toNearestInt(),
                   juce::Justification::topRight);
        if (fila.esNueva)
        {
            juce::Rectangle<float> nueva(bloqueBpm.getRight() - 46.0f,
                                         bloqueBpm.getY() + 4.0f, 46.0f, 19.0f);
            g.setColour(acento.withAlpha(0.18f));
            g.fillRoundedRectangle(nueva, 9.5f);
            g.setColour(acentoClaro);
            g.setFont(fBold(10.5f));
            g.drawText("NUEVA", nueva.toNearestInt(), juce::Justification::centred);
        }

        // Fecha y metadatos.
        g.setColour(juce::Colours::white);
        g.setFont(fSemi(14.5f));
        g.drawText(fila.idea.fecha.isNotEmpty() ? fila.idea.fecha : fila.idea.nombre,
                   interior.removeFromTop(21.0f).toNearestInt(),
                   juce::Justification::centredLeft);
        g.setColour(textoSuave);
        g.setFont(fRegular(12.0f));
        g.drawText(fila.idea.compas + juce::String::fromUTF8("  ·  ")
                       + juce::String(fila.idea.compases) + " compases"
                       + juce::String::fromUTF8("  ·  ")
                       + juce::String(fila.idea.archivos.size())
                       + (fila.idea.archivos.size() == 1 ? " WAV" : " WAVs"),
                   interior.removeFromTop(18.0f).toNearestInt(),
                   juce::Justification::centredLeft);

        // Forma de onda rellena, espejada, con degradado.
        auto onda = interior.removeFromTop(34.0f);
        if (!fila.idea.picos.isEmpty())
        {
            juce::Path forma;
            const auto paso = onda.getWidth()
                              / static_cast<float>(fila.idea.picos.size() - 1);
            for (int c = 0; c < fila.idea.picos.size(); ++c)
            {
                const auto x = onda.getX() + paso * static_cast<float>(c);
                const auto y = onda.getCentreY()
                               - fila.idea.picos[c] * onda.getHeight() * 0.5f;
                if (c == 0) forma.startNewSubPath(x, y);
                else forma.lineTo(x, y);
            }
            for (int c = fila.idea.picos.size() - 1; c >= 0; --c)
            {
                const auto x = onda.getX() + paso * static_cast<float>(c);
                const auto y = onda.getCentreY()
                               + fila.idea.picos[c] * onda.getHeight() * 0.5f;
                forma.lineTo(x, y);
            }
            forma.closeSubPath();
            juce::ColourGradient gradOnda(
                acentoClaro.withAlpha(resaltada ? 0.95f : 0.8f),
                onda.getX(), onda.getY(),
                acentoOscuro.withAlpha(0.75f), onda.getX(), onda.getBottom(), false);
            g.setGradientFill(gradOnda);
            g.fillPath(forma);
            g.setColour(juce::Colours::white.withAlpha(0.35f));
            g.drawHorizontalLine(static_cast<int>(onda.getCentreY()),
                                 onda.getX(), onda.getRight());
        }

        // Asa de arrastre.
        g.setColour(resaltada ? acentoClaro : textoTenue);
        for (int d = 0; d < 3; ++d)
            for (int col = 0; col < 2; ++col)
                g.fillEllipse(zonaF.getRight() - 15.0f + col * 6.0f,
                              zonaF.getCentreY() - 10.0f + d * 9.0f, 3.6f, 3.6f);
        g.setOpacity(1.0f);
    }
    g.restoreState();

    if (filas.isEmpty())
    {
        auto vacio = zonaLista.toFloat().reduced(0.0f, 10.0f);
        cristal(g, vacio.withHeight(150.0f), 18.0f, 0.7f);
        g.setColour(textoSuave);
        g.setFont(fSemi(14.0f));
        g.drawText(juce::String::fromUTF8("Tu bandeja está vacía"),
                   vacio.removeFromTop(84.0f).toNearestInt(),
                   juce::Justification::centredBottom);
        g.setColour(textoTenue);
        g.setFont(fRegular(12.5f));
        g.drawText(juce::String::fromUTF8("Graba una idea en el móvil y pulsa «Al DAW»."),
                   vacio.removeFromTop(30.0f).toNearestInt(),
                   juce::Justification::centredTop);
    }

    // Barra de desplazamiento fina.
    const auto contenidoAlto = filas.size() * 118 - 10;
    if (contenidoAlto > zonaLista.getHeight())
    {
        const auto proporcion = static_cast<float>(zonaLista.getHeight())
                                / static_cast<float>(contenidoAlto);
        const auto altoPulgar = juce::jmax(36.0f, zonaLista.getHeight() * proporcion);
        const auto recorrido = static_cast<float>(zonaLista.getHeight()) - altoPulgar;
        const auto avance = desplazamiento
                            / static_cast<float>(contenidoAlto - zonaLista.getHeight());
        juce::Rectangle<float> pulgar(static_cast<float>(getWidth() - 9),
                                      static_cast<float>(zonaLista.getY())
                                          + recorrido * juce::jlimit(0.0f, 1.0f, avance),
                                      4.0f, altoPulgar);
        g.setColour(acento.withAlpha(0.45f));
        g.fillRoundedRectangle(pulgar, 2.0f);
    }

    // Barrido de luz mientras recoge.
    if (ocupado)
    {
        const auto t = static_cast<float>((ahora - ultimoRecoger) % 1400) / 1400.0f;
        const auto x = -120.0f + t * (static_cast<float>(getWidth()) + 240.0f);
        juce::ColourGradient barrido(
            acento.withAlpha(0.0f), x - 90.0f, 0.0f,
            acento.withAlpha(0.10f), x, 0.0f, false);
        g.setGradientFill(barrido);
        g.fillRect(juce::Rectangle<float>(x - 90.0f, 0.0f, 90.0f,
                                          static_cast<float>(getHeight())));
        juce::ColourGradient barrido2(
            acento.withAlpha(0.10f), x, 0.0f,
            acento.withAlpha(0.0f), x + 90.0f, 0.0f, false);
        g.setGradientFill(barrido2);
        g.fillRect(juce::Rectangle<float>(x, 0.0f, 90.0f,
                                          static_cast<float>(getHeight())));
    }
}

void HumtapReceptorEditor::dibujarBoton(juce::Graphics& g,
                                        juce::Rectangle<int> zonaInt,
                                        const juce::String& texto, bool principal,
                                        int id, juce::int64 ahora)
{
    if (zonaInt.isEmpty())
        return;
    auto zona = zonaInt.toFloat();
    const bool hover = zonaHover == id;
    const bool pulsado = zonaPulsada == id;
    if (pulsado)
        zona = zona.reduced(1.0f).translated(0.0f, 1.0f);

    if (principal)
    {
        g.setColour(acento.withAlpha(hover ? 0.45f : 0.28f));
        g.fillRoundedRectangle(zona.translated(0.0f, 5.0f).expanded(2.0f, 0.0f), 16.0f);
        juce::ColourGradient cuerpo(acentoClaro, zona.getX(), zona.getY(),
                                    acentoOscuro, zona.getX(), zona.getBottom(), false);
        g.setGradientFill(cuerpo);
        g.fillRoundedRectangle(zona, 15.0f);
        g.setColour(juce::Colours::white.withAlpha(0.55f));
        g.drawLine(zona.getX() + 15.0f, zona.getY() + 1.0f,
                   zona.getRight() - 15.0f, zona.getY() + 1.0f, 1.0f);
    }
    else
    {
        cristal(g, zona, 15.0f, 0.9f, hover);
    }

    const auto color = principal ? juce::Colour(0xff06283d) : juce::Colours::white;
    const auto anchoTexto = fSemi(14.5f).getStringWidth(texto);
    auto contenido = zona.withSizeKeepingCentre(anchoTexto + 34.0f, zona.getHeight());
    auto icono = contenido.removeFromLeft(24.0f).reduced(0.0f, 13.0f);
    if (id == 0)
        iconoSincronizar(g, icono, color,
                         ocupado ? static_cast<float>(ahora % 900) / 900.0f
                                      * juce::MathConstants<float>::twoPi
                                 : 0.0f);
    else if (id == 1)
        iconoTelefono(g, icono, color);
    g.setColour(color);
    g.setFont(fSemi(14.5f));
    g.drawText(texto, contenido.withTrimmedLeft(8.0f).toNearestInt(),
               juce::Justification::centredLeft);
}

int HumtapReceptorEditor::zonaEn(juce::Point<int> punto) const
{
    if (zonaPrimaria.contains(punto)) return 0;
    if (zonaSecundaria.contains(punto)) return 1;
    if (zonaCopiar.contains(punto)) return 2;
    if (zonaCrear.contains(punto)) return 3;
    return -1;
}

void HumtapReceptorEditor::mouseDown(const juce::MouseEvent& evento)
{
    arrastreIniciado = false;
    zonaPulsada = zonaEn(evento.getPosition());
    repaint();
}

void HumtapReceptorEditor::mouseUp(const juce::MouseEvent& evento)
{
    const auto soltada = zonaEn(evento.getPosition());
    const auto pulsada = zonaPulsada;
    zonaPulsada = -1;
    repaint();
    if (soltada != pulsada || soltada < 0)
        return;
    if (soltada == 0)
        enSegundoPlano([this] { buzon.recogerIdeas(); });
    else if (soltada == 1)
        enSegundoPlano([this] { textoCodigoCorto = buzon.generarCodigoCorto(); });
    else if (soltada == 2)
    {
        juce::SystemClipboard::copyTextToClipboard(buzon.codigoEmparejamiento());
        copiadoHasta = juce::Time::currentTimeMillis() + 1600;
    }
    else if (soltada == 3)
    {
        const auto activacion = campoActivacion.getText();
        enSegundoPlano([this, activacion] {
            const auto error = buzon.crearBuzon(activacion);
            if (error.isNotEmpty())
                mensajeEstado = error;
        });
    }
}

void HumtapReceptorEditor::mouseMove(const juce::MouseEvent& evento)
{
    zonaHover = zonaEn(evento.getPosition());
    int nueva = -1;
    if (zonaLista.contains(evento.getPosition()))
        for (int i = 0; i < filas.size(); ++i)
        {
            auto zona = filas[i].zona.translated(
                0, zonaLista.getY() - static_cast<int>(desplazamiento));
            if (zona.contains(evento.getPosition()))
                nueva = i;
        }
    filaResaltada = nueva;
    setMouseCursor(zonaHover >= 0 ? juce::MouseCursor::PointingHandCursor
                   : nueva >= 0   ? juce::MouseCursor::DraggingHandCursor
                                  : juce::MouseCursor::NormalCursor);
    repaint();
}

void HumtapReceptorEditor::mouseExit(const juce::MouseEvent&)
{
    zonaHover = -1;
    filaResaltada = -1;
    repaint();
}

void HumtapReceptorEditor::mouseWheelMove(const juce::MouseEvent& evento,
                                          const juce::MouseWheelDetails& rueda)
{
    if (!zonaLista.contains(evento.getPosition()))
        return;
    const auto maxDespl = juce::jmax(0, filas.size() * 118 - 10
                                            - zonaLista.getHeight());
    desplazamientoObjetivo = juce::jlimit(
        0.0f, static_cast<float>(maxDespl),
        desplazamientoObjetivo - rueda.deltaY * 90.0f);
}

void HumtapReceptorEditor::mouseDrag(const juce::MouseEvent& evento)
{
    if (arrastreIniciado || evento.getDistanceFromDragStart() < 8)
        return;
    for (const auto& fila : filas)
    {
        auto zona = fila.zona.translated(
            0, zonaLista.getY() - static_cast<int>(desplazamiento));
        if (zona.contains(evento.getPosition()))
        {
            arrastreIniciado = true;
            performExternalDragDropOfFiles(fila.idea.archivos, false);
            return;
        }
    }
}
