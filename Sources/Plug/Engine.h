// BLONDA SOUNDS som plugg: ljudmotorn. Ren C++ bakom ett litet C-gränssnitt, så att den kan testas utan Mac (tester/plugg_test.cpp).
// Ljudtråden anropar bara bs_midi, bs_param och bs_render: där finns inga lås, ingen allokering och ingen fri.
// Allt annat anropas från en (1) styrtråd i taget; PlugUnit har en egen kö för det.
#pragma once
#include <stdint.h>
#ifdef __cplusplus
extern "C" {
#endif
typedef struct BSEngine BSEngine;
typedef struct { int32_t sample; float gain, pan, ratio; int32_t mode, choke; } BSSlot;   // sample 0 = tomt. mode 0 one-shot, 1 hold, 2 loop. choke 0 = av
enum { BS_VOLUME = 0, BS_ATTACK = 1, BS_RELEASE = 2, BS_TUNE = 3, BS_PARAMS = 4 };        // dB, ms, ms, halvtoner
BSEngine *bs_new(void);
void bs_free(BSEngine *);
void bs_prepare(BSEngine *, double rate);                                   // när inget ljud går
int32_t bs_add(BSEngine *, const float *l, const float *r, int32_t frames); // kopierar ljudet, svarar med ett nummer
void bs_drop(BSEngine *, int32_t sample);                                   // släpps när ingen röst använder det
void bs_program(BSEngine *, const BSSlot *slots128, int32_t mono);          // vad de 128 tonerna spelar
// det sidan spelar (provlyssning, pads man trycker på)
int32_t bs_play(BSEngine *, int32_t voice, int32_t sample, int32_t loop, double from, double frames, float ratio, float gain, float pan);
void bs_set(BSEngine *, int32_t voice, float ratio, float gain, float pan, int32_t loop);
void bs_stop(BSEngine *, int32_t voice, float seconds);
void bs_param(BSEngine *, int32_t which, float value);
float bs_param_get(BSEngine *, int32_t which);
int32_t bs_ended(BSEngine *);                                               // nästa röst som tagit slut, 0 = ingen
void bs_active(BSEngine *, uint8_t *notes128);                              // vilka toner som låter
int32_t bs_samples(BSEngine *);                                             // hur många ljud som ligger i minnet
// ljudtråden
void bs_midi(BSEngine *, uint8_t status, uint8_t d1, uint8_t d2);
void bs_render(BSEngine *, float *l, float *r, int32_t frames);             // skriver över l och r
#ifdef __cplusplus
}
#endif
