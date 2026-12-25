#include "Engine.h"
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstring>
#include <map>
#include <memory>
#include <thread>
#include <vector>

namespace {
constexpr int VOICES = 64, TAPS = 32, PHASES = 128, BANDS = 8, PAD = TAPS;
constexpr double PI = 3.14159265358979323846;

struct Sample { std::vector<float> l, r; int n = 0; std::atomic<int> refs{0}; bool dropped = false; };   // PAD tysta sampel på var sida
struct Slot { Sample *s = nullptr; float gain = 1, pan = 0, ratio = 1; int mode = 0, choke = 0; };
struct Program { std::array<Slot, 128> slot; bool mono = false; };
struct Cmd { int kind = 0, voice = 0; Sample *s = nullptr; double from = 0, len = 0; float ratio = 1, gain = 1, pan = 0, time = 0; int loop = 0; };

// Bandbegränsad interpolation. Ett band per hur mycket ljudet spelas upp snabbare, så att höga toner inte viker sig.
struct Sinc {
    float t[BANDS][PHASES + 1][TAPS];
    static constexpr double LIMIT[BANDS] = {1.0001, 1.26, 1.6, 2, 2.6, 3.4, 4.6, 1e9};
    static constexpr double CUT[BANDS] = {1, .8, .64, .51, .4, .31, .23, .13};
    Sinc() {
        for (int b = 0; b < BANDS; b++) for (int p = 0; p <= PHASES; p++) {
            double sum = 0, f = double(p) / PHASES, c = CUT[b] * (b ? .97 : .96); double w[TAPS];
            for (int i = 0; i < TAPS; i++) {
                double x = i - (TAPS / 2 - 1) - f, a = x / (TAPS / 2.0), k = std::fabs(a) >= 1 ? 0 : bessel(8 * std::sqrt(1 - a * a)) / bessel(8);
                w[i] = (std::fabs(x) < 1e-9 ? c : std::sin(PI * c * x) / (PI * x)) * k; sum += w[i];
            }
            for (int i = 0; i < TAPS; i++) t[b][p][i] = float(w[i] / sum);
        }
    }
    static double bessel(double x) { double s = 1, t = 1; for (int k = 1; k < 40; k++) { t *= (x / 2 / k) * (x / 2 / k); s += t; } return s; }
    static int band(double r) { int b = 0; while (r > LIMIT[b]) b++; return b; }
};
const Sinc &sinc() { static const Sinc s; return s; }

struct Voice {
    Sample *s = nullptr; double pos = 0, end = 0; float ratio = 1, gain = 1, pan = 0, gl = 0, gr = 0;
    float env = 0, up = 0, down = 0; int note = -1, id = 0, mode = 0, choke = 0; bool loop = false, held = false, wait = false, off = false; uint32_t age = 0;
    bool on() const { return s != nullptr; }
};
template <class T, int N> struct Ring {   // en som skriver, en som läser
    std::array<T, N> b; std::atomic<uint32_t> w{0}, r{0};
    bool push(const T &x) { uint32_t i = w.load(std::memory_order_relaxed); if (i - r.load(std::memory_order_acquire) >= N) return false; b[i % N] = x; w.store(i + 1, std::memory_order_release); return true; }
    bool pop(T &x) { uint32_t i = r.load(std::memory_order_relaxed); if (i == w.load(std::memory_order_acquire)) return false; x = b[i % N]; r.store(i + 1, std::memory_order_release); return true; }
};
}

struct BSEngine {
    double rate = 48000; std::array<Voice, VOICES> v; uint32_t clock = 0;
    std::atomic<Program *> prog{nullptr}; std::atomic<bool> busy{false}; std::atomic<uint32_t> turn{0};
    std::map<int32_t, Sample *> all; int32_t next = 1; std::vector<Sample *> gone;
    Ring<Cmd, 512> in; Ring<int32_t, 512> out;
    std::atomic<float> par[BS_PARAMS]; std::atomic<uint8_t> act[128]; float vol = 1, bend = 0; bool pedal = false;

    BSEngine() { par[0] = 0; par[1] = 0; par[2] = 60; par[3] = 0; for (auto &a : act) a = 0; prog = new Program; sinc(); }
    ~BSEngine() { delete prog.load(); for (auto &x : all) delete x.second; for (auto *s : gone) delete s; }

    // ---- styrtråden
    void sweep() { gone.erase(std::remove_if(gone.begin(), gone.end(), [](Sample *s) { if (s->refs.load(std::memory_order_acquire)) return false; delete s; return true; }), gone.end()); }
    Sample *find(int32_t i) { auto f = all.find(i); return f == all.end() ? nullptr : f->second; }
    void setProgram(const BSSlot *b, bool mono) {
        auto *p = new Program; p->mono = mono;
        for (int i = 0; i < 128; i++) if (auto *s = find(b[i].sample)) { s->refs++; p->slot[i] = {s, b[i].gain, b[i].pan, b[i].ratio, b[i].mode, b[i].choke}; }
        Program *old = prog.exchange(p);
        const uint32_t t = turn.load(); while (busy.load() && turn.load() == t) std::this_thread::sleep_for(std::chrono::microseconds(200));   // när blocket är klart kan ljudtråden inte längre nå det gamla
        for (auto &x : old->slot) if (x.s) x.s->refs--;
        delete old; sweep();
    }

