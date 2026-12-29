cmake_minimum_required(VERSION 3.22)
project(HUMTAPReceptor VERSION 0.6.1)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.4
    GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(JUCE)

if(MSVC)
    # Fuentes en UTF-8; los textos de la interfaz van con String::fromUTF8.
    add_compile_options(/utf-8)
endif()

juce_add_plugin(HUMTAPReceptor
    COMPANY_NAME "HUMTAP"
    BUNDLE_ID com.humtap.receptor
    PLUGIN_MANUFACTURER_CODE Hmtp
    PLUGIN_CODE Hrcp
    FORMATS VST3
    PRODUCT_NAME "HUMTAP Receptor"
    IS_SYNTH FALSE
    NEEDS_MIDI_INPUT FALSE
    NEEDS_MIDI_OUTPUT FALSE
    IS_MIDI_EFFECT FALSE
    EDITOR_WANTS_KEYBOARD_FOCUS FALSE
    COPY_PLUGIN_AFTER_BUILD FALSE)

target_sources(HUMTAPReceptor PRIVATE
    Source/PluginProcessor.cpp
    Source/PluginEditor.cpp
    Source/BuzonClient.cpp)

target_compile_definitions(HUMTAPReceptor PUBLIC
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_VST3_CAN_REPLACE_VST2=0)

target_link_libraries(HUMTAPReceptor PRIVATE
    juce::juce_audio_utils
    juce::juce_gui_extra
    PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
    juce::juce_recommended_warning_flags)
