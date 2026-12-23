// BLONDA SOUNDS – förbättra ett ljud utanför realtid. Kedjan kommer från BLONDA MASTER (core/) och
// rum och band från BLONDA motor (effekterna rum och sliten), oförändrade. Brusrensning och PUNCH är egna här.
#include <cstdlib>
#include <memory>
#include <vector>
#include "auto.h"
#include "blonda/effekt.h"
#include "rum/rum_ljud.h"
#include "sliten/sliten_ljud.h"
#define EXPORT(n) extern "C" __attribute__((export_name(#n)))
namespace bm = blonda::master;
static const double FS = 48000.0;
static std::unique_ptr<bm::Offline> off;
static double par[bm::kMaxParam], res[4];
static float snitt[bm::Matare::kBand], kurva[256];

EXPORT(fx_alloc) float* fx_alloc(int n) { return (float*)std::malloc((size_t)n * 4); }
EXPORT(fx_free) void fx_free(float* p) { std::free(p); }
EXPORT(fx_defs) const char* fx_defs() { static std::string s = bm::defsJson(); return s.c_str(); }
EXPORT(fx_par) double* fx_par() { return par; }
EXPORT(fx_start) void fx_start() { off = std::make_unique<bm::Offline>(); }
EXPORT(fx_plugg) void fx_plugg(int plats, int typ) { off->m.sattPlugg(plats, typ); for (int i = 0; i < bm::pluggDef(typ).antal; ++i) off->m.sattParam(plats, i, par[i]); }
EXPORT(fx_kor) void fx_kor(const float* l, const float* r, int n, float* ul, float* ur) {
    off->m.forbered(FS); off->start(l, r, n, ul, ur); off->sattSnitt(true); off->steg(off->totalt());
    off->snitt(snitt); res[0] = off->m.mat.ls.integrerad(); res[1] = bm::lin2db(off->m.mat.tpMax);
}
EXPORT(fx_snitt) float* fx_snitt() { return snitt; }
EXPORT(fx_band) int fx_band() { return bm::Matare::kBand; }
EXPORT(fx_res) double* fx_res() { return res; }
EXPORT(fx_kurva) float* fx_kurva() { for (int i = 0; i < 256; ++i) kurva[i] = (float)bm::Ton::kurva(FS, par, 20.0 * std::pow(1000.0, i / 255.0)); return kurva; }

template <class D> static void effekt(const char* namn, const blonda::ParamInfo* pi, int np, const char* const* id, const double* v, int nv, float* l, float* r, int n, double bpm) {
    auto e = std::make_unique<blonda::GenEffect<D>>(namn, pi, np); e->prepare(FS); e->setTempo(bpm > 0 ? bpm : 120);
    for (int i = 0; i < nv; ++i) e->setParam(e->findParam(id[i]), v[i]);
    e->process(l, r, n);
}
// rummet körs helt vått och blandas här, så att originalet aldrig ändras. par: storlek, längd, dämpning, lågt snitt (0..1), mängd (0..1)
EXPORT(fx_rum) void fx_rum(float* l, float* r, int n) {
    std::vector<float> a(l, l + n), b(r, r + n); static const char* const id[] = {"size", "decay", "damp", "lowc", "wet", "modd"}; const double v[] = {par[0], par[1], par[2], par[3], 1.0, 0.2};
    effekt<blonda::rum::Dsp>(blonda::rum::kName, blonda::rum::kParams, blonda::rum::kNumParams, id, v, 6, a.data(), b.data(), n, 120);
    const float m = (float)par[4]; for (int i = 0; i < n; ++i) { l[i] += m * a[i]; r[i] += m * b[i]; }
}
EXPORT(fx_band_sliten) void fx_band_sliten(float* l, float* r, int n, double bpm) {
    static const char* const id[] = {"media", "age", "wow", "flut", "sat", "brus", "avbr"}; const double v[] = {par[0], par[1], par[2], par[2] * .8, par[3], par[4], 0.0};
    effekt<blonda::sliten::Dsp>(blonda::sliten::kName, blonda::sliten::kParams, blonda::sliten::kNumParams, id, v, 7, l, r, n, bpm);
}

// PUNCH: skillnaden mellan snabb och långsam nivå styr anslaget, skillnaden mellan långt och kort släpp styr efterklangen
EXPORT(fx_punch) void fx_punch(float* l, float* r, int n, double att, double sus) {
    auto k = [](double ms) { return 1.0 - std::exp(-1.0 / (FS * ms * .001)); };
    const double fa = k(.3), fr = k(25), sa = k(18), sr = k(25), la = k(.3), lr = k(320), gk = k(.7); double f = 0, s = 0, b = 0, g = 0;
    for (int i = 0; i < n; ++i) {
        const double x = std::max(std::fabs((double)l[i]), std::fabs((double)r[i]));
        f += (x - f) * (x > f ? fa : fr); s += (x - s) * (x > s ? sa : sr); b += (x - b) * (x > b ? la : lr);
        double d = 0; if (b > 1e-5) { d = att * std::min(12.0, std::max(0.0, 20 * std::log10((f + 1e-6) / (s + 1e-6)))) + sus * std::min(12.0, std::max(0.0, .6 * 20 * std::log10((b + 1e-6) / (f + 1e-6)))); }
        g += (d - g) * gk; const float q = (float)std::pow(10.0, g / 20); l[i] *= q; r[i] *= q;
    }
}