    // ---- ljudtråden
    static float ms(float t, double sr) { return t <= 0 ? 1.f : float(1.0 / std::max(1.0, t * .001 * sr)); }
    void quit(Voice &x) { if (x.id) out.push(x.id); x.s->refs.fetch_sub(1, std::memory_order_release); x.s = nullptr; }
    void fade(Voice &x, float t) { x.off = true; x.down = std::max(x.down, ms(t, rate)); }
    static void place(Voice &x) { float a = (x.pan + 1) * float(PI / 4); x.gl = x.gain * std::min(1.f, std::cos(a) * float(M_SQRT2)); x.gr = x.gain * std::min(1.f, std::sin(a) * float(M_SQRT2)); }
    Voice &room() {
        Voice *best = nullptr;
        for (auto &x : v) if (!x.on()) return x;
        for (auto &x : v) if (!best || (x.off && !best->off) || (x.off == best->off && x.age < best->age)) best = &x;
        quit(*best); return *best;
    }
    void noteOn(const Program &p, int n, int vel) {
        const Slot &s = p.slot[n]; if (!s.s || !s.s->n) return;
        for (auto &x : v) if (x.on() && !x.id && (x.note == n || p.mono || (s.choke && x.choke == s.choke))) fade(x, 3);
        Voice &x = room(); x = Voice{}; x.s = s.s; s.s->refs.fetch_add(1, std::memory_order_relaxed);
        x.end = s.s->n; x.ratio = s.ratio; x.gain = s.gain * std::pow(vel / 127.f, 1.5f); x.pan = s.pan; place(x);
        x.note = n; x.mode = s.mode; x.choke = s.choke; x.loop = s.mode == 2; x.held = true; x.age = ++clock; x.up = ms(par[BS_ATTACK].load(std::memory_order_relaxed), rate);
    }
    void noteOff(int n) { for (auto &x : v) if (x.on() && !x.id && x.note == n && x.held) { x.held = false; if (x.mode) { if (pedal) x.wait = true; else fade(x, rel()); } } }
    float rel() const { return std::max(2.f, par[BS_RELEASE].load(std::memory_order_relaxed)); }
    void midi(const Program &p, uint8_t st, uint8_t a, uint8_t b) {
        a &= 127; b &= 127;
        switch (st & 0xf0) {
        case 0x90: if (b) { noteOn(p, a, b); break; } [[fallthrough]];
        case 0x80: noteOff(a); break;
        case 0xe0: bend = ((b << 7 | a) - 8192) / 8192.f * 2; break;
        case 0xb0:
            if (a == 64) { pedal = b >= 64; if (!pedal) for (auto &x : v) if (x.on() && x.wait) { x.wait = false; fade(x, rel()); } }
            else if (a == 120 || a == 123) { for (auto &x : v) if (x.on() && !x.id && (a == 120 || x.mode)) { x.held = x.wait = false; fade(x, a == 120 ? 5 : rel()); } if (a == 120) pedal = false; }
            else if (a == 121) { bend = 0; pedal = false; for (auto &x : v) if (x.on() && x.wait) { x.wait = false; fade(x, rel()); } }
        }
    }
    void take(const Cmd &c) {
        if (c.kind == 1) {
            Voice &x = room(); x = Voice{}; x.s = c.s; x.id = c.voice; x.loop = c.loop; x.pos = c.from; x.end = c.len > 0 ? std::min(double(c.s->n), c.from + c.len) : c.s->n;
            x.ratio = c.ratio; x.gain = c.gain; x.pan = c.pan; place(x); x.age = ++clock; x.up = c.from > 0 ? ms(1.5f, rate) : 1;
            return;
        }
        for (auto &x : v) if (x.on() && x.id == c.voice) { if (c.kind == 2) fade(x, std::max(2.f, c.time * 1000)); else { x.ratio = c.ratio; x.gain = c.gain; x.pan = c.pan; x.loop = c.loop; place(x); } }
    }
    void mix(Voice &x, float *l, float *r, int n, float tune) {
        const Sample &s = *x.s; const float *L = s.l.data() + PAD, *R = s.r.data() + PAD; const double step = double(x.ratio) * (x.id ? 1.0 : double(tune)); const int band = Sinc::band(step);
        const auto &tab = sinc().t[band]; const bool plain = step == 1.0 && x.pos == std::floor(x.pos);
        float a[TAPS], b[TAPS];
        for (int i = 0; i < n; i++) {
            if (x.pos >= x.end) { if (x.loop && s.n > 0) x.pos = std::fmod(x.pos, double(s.n)), x.end = s.n; else return quit(x); }
            if (x.off) { x.env -= x.down; if (x.env <= 0) return quit(x); } else if (x.env < 1) x.env = std::min(1.f, x.env + x.up);
            float yl, yr; const int k = int(x.pos);
            if (plain) { yl = L[k]; yr = R[k]; }
            else {
                const double f = (x.pos - k) * PHASES; const int p = int(f); const float m = float(f - p); const float *w0 = tab[p], *w1 = tab[p + 1]; const int o = k - (TAPS / 2 - 1); const float *ql = L + o, *qr = R + o;
                if (x.loop && (o < 0 || o + TAPS > s.n)) { for (int j = 0; j < TAPS; j++) { int q = (o + j) % s.n; if (q < 0) q += s.n; a[j] = L[q]; b[j] = R[q]; } ql = a; qr = b; }
                yl = yr = 0; for (int j = 0; j < TAPS; j++) { const float w = w0[j] + (w1[j] - w0[j]) * m; yl += ql[j] * w; yr += qr[j] * w; }
            }
            l[i] += yl * x.gl * x.env; r[i] += yr * x.gr * x.env; x.pos += step;
        }
    }
    void render(float *l, float *r, int n) {
        std::memset(l, 0, sizeof(float) * n); std::memset(r, 0, sizeof(float) * n);
        Cmd c; while (in.pop(c)) take(c);
        const float tune = std::pow(2.f, (bend + par[BS_TUNE].load(std::memory_order_relaxed)) / 12);
        for (auto &x : v) if (x.on()) mix(x, l, r, n, tune);
        const float to = std::pow(10.f, par[BS_VOLUME].load(std::memory_order_relaxed) / 20), k = 1 - std::exp(float(-1 / (.008 * rate)));
        for (int i = 0; i < n; i++) { vol += (to - vol) * k; l[i] *= vol; r[i] *= vol; }
        uint8_t on[128] = {}; for (auto &x : v) if (x.on() && x.note >= 0 && !x.off) on[x.note] = 1;
        for (int i = 0; i < 128; i++) act[i].store(on[i], std::memory_order_relaxed);
    }
};

