#include "PluginProcessor.h"
#include "PluginEditor.h"

HumtapReceptorProcessor::HumtapReceptorProcessor()
    : AudioProcessor(BusesProperties()
                         .withInput("Input", juce::AudioChannelSet::stereo(), true)
                         .withOutput("Output", juce::AudioChannelSet::stereo(), true))
{
}

juce::AudioProcessorEditor* HumtapReceptorProcessor::createEditor()
{
    return new HumtapReceptorEditor(*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new HumtapReceptorProcessor();
}
