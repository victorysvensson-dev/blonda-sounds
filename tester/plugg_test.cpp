// Pluggens ljudmotor utan Mac: g++ -std=c++17 -O2 -ISources/Plug tester/plugg_test.cpp Sources/Plug/Engine.cpp -lpthread
#include "Engine.h"
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <string>
#include <thread>
#include <vector>
using V = std::vector<float>;
static int bad = 0; static void T(const char *n, bool ok, double x = 0, double y = 0) { printf("%s %s (%.6g, %.6g)\n", ok ? "ok " : "FEL", n, x, y); bad += !ok; }
static V sine(double f, int n, double sr = 48000, float a = .5f) { V v(n); for (int i = 0; i < n; i++) v[i] = a * std::sin(2 * M_PI * f * i / sr); return v; }
struct Out { V l, r; };
static Out run(BSEngine *e, int n, int block = 256) { Out o{V(n), V(n)}; for (int i = 0; i < n; i += block) bs_render(e, &o.l[i], &o.r[i], std::min(block, n - i)); return o; }
static double rms(const V &v, int a, int b) { double s = 0; for (int i = a; i < b; i++) s += v[i] * v[i]; return std::sqrt(s / (b - a)); }
static double amp(const V &v, double f, int a, int b) { double c = 0, s = 0, w = 0; for (int i = a; i < b; i++) { double h = .5 - .5 * std::cos(2 * M_PI * (i - a) / (b - a)); c += h * v[i] * std::cos(2 * M_PI * f * i / 48000); s += h * v[i] * std::sin(2 * M_PI * f * i / 48000); w += h; } return 2 * std::hypot(c, s) / w; }
static double jump(const V &v) { double m = 0; for (size_t i = 1; i < v.size(); i++) m = std::max(m, (double)std::fabs(v[i] - v[i - 1])); return m; }
static void keys(BSEngine *e, int s, int mode, int mono = 0) { BSSlot b[128]; for (int i = 0; i < 128; i++) b[i] = {s, 1, 0, (float)std::pow(2., (i - 60) / 12.), mode, 0}; bs_program(e, b, mono); }
int main() {
    setvbuf(stdout, nullptr, _IOLBF, 0);
    auto *e = bs_new(); bs_prepare(e, 48000);
    T("tyst utan ljud", (bs_midi(e, 0x90, 60, 127), rms(run(e, 4800).l, 0, 4800) == 0));
    V a = sine(440, 48000), n(48000); for (auto &x : n) x = rand() / (float)RAND_MAX - .5f;
    int s = bs_add(e, a.data(), nullptr, 48000), z = bs_add(e, n.data(), nullptr, 48000);
    keys(e, z, 0); bs_midi(e, 0x90, 60, 127); auto o = run(e, 48000); double d = 0; for (int i = 0; i < 48000; i++) d = std::max(d, (double)std::fabs(o.l[i] - n[i])); T("grundtonen är sampel för sampel", d < 1e-6, d);
    T("one-shot tar slut av sig själv", rms(run(e, 4800).l, 0, 4800) == 0);
    keys(e, s, 1); bs_midi(e, 0x90, 72, 127); o = run(e, 9600); T("en oktav upp ger 880 Hz", std::fabs(amp(o.l, 880, 2000, 9000) - .5) < .005 && amp(o.l, 440, 2000, 9000) < .001, amp(o.l, 880, 2000, 9000), amp(o.l, 440, 2000, 9000));
    bs_midi(e, 0x80, 72, 0); o = run(e, 9600); T("release tystnar utan knäpp", rms(o.l, 4800, 9600) == 0 && jump(o.l) < .08, rms(o.l, 0, 1000), jump(o.l));
    V hi = sine(15000, 48000); int h = bs_add(e, hi.data(), nullptr, 48000); keys(e, h, 0); bs_midi(e, 0x90, 72, 127); o = run(e, 9600); T("ingen vikning när 15 kHz går upp en oktav", rms(o.l, 1000, 9000) < .003, 20 * std::log10(rms(o.l, 1000, 9000) + 1e-12)); run(e, 48000);
    bs_midi(e, 0x90, 53, 127); o = run(e, 9600); T("nedåt behåller nivån", std::fabs(amp(o.l, 15000 * std::pow(2, -7 / 12.), 1000, 9000) - .5) < .02, amp(o.l, 15000 * std::pow(2, -7 / 12.), 1000, 9000)); run(e, 96000);
    keys(e, s, 1); bs_midi(e, 0x90, 60, 127); bs_midi(e, 0xe0, 0x7f, 0x7f); run(e, 2400); o = run(e, 9600); T("pitch bend är två halvtoner", amp(o.l, 440 * std::pow(2, 2 / 12.), 0, 9600) > .48, amp(o.l, 440 * std::pow(2, 2 / 12.), 0, 9600)); bs_midi(e, 0xe0, 0, 0x40);
    bs_midi(e, 0xb0, 64, 127); bs_midi(e, 0x80, 60, 0); o = run(e, 4800); T("sustainpedalen håller", rms(o.l, 2400, 4800) > .3); bs_midi(e, 0xb0, 64, 0); run(e, 4800); T("och släpper", rms(run(e, 480).l, 0, 480) == 0);
    keys(e, s, 2); bs_midi(e, 0x90, 60, 127); o = run(e, 144000); T("loop går runt utan glapp", rms(o.l, 100000, 144000) > .34 && jump(o.l) < .04, rms(o.l, 100000, 144000), jump(o.l)); bs_midi(e, 0x90, 60, 0); run(e, 9600);
    keys(e, s, 1, 1); bs_midi(e, 0x90, 60, 127); run(e, 2400); bs_midi(e, 0x90, 67, 127); run(e, 2400); o = run(e, 9600); T("mono: bara den sista tonen", amp(o.l, 440, 0, 9600) < .002 && amp(o.l, 659.255, 0, 9600) > .48, amp(o.l, 440, 0, 9600)); bs_midi(e, 0xb0, 123, 0); run(e, 9600);
    BSSlot p[128] = {}; p[42] = {z, 1, 0, 1, 0, 1}; p[46] = {z, .5, -1, 1, 0, 1}; bs_program(e, p, 0); bs_midi(e, 0x99, 46, 127); o = run(e, 4800); T("pan helt åt vänster", rms(o.r, 0, 4800) < 1e-4 && rms(o.l, 0, 4800) > .1, rms(o.l, 0, 4800), rms(o.r, 0, 4800));
    bs_midi(e, 0x99, 42, 127); run(e, 480); uint8_t act[128]; bs_active(e, act); T("choke: hatten stänger den öppna", act[42] && !act[46]); bs_midi(e, 0xb0, 120, 0); run(e, 4800);
    bs_midi(e, 0x99, 42, 127); double f = rms(run(e, 4800).l, 0, 4800); run(e, 48000); bs_midi(e, 0x99, 42, 40); double g = rms(run(e, 4800).l, 0, 4800); T("anslaget styr nivån", g < f * .25 && g > 0, f, g); run(e, 48000);
    T("provlyssning startar", bs_play(e, 7, s, 0, 24000, 4800, 1, 1, 0)); o = run(e, 9600); T("och slutar där den ska", rms(o.l, 1000, 4800) > .3 && rms(o.l, 4810, 9600) == 0 && bs_ended(e) == 7 && !bs_ended(e));
    bs_play(e, 8, s, 1, 0, 0, 1, 1, 0); run(e, 60000); bs_stop(e, 8, .02); run(e, 4800); T("stopp", rms(run(e, 480).l, 0, 480) == 0 && bs_ended(e) == 8);
    bs_param(e, BS_VOLUME, -6); run(e, 9600); keys(e, z, 0); bs_midi(e, 0x90, 60, 127); g = rms(run(e, 4800).l, 0, 4800); T("Volume -6 dB", std::fabs(20 * std::log10(g / f) + 6) < .3, 20 * std::log10(g / f)); bs_param(e, BS_VOLUME, 0);
    bs_drop(e, z); T("ett ljud som låter finns kvar", bs_samples(e) == 3); keys(e, s, 0); run(e, 48000); T("och släpps sedan", bs_samples(e) == 2, bs_samples(e));
    for (int i = 0; i < 128; i++) bs_midi(e, 0x90, i, 100); o = run(e, 4800); bool fin = true; for (float x : o.l) fin &= std::isfinite(x); T("128 toner på en gång", fin);
    auto t0 = std::chrono::steady_clock::now(); keys(e, s, 2); for (int i = 40; i < 88; i++) bs_midi(e, 0x90, i, 100); run(e, 480000, 128); double sec = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count(); printf("48 röster: %.1f %% av en kärna\n", sec * 10);
    // byt ljud och program medan ljudtråden går
    std::atomic<bool> go{true}; std::atomic<int> nan{0}; std::thread rt([&] { V l(128), r(128); int k = 0; while (go) { if (++k % 7 == 0) bs_midi(e, 0x90, k % 128, 100); bs_render(e, l.data(), r.data(), 128); for (float x : l) if (!std::isfinite(x)) nan++; } });
    std::vector<int> ids; for (int i = 0; i < 3000; i++) { int q = bs_add(e, n.data(), nullptr, 500 + i % 900); ids.push_back(q); keys(e, q, i % 3); bs_play(e, 100 + i, q, i % 2, 0, 0, 1.3f, 1, 0); if (i % 2) bs_stop(e, 99 + i, .002f); if (ids.size() > 4) { bs_drop(e, ids[0]); ids.erase(ids.begin()); } while (bs_ended(e)) {} }
    for (int i = 0; i < 3000; i++) bs_stop(e, 100 + i, .002f), std::this_thread::sleep_for(std::chrono::microseconds(20)); std::this_thread::sleep_for(std::chrono::milliseconds(200)); go = false; rt.join(); T("tusentals byten medan ljudet går", nan == 0 && bs_samples(e) < 14, bs_samples(e));
    bs_free(e); printf(bad ? "%d FEL\n" : "allt ok\n", bad); return bad ? 1 : 0;
}