extern "C" {
BSEngine *bs_new(void) { return new BSEngine; }
void bs_free(BSEngine *e) { delete e; }
void bs_prepare(BSEngine *e, double rate) { e->rate = rate; for (auto &x : e->v) if (x.on()) e->quit(x); e->bend = 0; e->pedal = false; }
int32_t bs_add(BSEngine *e, const float *l, const float *r, int32_t n) {
    e->sweep(); auto *s = new Sample; s->n = n; s->l.assign(n + PAD * 2, 0); s->r.assign(n + PAD * 2, 0);
    std::memcpy(s->l.data() + PAD, l, sizeof(float) * n); std::memcpy(s->r.data() + PAD, r ? r : l, sizeof(float) * n); e->all[e->next] = s; return e->next++;
}
void bs_drop(BSEngine *e, int32_t i) { auto f = e->all.find(i); if (f == e->all.end()) return; e->gone.push_back(f->second); e->all.erase(f); e->sweep(); }
void bs_program(BSEngine *e, const BSSlot *b, int32_t mono) { e->setProgram(b, mono); }
int32_t bs_play(BSEngine *e, int32_t voice, int32_t i, int32_t loop, double from, double len, float ratio, float gain, float pan) {
    auto *s = e->find(i); if (!s || !s->n || from >= s->n) return 0; Cmd c; c.kind = 1; c.voice = voice; c.s = s; c.loop = loop; c.from = std::max(0.0, from); c.len = len; c.ratio = ratio; c.gain = gain; c.pan = pan;
    s->refs++; if (e->in.push(c)) return 1; s->refs--; return 0;
}
void bs_set(BSEngine *e, int32_t voice, float ratio, float gain, float pan, int32_t loop) { Cmd c; c.kind = 3; c.voice = voice; c.ratio = ratio; c.gain = gain; c.pan = pan; c.loop = loop; e->in.push(c); }
void bs_stop(BSEngine *e, int32_t voice, float t) { Cmd c; c.kind = 2; c.voice = voice; c.time = t; e->in.push(c); }
void bs_param(BSEngine *e, int32_t i, float x) { if (i >= 0 && i < BS_PARAMS && std::isfinite(x)) e->par[i].store(x, std::memory_order_relaxed); }
float bs_param_get(BSEngine *e, int32_t i) { return i >= 0 && i < BS_PARAMS ? e->par[i].load(std::memory_order_relaxed) : 0; }
int32_t bs_ended(BSEngine *e) { int32_t i = 0; return e->out.pop(i) ? i : 0; }
void bs_active(BSEngine *e, uint8_t *n) { for (int i = 0; i < 128; i++) n[i] = e->act[i].load(std::memory_order_relaxed); }
int32_t bs_samples(BSEngine *e) { e->sweep(); return int32_t(e->all.size() + e->gone.size()); }
void bs_midi(BSEngine *e, uint8_t st, uint8_t a, uint8_t b) { e->busy.store(true); e->midi(*e->prog.load(), st, a, b); e->turn.fetch_add(1); e->busy.store(false); }
void bs_render(BSEngine *e, float *l, float *r, int32_t n) { e->busy.store(true); e->render(l, r, n); e->turn.fetch_add(1); e->busy.store(false); }
}
