#pragma once
#import <AudioToolbox/AudioToolbox.h>
#import <AVFoundation/AVFoundation.h>
#include "Engine.h"
NS_ASSUME_NONNULL_BEGIN
/// Ljudenheten: tar emot MIDI och parametrar från värden (Logic m.fl.) med sampelprecision och låter motorn rendera.
/// Allt som rör ljuden och projektets tillstånd ligger i PlugUnit (Swift), som ärver den här.
@interface SoundsAU : AUAudioUnit
@property (nonatomic, readonly) BSEngine *engine;
@property (nonatomic, readonly) double rate;
@end
NS_ASSUME_NONNULL_END