static void fft(double* re, double* im, int n, bool inv) {
    for (int i = 1, j = 0; i < n; ++i) { int b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { std::swap(re[i], re[j]); std::swap(im[i], im[j]); } }
    for (int len = 2; len <= n; len <<= 1) { const double a = (inv ? 2 : -2) * 3.14159265358979323846 / len, wr = std::cos(a), wi = std::sin(a);
        for (int i = 0; i < n; i += len) { double cr = 1, ci = 0; for (int k = i, h = len / 2; k < i + h; ++k) { const double xr = re[k + h] * cr - im[k + h] * ci, xi = re[k + h] * ci + im[k + h] * cr; re[k + h] = re[k] - xr; im[k + h] = im[k] - xi; re[k] += xr; im[k] += xi; const double t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } } }
}
// Brusrensning: lär sig bruset av ljudets egna tystaste partier. Finns inga (allt är ungefär lika starkt) rörs ljudet inte: ger 0.
EXPORT(fx_brus) int fx_brus(float* l, float* r, int n, double mangd) {
    const int N = 2048, H = 512, B = N / 2 + 1, F = n / H + 4; std::vector<double> w(N), re(N), im(N), en(F), ut(n + 2 * N), nrm(n + 2 * N); for (int i = 0; i < N; ++i) w[i] = .5 - .5 * std::cos(2 * 3.14159265358979323846 * i / N);
    auto las = [&](const float* x, int f) { const int p = (f - 3) * H; for (int i = 0; i < N; ++i) { const int q = p + i; re[i] = (q >= 0 && q < n ? x[q] : 0.0) * w[i]; im[i] = 0; } };
    auto hel = [&](int f) { return (f - 3) * H >= 0 && (f - 3) * H + N <= n; };
    std::vector<double> sor; double mx = 0;
    for (int f = 0; f < F; ++f) { double e = 0; for (const float* x : {l, r}) { las(x, f); for (int i = 0; i < N; ++i) e += re[i] * re[i]; } en[f] = e / N; mx = std::max(mx, en[f]); if (hel(f) && en[f] > 1e-10) sor.push_back(en[f]); }
    if (sor.size() < 4) return 0; std::sort(sor.begin(), sor.end()); const double gr = sor[std::min(sor.size() - 1, std::max<size_t>(2, sor.size() / 10))] * 1.3; if (gr > mx * .02) return 0;   // minst 17 dB under det starkaste
    const double golv = std::pow(10.0, -(6 + 30 * mangd) / 20), over = 1.5 + 2.5 * mangd;
    for (float* x : {l, r}) {
        std::vector<double> br(B, 0.0), g(B, golv), g2(B); int nb = 0;
        for (int f = 0; f < F; ++f) if (hel(f) && en[f] > 1e-10 && en[f] <= gr) { las(x, f); fft(re.data(), im.data(), N, false); for (int k = 0; k < B; ++k) br[k] += re[k] * re[k] + im[k] * im[k]; ++nb; }
        for (int k = 0; k < B; ++k) { double s = 0; int c = 0; for (int j = std::max(0, k - 3); j <= std::min(B - 1, k + 3); ++j) { s += br[j]; ++c; } g2[k] = s / c / std::max(1, nb); } br = g2;
        std::fill(ut.begin(), ut.end(), 0.0); std::fill(nrm.begin(), nrm.end(), 0.0);
        for (int f = 0; f < F; ++f) {
            las(x, f); fft(re.data(), im.data(), N, false);
            for (int k = 0; k < B; ++k) { const double p = re[k] * re[k] + im[k] * im[k], q = std::max(golv, std::min(1.0, 1 - over * br[k] / (p + 1e-20))); g2[k] = q; }
            for (int k = 0; k < B; ++k) { double s = 0; int c = 0; for (int j = std::max(0, k - 2); j <= std::min(B - 1, k + 2); ++j) { s += g2[j]; ++c; } s /= c; g[k] = s > g[k] ? s : g[k] + (s - g[k]) * .35; re[k] *= g[k]; im[k] *= g[k]; if (k && k < N / 2) { re[N - k] = re[k]; im[N - k] = -im[k]; } }
            fft(re.data(), im.data(), N, true); const int p = f * H; for (int i = 0; i < N && p + i < (int)ut.size(); ++i) { ut[p + i] += re[i] / N * w[i]; nrm[p + i] += w[i] * w[i]; }
        }
        for (int i = 0; i < n; ++i) x[i] = (float)(ut[i + 3 * H] / std::max(1e-6, nrm[i + 3 * H]));
    }
    return 1;
}
