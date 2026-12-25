#import "SoundsAU.h"
#include <vector>

@implementation SoundsAU {
    BSEngine *_e; AUAudioUnitBusArray *_out; AUParameterTree *_tree; double _rate; std::vector<float> _l, _r;
}
- (nullable instancetype)initWithComponentDescription:(AudioComponentDescription)d options:(AudioComponentInstantiationOptions)o error:(NSError **)err {
    if (!(self = [super initWithComponentDescription:d options:o error:err])) return nil;
    _e = bs_new(); _rate = 48000;
    AVAudioFormat *f = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:_rate channels:2];
    AUAudioUnitBus *b = [[AUAudioUnitBus alloc] initWithFormat:f error:err]; if (!b) return nil;
    b.maximumChannelCount = 2;
    _out = [[AUAudioUnitBusArray alloc] initWithAudioUnit:self busType:AUAudioUnitBusTypeOutput busses:@[b]];
    AudioUnitParameterOptions rw = kAudioUnitParameterFlag_IsReadable | kAudioUnitParameterFlag_IsWritable;
    AUParameter *(^p)(NSString *, NSString *, AUParameterAddress, AUValue, AUValue, AudioUnitParameterUnit, AUValue) = ^(NSString *i, NSString *n, AUParameterAddress a, AUValue lo, AUValue hi, AudioUnitParameterUnit u, AUValue v) {
        AUParameter *x = [AUParameterTree createParameterWithIdentifier:i name:n address:a min:lo max:hi unit:u unitName:nil flags:rw valueStrings:nil dependentParameters:nil]; x.value = v; return x;
    };
    _tree = [AUParameterTree createTreeWithChildren:@[p(@"volume", @"Volume", BS_VOLUME, -60, 12, kAudioUnitParameterUnit_Decibels, 0), p(@"attack", @"Attack", BS_ATTACK, 0, 2000, kAudioUnitParameterUnit_Milliseconds, 0),
        p(@"release", @"Release", BS_RELEASE, 2, 5000, kAudioUnitParameterUnit_Milliseconds, 60), p(@"tune", @"Tune", BS_TUNE, -24, 24, kAudioUnitParameterUnit_RelativeSemiTones, 0)]];
    BSEngine *e = _e;
    _tree.implementorValueObserver = ^(AUParameter *x, AUValue v) { bs_param(e, (int32_t)x.address, v); };
    _tree.implementorValueProvider = ^AUValue(AUParameter *x) { return bs_param_get(e, (int32_t)x.address); };
    self.maximumFramesToRender = 4096;
    return self;
}
- (void)dealloc { bs_free(_e); }
- (BSEngine *)engine { return _e; }
- (double)rate { return _rate; }
- (AUParameterTree *)parameterTree { return _tree; }
- (void)setParameterTree:(AUParameterTree *)t {}
- (AUAudioUnitBusArray *)outputBusses { return _out; }
- (NSArray<NSNumber *> *)channelCapabilities { return @[@0, @2]; }
- (BOOL)allocateRenderResourcesAndReturnError:(NSError **)err {
    if (_out[0].format.channelCount != 2) { if (err) *err = [NSError errorWithDomain:NSOSStatusErrorDomain code:kAudioUnitErr_FormatNotSupported userInfo:nil]; return NO; }
    if (![super allocateRenderResourcesAndReturnError:err]) return NO;
    _rate = _out[0].format.sampleRate; _l.assign(self.maximumFramesToRender, 0); _r.assign(self.maximumFramesToRender, 0);
    bs_prepare(_e, _rate); return YES;
}
- (AUInternalRenderBlock)internalRenderBlock {
    BSEngine *e = _e; std::vector<float> *bl = &_l, *br = &_r;
    return ^AUAudioUnitStatus(AudioUnitRenderActionFlags *flags, const AudioTimeStamp *time, AVAudioFrameCount frames, NSInteger bus, AudioBufferList *out, const AURenderEvent *ev, AURenderPullInputBlock pull) {
        if (frames > bl->size()) return kAudioUnitErr_TooManyFramesToProcess;
        if (out->mNumberBuffers < 2) return kAudioUnitErr_FormatNotSupported;
        float *l = (float *)out->mBuffers[0].mData, *r = (float *)out->mBuffers[1].mData;
        if (!l) out->mBuffers[0].mData = l = bl->data();
        if (!r) out->mBuffers[1].mData = r = br->data();
        out->mBuffers[0].mDataByteSize = out->mBuffers[1].mDataByteSize = frames * sizeof(float);
        AUEventSampleTime now = (AUEventSampleTime)time->mSampleTime; AVAudioFrameCount done = 0;
        for (; ev; ev = ev->head.next) {   // varje händelse på sin plats i blocket
            AUEventSampleTime at = ev->head.eventSampleTime - now;
            if (at > (AUEventSampleTime)done && at < (AUEventSampleTime)frames) { bs_render(e, l + done, r + done, (int32_t)(at - done)); done = (AVAudioFrameCount)at; }
            switch (ev->head.eventType) {
            case AURenderEventParameter: case AURenderEventParameterRamp: bs_param(e, (int32_t)ev->parameter.parameterAddress, ev->parameter.value); break;
            case AURenderEventMIDI: if (ev->MIDI.length >= 2) bs_midi(e, ev->MIDI.data[0], ev->MIDI.data[1], ev->MIDI.length > 2 ? ev->MIDI.data[2] : 0); break;
            case AURenderEventMIDIEventList: {
                const MIDIEventPacket *k = &ev->MIDIEventsList.eventList.packet[0];
                for (UInt32 n = 0; n < ev->MIDIEventsList.eventList.numPackets; n++, k = MIDIEventPacketNext(k)) {
                    static const int SIZE[16] = {1, 1, 1, 2, 2, 4, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4};
                    for (UInt32 i = 0; i < k->wordCount;) {
                        UInt32 w = k->words[i], type = w >> 28;
                        if (type == 2) bs_midi(e, (w >> 16) & 255, (w >> 8) & 127, w & 127);
                        else if (type == 4 && i + 1 < k->wordCount) {   // MIDI 2.0: samma händelser med finare värden
                            UInt32 v = k->words[i + 1]; UInt8 st = (w >> 16) & 255, kind = st & 0xf0, a = (w >> 8) & 127;
                            if (kind == 0x90) bs_midi(e, st, a, (UInt8)MAX(1, v >> 25)); else if (kind == 0x80) bs_midi(e, st, a, 0);
                            else if (kind == 0xb0) bs_midi(e, st, a, v >> 25); else if (kind == 0xe0) bs_midi(e, st, (v >> 18) & 127, v >> 25);
                        }
                        i += SIZE[type];
                    }
                }
                break; }
            default: break;
            }
        }
        if (done < frames) bs_render(e, l + done, r + done, (int32_t)(frames - done));
        return noErr;
    };
}
@end
